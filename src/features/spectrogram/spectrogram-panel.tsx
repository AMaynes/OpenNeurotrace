/*
Purpose: Displays the wavelet raster and handles selection, resizing, and spectrogram controls.
File Dependencies: src/infrastructure/recordings/eeg-core.ts, src/features/spectrogram/matlab-spectrogram.ts,
  src/features/workspace/shortcuts.ts, src/features/tutorials/tutorial-events.ts,
  src/features/waveform/waveform-canvas-drawing.ts, src/features/waveform/workspace-display.ts,
  src/shared/diagnostics/workspace-performance.ts, src/features/waveform/zoom-history.ts.
*/


import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { formatClock } from "../../infrastructure/recordings/eeg-core";
import type { MatlabSpectrogramResult } from "./matlab-spectrogram";
import { matchesShortcut, shortcutAction, shortcutHint, type ControlBindings } from "../workspace/shortcuts";
import { notifyTutorialAction } from "../tutorials/tutorial-events";
import { type SpectrogramFrequencyRange } from "../waveform/zoom-history";
import { boundedCanvasScale } from "../waveform/waveform-canvas-drawing";
import { clamp, DEFAULT_SPECTROGRAM_HEIGHT, MAX_SPECTROGRAM_HEIGHT, MIN_SPECTROGRAM_HEIGHT, SPECTROGRAM_DRAG_PAN_SCALE } from "../waveform/workspace-display";
import { performanceDiagnostics } from "../../shared/diagnostics/workspace-performance";

/** Calculates the height available after fixed viewer controls are accounted for. */
function availableSpectrogramHeight(panel: HTMLDivElement | null) {
  const viewer = panel?.parentElement;
  if (!panel || !viewer) return MAX_SPECTROGRAM_HEIGHT;
  const waveform = viewer.querySelector<HTMLElement>(".waveform-wrap");
  const fixedSiblingHeight = Array.from(viewer.children).reduce((height, child) => {
    if (child === panel || child === waveform) return height;
    return height + child.getBoundingClientRect().height;
  }, 0);
  return clamp(
    viewer.clientHeight - fixedSiblingHeight,
    MIN_SPECTROGRAM_HEIGHT,
    MAX_SPECTROGRAM_HEIGHT,
  );
}

type SpectrogramTool = "browse" | "box-zoom";

type SpectrogramZoomBox = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/** A prepared spectrum and shared time controls supplied by the workspace. */
type SpectrogramPanelProps = {
  toolsHost?: HTMLDivElement | null;
  controlBindings: ControlBindings;
  waveformCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  spectrum: MatlabSpectrogramResult | null;
  progress: number;
  sampleRate: number;
  channelCount: number;
  inputError: string;
  viewStart: number;
  viewDuration: number;
  sessionDuration: number;
  cursor: number;
  label: string;
  onPreviewStart(start: number): void;
  onCommitStart(start: number): void;
  onCenter(time: number): void;
  frequencyRange: SpectrogramFrequencyRange;
  onFrequencyRangeChange(range: SpectrogramFrequencyRange): void;
  onZoom(range: { start: number; end: number } | null, frequencyRange?: SpectrogramFrequencyRange): void;
  onHelp(): void;
};

// Frequency labels live in the channel rail, never inside the shared time plot.
const SPECTROGRAM_PLOT_LEFT = 0;

const SPECTROGRAM_PLOT_RIGHT = 0;

const SPECTROGRAM_PLOT_TOP = 34;

const SPECTROGRAM_PLOT_BOTTOM = 22;

const SPECTROGRAM_MINIMUM_DRAG_PX = 4;

/** Formats the actual time coverage represented by the wavelet cells. */
function spectrogramAnalysisRange(spectrum: MatlabSpectrogramResult) {
  const first = spectrum.times[0] ?? 0;
  const last = spectrum.times[spectrum.width - 1] ?? 0;
  // An overview's times identify cell centers; coverage includes their edges.
  const halfCell = spectrum.tiled && spectrum.width > 1 ? (last - first) / (spectrum.width - 1) / 2 : 0;
  const start = spectrum.dataStart + first - halfCell;
  const end = spectrum.dataStart + last + halfCell;
  return `${formatClock(start, true)}–${formatClock(end, true)}`;
}

/** Describes the resolution limit of a tiled wavelet overview. */
function spectrogramAnalysisNote(spectrum: MatlabSpectrogramResult) {
  return spectrum.tiled ? `Full-window wavelet overview${(spectrum.timeStride ?? 1) > 1 ? " · sampled power" : ""} · zoom in for detail` : "";
}

/** Maps a normalized intensity to the MATLAB jet palette. */
function matlabJet(value: number) {
  const scaled = 4 * clamp(value, 0, 1);
  const red = clamp(Math.min(scaled - 1.5, -scaled + 4.5), 0, 1);
  const green = clamp(Math.min(scaled - 0.5, -scaled + 3.5), 0, 1);
  const blue = clamp(Math.min(scaled + 0.5, -scaled + 2.5), 0, 1);
  return [Math.round(red * 255), Math.round(green * 255), Math.round(blue * 255)] as const;
}

/** Bounds the display to the smaller of 150 Hz and the recording's Nyquist frequency. */
function spectrogramDisplayRange(range: SpectrogramFrequencyRange, sampleRate: number) {
  const maximum = Number.isFinite(sampleRate) && sampleRate > 0 ? Math.min(150, sampleRate / 2) : 0;
  const minimumSpan = Math.min(1, maximum);
  const max = clamp(Number.isFinite(range.max) ? range.max : maximum, minimumSpan, maximum);
  const min = clamp(Number.isFinite(range.min) ? range.min : 0, 0, Math.max(0, max - minimumSpan));
  return { min, max, maximum, minimumSpan };
}

/** Chooses readable frequency ticks inside the displayed range. */
function spectrogramFrequencyTicks(min: number, max: number) {
  const span = max - min;
  if (!(span > 0)) return [];
  const magnitude = 10 ** Math.floor(Math.log10(span / 5));
  const step = [1, 2, 5, 10].find((factor) => factor * magnitude >= span / 5)! * magnitude;
  const first = Math.ceil(min / step) * step;
  return Array.from({ length: Math.max(0, Math.floor((max - first) / step + 1e-9) + 1) },
    (_, index) => Number((first + index * step).toPrecision(12)));
}

/** Formats the spectrogram frequency. */
function formatSpectrogramFrequency(frequency: number) {
  return Number(frequency.toPrecision(6)).toString();
}

/** Maps wavelet cells into the visible pixel grid using the MATLAB-compatible color scale. */
function rasterizeMatlabSpectrogram(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  spectrum: MatlabSpectrogramResult,
  viewStart: number,
  viewDuration: number,
  minimumHz: number,
  maximumHz: number,
  colorLimit: number,
) {
  const palette = Array.from({ length: 256 }, (_, index) => matlabJet(index / 255));
  const missingColor = [7, 18, 22];
  const firstTime = spectrum.dataStart + (spectrum.times[0] ?? 0);
  const timeStep = spectrum.width > 1
    ? (spectrum.times[spectrum.width - 1] - spectrum.times[0]) / (spectrum.width - 1)
    : 1 / spectrum.sampleRate;
  const frequencies = spectrum.frequencies;
  const nyquist = spectrum.sampleRate / 2;
  let lastBin = Math.min(spectrum.height, frequencies.length) - 1;
  while (lastBin >= 0 && frequencies[lastBin] > nyquist) lastBin -= 1;
  const lowerEdge = lastBin >= 0
    ? Math.max(0, frequencies[0] - (lastBin > 0 ? (frequencies[1] - frequencies[0]) / 2 : .5)) : Infinity;
  const upperEdge = lastBin >= 0
    ? Math.min(nyquist, frequencies[lastBin] + (lastBin > 0 ? (frequencies[lastBin] - frequencies[lastBin - 1]) / 2 : .5)) : -Infinity;
  // Locate each log-spaced bin by its actual Hz center on the linear axis.
  // Adjacent cells meet halfway between centers; never extend past Nyquist.
  // Walking downward through the centers costs O(height + bins), not O(N*bins).
  let bin = lastBin;
  for (let y = 0; y < height; y += 1) {
    const frequency = maximumHz - ((y + .5) / height) * (maximumHz - minimumHz);
    while (bin > 0 && frequency < (frequencies[bin - 1] + frequencies[bin]) / 2) bin -= 1;
    const validFrequency = frequency >= lowerEdge && frequency <= upperEdge;
    for (let x = 0; x < width; x += 1) {
      const time = viewStart + ((x + .5) / width) * viewDuration;
      const sample = Math.round((time - firstTime) / timeStep);
      const value = validFrequency && bin >= 0 && sample >= 0 && sample < spectrum.width
        ? spectrum.zScores[bin * spectrum.width + sample]
        : Number.NaN;
      const color = Number.isFinite(value)
        ? palette[Math.round(clamp((value + colorLimit) / (2 * colorLimit), 0, 1) * 255)]
        : missingColor;
      const offset = (y * width + x) * 4;
      pixels[offset] = color[0];
      pixels[offset + 1] = color[1];
      pixels[offset + 2] = color[2];
      pixels[offset + 3] = 255;
    }
  }
}

/** Renders wavelet power and coordinates time-frequency browsing, zooming, and color controls. */
export function SpectrogramPanel({
  toolsHost = null,
  controlBindings,
  waveformCanvasRef,
  spectrum,
  progress,
  sampleRate,
  channelCount,
  inputError,
  viewStart,
  viewDuration,
  sessionDuration,
  cursor,
  label,
  onPreviewStart,
  onCommitStart,
  onCenter,
  frequencyRange,
  onFrequencyRangeChange,
  onZoom,
  onHelp,
}: SpectrogramPanelProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // Keep the time axes aligned when either plot or the channel scrollbar changes width.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const waveform = waveformCanvasRef.current;
    if (!panel || !waveform) return;
    /** Matches the time plot to the waveform canvas after subtracting the channel rail. */
    const alignTimePlot = () => {
      const waveformRect = waveform.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      // Measure the canvas, including any width lost to the channel scrollbar.
      panel.style.gridTemplateColumns = `${Math.max(0, waveformRect.left - panelRect.left)}px ${waveformRect.width}px minmax(0, 1fr)`;
    };
    alignTimePlot();
    const observer = new ResizeObserver(alignTimePlot);
    observer.observe(waveform);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [waveformCanvasRef]);
  const rasterCacheRef = useRef<{ spectrum: MatlabSpectrogramResult; key: string; canvas: HTMLCanvasElement } | null>(null);
  const resizeRef = useRef<{ pointerId: number; startY: number; startHeight: number; maximumHeight: number } | null>(null);
  const [spectrogramHeight, setSpectrogramHeight] = useState(DEFAULT_SPECTROGRAM_HEIGHT);
  const previousHeightRef = useRef(DEFAULT_SPECTROGRAM_HEIGHT);
  const interactionRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    originalViewStart: number;
    tool: SpectrogramTool;
  } | null>(null);
  const [tool, setTool] = useState<SpectrogramTool>("browse");
  const [zoomBox, setZoomBox] = useState<SpectrogramZoomBox | null>(null);
  const [colorLimitShift, setColorLimitShift] = useState(0);
  // Apply the same symmetric limits to the color readout and the raster.
  const colorLimit = spectrum ? Math.max(Number.EPSILON, spectrum.colorLimit * Math.exp(colorLimitShift)) : 0;
  const { maximum: maximumDisplayHz, minimumSpan: minimumDisplayHz,
    min: effectiveDisplayMinHz, max: effectiveDisplayMaxHz } = spectrogramDisplayRange(frequencyRange, sampleRate);
  const displayFrequencySpanHz = Math.max(Number.EPSILON, effectiveDisplayMaxHz - effectiveDisplayMinHz);

  // Track the active resize pointer on the window until it releases or cancels.
  useEffect(() => {
    /** Adjusts height from the pointer delta, within the current viewer bounds. */
    const onMove = (event: PointerEvent) => {
      const resize = resizeRef.current;
      if (!resize || resize.pointerId !== event.pointerId) return;
      setSpectrogramHeight(clamp(
        resize.startHeight - (event.clientY - resize.startY),
        MIN_SPECTROGRAM_HEIGHT,
        resize.maximumHeight,
      ));
    };
    /** Ends only the resize owned by the released or canceled pointer. */
    const onUp = (event: PointerEvent) => {
      if (resizeRef.current?.pointerId === event.pointerId) resizeRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  // Repaint the time and frequency axes with the raster for the current window.
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    /** Paints the current plot into its bounded canvas surface. */
    const draw = () => {
      const renderSpan = performanceDiagnostics.beginRender();
      try {
        const rect = canvas.getBoundingClientRect();
        const dpr = boundedCanvasScale(rect.width, rect.height, window.devicePixelRatio || 1);
        canvas.width = Math.floor(rect.width * dpr);
        canvas.height = Math.floor(rect.height * dpr);
        performanceDiagnostics.recordCanvasSurface(
          "spectrogram",
          { width: canvas.width, height: canvas.height },
          { gpuSurfaceCopies: 2 },
        );
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const width = rect.width;
        const height = rect.height;
        const plotLeft = SPECTROGRAM_PLOT_LEFT;
        const plotRight = SPECTROGRAM_PLOT_RIGHT;
        const plotTop = SPECTROGRAM_PLOT_TOP;
        const plotBottom = SPECTROGRAM_PLOT_BOTTOM;
        const plotWidth = Math.max(1, width - plotLeft - plotRight);
        const plotHeight = Math.max(1, height - plotTop - plotBottom);
        ctx.fillStyle = "#071216";
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = "#02080a";
        ctx.fillRect(plotLeft, plotTop, plotWidth, plotHeight);
        const status = inputError || (!(sampleRate > 0)
          ? "Spectrogram unavailable without a valid sample rate"
          : !spectrum ? `Computing full-window Gabor wavelets · ${Math.round(progress * 100)}%…` : "");
        if (status) {
          ctx.fillStyle = "rgba(235,245,243,.6)";
          ctx.font = "10px ui-monospace, monospace";
          ctx.fillText(status, plotLeft + 8, plotTop + 16);
          return;
        }
        if (!spectrum) return;
        const imageWidth = Math.max(1, Math.ceil(plotWidth * dpr));
        const imageHeight = Math.max(1, Math.ceil(plotHeight * dpr));
        const rasterKey = [imageWidth, imageHeight, viewStart, viewDuration,
          effectiveDisplayMinHz, effectiveDisplayMaxHz, colorLimit].join("|");
        let raster = rasterCacheRef.current;
        if (!raster || raster.spectrum !== spectrum || raster.key !== rasterKey) {
          const imageCanvas = raster?.canvas ?? document.createElement("canvas");
          imageCanvas.width = imageWidth;
          imageCanvas.height = imageHeight;
          const imageContext = imageCanvas.getContext("2d");
          if (!imageContext) return;
          const image = imageContext.createImageData(imageWidth, imageHeight);
          rasterizeMatlabSpectrogram(image.data, imageWidth, imageHeight, spectrum,
            viewStart, viewDuration, effectiveDisplayMinHz, effectiveDisplayMaxHz, colorLimit);
          imageContext.putImageData(image, 0, 0);
          raster = { spectrum, key: rasterKey, canvas: imageCanvas };
          rasterCacheRef.current = raster;
        }
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(raster.canvas, plotLeft, plotTop, plotWidth, plotHeight);
        const analysisNote = spectrogramAnalysisNote(spectrum);
        if (analysisNote) {
          // Explicitly distinguish a time-binned, tiled overview from exact
          // short-window output while retaining the shared absolute-time axis.
          ctx.fillStyle = "rgba(235,245,243,.85)";
          ctx.font = "10px ui-monospace, monospace";
          ctx.textAlign = "left";
          ctx.fillText(analysisNote, plotLeft + 8, plotTop + 16, Math.max(1, plotWidth - 16));
        }

        ctx.font = "9px ui-monospace, monospace";
        ctx.lineWidth = 1;
        ctx.textAlign = "right";
        for (const frequency of spectrogramFrequencyTicks(effectiveDisplayMinHz, effectiveDisplayMaxHz)) {
          const y = plotTop + plotHeight * (1 - (frequency - effectiveDisplayMinHz) / displayFrequencySpanHz);
          ctx.strokeStyle = "rgba(255,255,255,.18)";
          ctx.beginPath(); ctx.moveTo(plotLeft, y); ctx.lineTo(plotLeft + plotWidth, y); ctx.stroke();
        }

        ctx.textAlign = "center";
        ctx.fillStyle = "rgba(235,245,243,.62)";
        [0, 0.5, 1].forEach((ratio) => {
          const x = plotLeft + ratio * plotWidth;
          ctx.textAlign = ratio === 0 ? "left" : ratio === 1 ? "right" : "center";
          ctx.fillText(formatClock(viewStart + ratio * viewDuration, true), x, height - 6);
        });

        if (cursor >= viewStart && cursor <= viewStart + viewDuration) {
          const ratio = clamp((cursor - viewStart) / Math.max(Number.EPSILON, viewDuration), 0, 1);
          const x = plotLeft + ratio * plotWidth;
          ctx.save();
          ctx.strokeStyle = "rgba(255,255,255,.9)";
          ctx.setLineDash([5, 4]);
          ctx.beginPath(); ctx.moveTo(x, plotTop); ctx.lineTo(x, plotTop + plotHeight); ctx.stroke();
          ctx.restore();
        }
      } finally {
        renderSpan.finish();
      }
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      performanceDiagnostics.removeCanvasSurface("spectrogram");
    };
  }, [colorLimit, cursor, displayFrequencySpanHz, effectiveDisplayMaxHz, effectiveDisplayMinHz, inputError, progress, sampleRate, spectrum, viewDuration, viewStart]);

  /** Converts the pointer position into a fraction of the plot width. */
  const plotRatio = (clientX: number, canvas: HTMLCanvasElement) => {
    const rect = canvas.getBoundingClientRect();
    return clamp(
      (clientX - rect.left - SPECTROGRAM_PLOT_LEFT)
        / Math.max(1, rect.width - SPECTROGRAM_PLOT_LEFT - SPECTROGRAM_PLOT_RIGHT),
      0,
      1,
    );
  };
  /** Converts the pointer position into the displayed frequency. */
  const frequencyFromPointer = (clientY: number, canvas: HTMLCanvasElement) => {
    const rect = canvas.getBoundingClientRect();
    const plotHeight = Math.max(1, rect.height - SPECTROGRAM_PLOT_TOP - SPECTROGRAM_PLOT_BOTTOM);
    const ratioFromTop = clamp((clientY - rect.top - SPECTROGRAM_PLOT_TOP) / plotHeight, 0, 1);
    return effectiveDisplayMinHz + (1 - ratioFromTop) * displayFrequencySpanHz;
  };
  /** Zooms the box from interaction. */
  const zoomBoxFromInteraction = (
    interaction: NonNullable<typeof interactionRef.current>,
    canvas: HTMLCanvasElement,
  ): SpectrogramZoomBox => {
    const rect = canvas.getBoundingClientRect();
    const minimumX = SPECTROGRAM_PLOT_LEFT;
    const maximumX = Math.max(minimumX, rect.width - SPECTROGRAM_PLOT_RIGHT);
    const minimumY = SPECTROGRAM_PLOT_TOP;
    const maximumY = Math.max(minimumY, rect.height - SPECTROGRAM_PLOT_BOTTOM);
    const startX = clamp(interaction.startX - rect.left, minimumX, maximumX);
    const currentX = clamp(interaction.currentX - rect.left, minimumX, maximumX);
    const startY = clamp(interaction.startY - rect.top, minimumY, maximumY);
    const currentY = clamp(interaction.currentY - rect.top, minimumY, maximumY);
    return {
      left: Math.min(startX, currentX),
      top: Math.min(startY, currentY),
      width: Math.abs(currentX - startX),
      height: Math.abs(currentY - startY),
    };
  };
  /** Bounds the requested start time to the available recording interval. */
  const boundedStart = (requested: number) => clamp(requested, 0, Math.max(0, sessionDuration - viewDuration));
  /** Completes the interaction. */
  const completeInteraction = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const interaction = interactionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) return;
    interaction.currentX = event.clientX;
    interaction.currentY = event.clientY;
    interactionRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (interaction.tool === "box-zoom") {
      const box = zoomBoxFromInteraction(interaction, event.currentTarget);
      setZoomBox(null);
      let timeRange: { start: number; end: number } | null = null;
      let nextFrequencyRange: SpectrogramFrequencyRange | undefined;
      if (box.width >= SPECTROGRAM_MINIMUM_DRAG_PX) {
        const startTime = viewStart + plotRatio(interaction.startX, event.currentTarget) * viewDuration;
        const endTime = viewStart + plotRatio(interaction.currentX, event.currentTarget) * viewDuration;
        timeRange = { start: Math.min(startTime, endTime), end: Math.max(startTime, endTime) };
      }
      if (box.height >= SPECTROGRAM_MINIMUM_DRAG_PX) {
        const startFrequency = frequencyFromPointer(interaction.startY, event.currentTarget);
        const endFrequency = frequencyFromPointer(interaction.currentY, event.currentTarget);
        const nextMinimumHz = Math.max(0, Math.min(startFrequency, endFrequency));
        const nextMaximumHz = Math.min(maximumDisplayHz, Math.max(startFrequency, endFrequency));
        if (nextMaximumHz - nextMinimumHz >= minimumDisplayHz) {
          nextFrequencyRange = { min: nextMinimumHz, max: nextMaximumHz };
        }
      }
      if (timeRange || nextFrequencyRange) {
        // Both axes belong to one box gesture and therefore one undo entry.
        onZoom(timeRange, nextFrequencyRange);
        notifyTutorialAction("spectrogram-zoomed");
      }
      return;
    }
    const distance = interaction.currentX - interaction.startX;
    const moved = Math.abs(distance) >= SPECTROGRAM_MINIMUM_DRAG_PX;
    if (moved) {
      onCommitStart(boundedStart(
        interaction.originalViewStart
        - (distance / Math.max(1, event.currentTarget.getBoundingClientRect().width - SPECTROGRAM_PLOT_LEFT - SPECTROGRAM_PLOT_RIGHT))
          * viewDuration
          * SPECTROGRAM_DRAG_PAN_SCALE,
      ));
    } else {
      onCenter(viewStart + plotRatio(event.clientX, event.currentTarget) * viewDuration);
    }
    notifyTutorialAction("spectrogram-panned");
  };

  // Both toolbar copies share the plot's frequency, interaction, and color state.
  const controls = (
    <div className="spectrogram-toolbar" data-tutorial="spectrogram-controls" role="group" aria-label="Spectrogram controls">
      <div className="spectrogram-modes" role="group" aria-label="Spectrogram interaction mode">
        <button
          type="button" data-tutorial="spectrogram-browse" aria-label="Browse spectrogram" aria-pressed={tool === "browse"}
          onClick={() => { setTool("browse"); setZoomBox(null); notifyTutorialAction("spectrogram-browse"); }}
          title={`Browse: click to center, hold and drag to pan · ${shortcutHint(controlBindings, "spectrogramBrowse")}`}
        ><span>Browse</span><abbr aria-hidden="true">B</abbr></button>
        <button
          type="button" data-tutorial="spectrogram-zoom" aria-label="Box zoom spectrogram" aria-pressed={tool === "box-zoom"}
          onClick={() => { setTool("box-zoom"); notifyTutorialAction("spectrogram-zoom-tool"); }}
          title={`Box zoom: drag a time-frequency area to fit it to the view · ${shortcutHint(controlBindings, "spectrogramZoom")}`}
        ><span>Box zoom</span><abbr aria-hidden="true">Z</abbr></button>
      </div>
      <button type="button" className="spectrogram-help" onClick={onHelp} aria-label="Open spectrogram tutorials" title="Spectrogram tutorials">?</button>
      <div className="spectrogram-setting" role="group" aria-label="Displayed frequency range">
        <span className="spectrogram-setting-label">Frequency</span>
        <div className="spectrogram-stepper">
          <button
            type="button"
            aria-label="Lower maximum displayed frequency"
            disabled={displayFrequencySpanHz <= minimumDisplayHz}
            onClick={() => { onFrequencyRangeChange({ min: effectiveDisplayMinHz, max: Math.max(effectiveDisplayMinHz + minimumDisplayHz, effectiveDisplayMaxHz - 10) }); notifyTutorialAction("spectrogram-adjusted"); }}
            title="Show a narrower, lower-frequency range"
          >−</button>
          <output aria-live="polite">{formatSpectrogramFrequency(effectiveDisplayMinHz)}–{formatSpectrogramFrequency(effectiveDisplayMaxHz)} Hz</output>
          <button
            type="button"
            aria-label="Raise maximum displayed frequency"
            disabled={effectiveDisplayMaxHz >= maximumDisplayHz}
            onClick={() => { onFrequencyRangeChange({ min: effectiveDisplayMinHz, max: Math.min(maximumDisplayHz, effectiveDisplayMaxHz + 10) }); notifyTutorialAction("spectrogram-adjusted"); }}
            title="Show a wider frequency range"
          >+</button>
        </div>
        <button
          type="button"
          aria-label="Reset displayed frequency range"
          data-tutorial="spectrogram-reset"
          onClick={() => {
            onFrequencyRangeChange({ min: 0, max: maximumDisplayHz });
            notifyTutorialAction("spectrogram-adjusted");
          }}
          title="Reset to the default frequency range"
        >↺</button>
      </div>
      <div className="spectrogram-setting spectrogram-color-setting" role="group" aria-label="Wavelet Z-score color limits">
        <span className="spectrogram-setting-label" title="Standard deviations from the pre-click log-power baseline">Z-score limits</span>
        <div className="spectrogram-stepper">
          <button
            type="button" aria-label="Lower spectrogram color limits"
            onClick={() => { setColorLimitShift((value) => clamp(value - 0.1, -6, 6)); notifyTutorialAction("spectrogram-adjusted"); }}
            title={`Lower color limits for more contrast · ${shortcutHint(controlBindings, "spectrogramColorUp")}`}
          >−</button>
          <output aria-live="polite">{spectrum ? `±${Number(colorLimit.toPrecision(3))}` : "–"}</output>
          <button
            type="button" aria-label="Raise spectrogram color limits"
            onClick={() => { setColorLimitShift((value) => clamp(value + 0.1, -6, 6)); notifyTutorialAction("spectrogram-adjusted"); }}
            title={`Raise color limits for less contrast · ${shortcutHint(controlBindings, "spectrogramColorDown")}`}
          >+</button>
        </div>
      </div>
      {!!spectrum?.warnings.length && <details className="spectrogram-warnings">
        <summary aria-label="Spectrogram calculation warnings">Warnings ({spectrum.warnings.length})</summary>
        <div role="status">
          {spectrum.warnings.map((warning) => <p key={warning}>{warning}</p>)}
        </div>
      </details>}
      <span className="spectrogram-source-names" title={label}>{label}</span>
    </div>
  );

  return <div ref={panelRef} className={`spectrogram-panel tool-${tool}`} style={{ height: spectrogramHeight }}>
    {toolsHost && createPortal(<section className="view-spectrogram-controls" aria-label="Spectrogram viewing tools">{controls}</section>, toolsHost)}
    <button
      className="spectrogram-resize-handle"
      type="button"
      role="separator"
      aria-label="Resize spectrogram"
      aria-orientation="horizontal"
      aria-valuemin={MIN_SPECTROGRAM_HEIGHT}
      aria-valuemax={MAX_SPECTROGRAM_HEIGHT}
      aria-valuenow={Math.round(spectrogramHeight)}
      title="Drag up to enlarge; drag down to shrink the spectrogram"
      onPointerDown={/** Captures the starting height and viewer bounds for a resize drag. */ (event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        resizeRef.current = {
          pointerId: event.pointerId,
          startY: event.clientY,
          startHeight: spectrogramHeight,
          maximumHeight: availableSpectrogramHeight(panelRef.current),
        };
      }}
      onDoubleClick={/** Toggles between maximum height and the previous height. */ () => {
        const maximum = availableSpectrogramHeight(panelRef.current);
        setSpectrogramHeight((height) => {
          if (height >= maximum - 2) return clamp(previousHeightRef.current, MIN_SPECTROGRAM_HEIGHT, maximum);
          previousHeightRef.current = height;
          return maximum;
        });
      }}
      onKeyDown={/** Applies the configured keyboard resize step within the available height. */ (event) => {
        const action = shortcutAction(event, controlBindings, ["spectrogramResize"]);
        if (!action) return;
        event.preventDefault();
        const adjustment = action === "spectrogramGrow" ? 20 : -20;
        setSpectrogramHeight((height) => clamp(
          height + adjustment,
          MIN_SPECTROGRAM_HEIGHT,
          availableSpectrogramHeight(panelRef.current),
        ));
      }}
    />
    <div className="spectrogram-label" title={`${label} · ${channelCount}-channel raw power average · MATLAB Gabor wavelets · ${spectrum ? `${spectrum.height} log-spaced analysis bins ${formatSpectrogramFrequency(spectrum.frequencies[0])}–${formatSpectrogramFrequency(spectrum.frequencies[spectrum.height - 1])} Hz` : "Up to 60 log-spaced analysis bins"} · true-Hz axis limited to Nyquist · pre-click log-power Z-score${spectrum ? ` · Analysis: ${spectrogramAnalysisRange(spectrum)}${spectrum.tiled ? " · overlapping tiles, time-bin averaged overview" : " · exact full-window transform"}` : ""}${spectrum?.warnings.length ? ` · ${spectrum.warnings.join(" · ")}` : ""}`}>
      <strong>{channelCount > 1 ? `Average (${channelCount})` : label}</strong>
      <div className="spectrogram-frequency-axis" aria-label="Frequency (Hz)" style={{ top: SPECTROGRAM_PLOT_TOP, bottom: SPECTROGRAM_PLOT_BOTTOM }}>
        <span className="spectrogram-frequency-title">Frequency (Hz)</span>
        {spectrogramFrequencyTicks(effectiveDisplayMinHz, effectiveDisplayMaxHz).map((frequency) =>
          <span className="spectrogram-frequency-tick" key={frequency} style={{ top: `${100 * (1 - (frequency - effectiveDisplayMinHz) / displayFrequencySpanHz)}%` }}>{formatSpectrogramFrequency(frequency)}</span>)}
      </div>
    </div>
    <div className="spectrogram-canvas-shell">
      {controls}
      <canvas
        ref={ref}
        data-tutorial="spectrogram-plot"
        aria-busy={!spectrum && !inputError}
        tabIndex={0}
        role="img"
        aria-label={`${label} MATLAB Gabor wavelet Z-score spectrogram. ${tool === "box-zoom" ? "Box zoom selected; drag a time-frequency area to zoom." : "Browse selected; click to center or drag to pan."}`}
        onPointerDown={/** Captures the pointer and remembers the tool and viewport at drag start. */ (event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          interactionRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            currentX: event.clientX,
            currentY: event.clientY,
            originalViewStart: viewStart,
            tool,
          };
          setZoomBox(null);
        }}
        onPointerMove={/** Updates the box selection or previews a bounded time shift. */ (event) => {
          const interaction = interactionRef.current;
          if (!interaction || interaction.pointerId !== event.pointerId) return;
          interaction.currentX = event.clientX;
          interaction.currentY = event.clientY;
          if (interaction.tool === "box-zoom") {
            setZoomBox(zoomBoxFromInteraction(interaction, event.currentTarget));
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          if (Math.abs(interaction.currentX - interaction.startX) < SPECTROGRAM_MINIMUM_DRAG_PX) return;
          const next = interaction.originalViewStart
            - ((interaction.currentX - interaction.startX) / Math.max(1, rect.width - SPECTROGRAM_PLOT_LEFT - SPECTROGRAM_PLOT_RIGHT))
              * viewDuration
              * SPECTROGRAM_DRAG_PAN_SCALE;
          onPreviewStart(boundedStart(next));
        }}
        onPointerUp={completeInteraction}
        onPointerCancel={/** Clears an interrupted gesture and restores the starting time after a browse drag. */ (event) => {
          const interaction = interactionRef.current;
          if (!interaction || interaction.pointerId !== event.pointerId) return;
          interactionRef.current = null;
          setZoomBox(null);
          if (interaction.tool === "browse") onCommitStart(interaction.originalViewStart);
        }}
        onKeyDown={/** Routes spectrogram shortcuts while allowing Escape to clear the shared selection. */ (event) => {
          if (matchesShortcut(event, controlBindings, "clear")) {
            setTool("browse");
            setZoomBox(null);
            return;
          }
          const action = shortcutAction(event, controlBindings, ["spectrogram"]);
          if (!action) return;
          event.preventDefault();
          event.stopPropagation();
          if (action === "spectrogramLeft") onCommitStart(boundedStart(viewStart - viewDuration * 0.15));
          else if (action === "spectrogramRight") onCommitStart(boundedStart(viewStart + viewDuration * 0.15));
          else if (action === "spectrogramColorUp") setColorLimitShift((value) => clamp(value - 0.1, -6, 6));
          else if (action === "spectrogramColorDown") setColorLimitShift((value) => clamp(value + 0.1, -6, 6));
          else if (action === "spectrogramBrowse") { setTool("browse"); setZoomBox(null); }
          else if (action === "spectrogramZoom") setTool("box-zoom");
          if (action === "spectrogramBrowse") notifyTutorialAction("spectrogram-browse");
          else if (action === "spectrogramZoom") notifyTutorialAction("spectrogram-zoom-tool");
          else if (action === "spectrogramLeft" || action === "spectrogramRight") notifyTutorialAction("spectrogram-panned");
          else notifyTutorialAction("spectrogram-adjusted");
        }}
      />
      {zoomBox && <div className="spectrogram-zoom-box" aria-hidden="true" style={zoomBox} />}
    </div>
  </div>;
}
