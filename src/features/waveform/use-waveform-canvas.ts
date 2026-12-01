/*
Purpose: Paints and measures the waveform canvas at the workspace hook positions.
File Dependencies: src/features/waveform/channel-layout.ts, src/infrastructure/recordings/eeg-core.ts,
  src/shared/time/time-grid.ts, src/infrastructure/storage/review-workspace.ts,
  src/features/annotations/timeline-density.ts, src/features/waveform/waveform-canvas-drawing.ts,
  src/features/waveform/waveform-geometry.ts, src/features/waveform/waveform-viewport.ts,
  src/features/annotations/workspace-annotations.ts, src/features/waveform/workspace-display.ts,
  src/shared/diagnostics/workspace-performance.ts, src/features/waveform/workspace-readout.ts.
*/


import { useLayoutEffect, type Dispatch, type RefObject, type SetStateAction } from "react";
import { LEGACY_RAW_COUNTS_PER_ROW, type MontageMode, type RecordingMeta } from "../../infrastructure/recordings/eeg-core";
import { formatTimeGridClock, measuredTimeGridInterval } from "../../shared/time/time-grid";
import { channelPlotGeometry, type ChannelRowLayout } from "./channel-layout";
import { clusterTimelineDensity } from "../annotations/timeline-density";
import { envelopeWindowMatchesViewport } from "./waveform-geometry";
import { boundedCanvasScale, drawContinuousTrace, drawSampleClippingRibbon } from "./waveform-canvas-drawing";
import { type Annotation, annotationGeometry, annotationLabel } from "../annotations/workspace-annotations";
import { CHANNEL_RAIL_HEADER_HEIGHT, clamp, type DisplayWindow, type TraceDisplayMode, MAX_INTERACTIVE_TIMELINE_ANNOTATIONS, TIMELINE_DENSITY_BINS_PER_TRACK } from "./workspace-display";
import { performanceDiagnostics } from "../../shared/diagnostics/workspace-performance";
import { formatAmplitude, formatRelativeTime } from "./workspace-readout";
import type { LabelLibrary } from "../../infrastructure/storage/review-workspace";
import type { NormalizedVerticalViewport } from "./waveform-viewport";

/** The workspace owns the input state and the refs shared with scrolling and navigation. */
type WaveformCanvasInputs = {
  activeCandidateTime: number | null;
  activeCandidateVisible: boolean;
  activeSessionContentView: "recording" | "structure";
  canvasRef: RefObject<HTMLCanvasElement | null>;
  channelRowLayout: ChannelRowLayout;
  channelScrollOffsetRef: RefObject<number>;
  channelSelectionActive: boolean;
  display: DisplayWindow;
  displayAnnotations: Annotation[];
  displaySettingsKey: string;
  expandedChannels: boolean;
  focusedChannel: number;
  gain: number;
  hasRecording: boolean;
  labelLibrary: LabelLibrary;
  labelsVisible: boolean;
  legacyRawCountDisplay: boolean;
  markOnset: number | null;
  meta: RecordingMeta;
  montage: MontageMode;
  setWaveformWidth: Dispatch<SetStateAction<number>>;
  spectrogramChannels: number[];
  timebase: number;
  traceDisplayMode: TraceDisplayMode;
  viewStart: number;
  waveDrawRef: RefObject<() => void>;
  waveformFrameRef: RefObject<HTMLCanvasElement | null>;
  waveformScrollRef: RefObject<HTMLDivElement | null>;
  waveformVerticalViewport: NormalizedVerticalViewport | null;
  waveformWidthRef: RefObject<number>;
};

/** Draws the current waveform and schedules a new resolution request when the mounted canvas changes width. */
export function useWaveformCanvas({
  activeCandidateTime,
  activeCandidateVisible,
  activeSessionContentView,
  canvasRef,
  channelRowLayout,
  channelScrollOffsetRef,
  channelSelectionActive,
  display,
  displayAnnotations,
  displaySettingsKey,
  expandedChannels,
  focusedChannel,
  gain,
  hasRecording,
  labelLibrary,
  labelsVisible,
  legacyRawCountDisplay,
  markOnset,
  meta,
  montage,
  setWaveformWidth,
  spectrogramChannels,
  timebase,
  traceDisplayMode,
  viewStart,
  waveDrawRef,
  waveformFrameRef,
  waveformScrollRef,
  waveformVerticalViewport,
  waveformWidthRef,
}: WaveformCanvasInputs) {
  // Paint before the browser displays a new view or a new set of prepared samples.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      if (waveformFrameRef.current) {
        waveformFrameRef.current.width = 0;
        waveformFrameRef.current.height = 0;
        waveformFrameRef.current = null;
      }
      return;
    }
    /** Paints the current plot into its bounded canvas surface. */
    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const canvasScale = boundedCanvasScale(rect.width, rect.height, window.devicePixelRatio || 1);
      const backingWidth = Math.max(1, Math.floor(rect.width * canvasScale));
      const backingHeight = Math.max(1, Math.floor(rect.height * canvasScale));
      const frame = waveformFrameRef.current ??= document.createElement("canvas");
      if (frame.width !== backingWidth) frame.width = backingWidth;
      if (frame.height !== backingHeight) frame.height = backingHeight;
      const context = frame.getContext("2d", { alpha: false });
      if (!context) return;
      const renderSpan = performanceDiagnostics.beginRender();
      performanceDiagnostics.recordCanvasSurface(
        "waveform",
        { width: backingWidth, height: backingHeight },
        { gpuSurfaceCopies: 2 },
      );
      performanceDiagnostics.recordCanvasSurface("waveform-frame", { width: backingWidth, height: backingHeight });
      /** Copies the completed waveform frame to the visible canvas and finishes timing. */
      const presentFrame = () => {
        const output = canvas.getContext("2d", { alpha: false });
        if (!output) { renderSpan.finish(); return; }
        if (canvas.width !== backingWidth) canvas.width = backingWidth;
        if (canvas.height !== backingHeight) canvas.height = backingHeight;
        output.setTransform(1, 0, 0, 1, 0, 0);
        output.drawImage(frame, 0, 0);
        renderSpan.finish();
      };
      context.setTransform(canvasScale, 0, 0, canvasScale, 0, 0);
      context.lineJoin = "bevel";
      context.lineCap = "butt";
      context.miterLimit = 1;
      const width = rect.width;
      const height = rect.height;
      const displayStart = viewStart;
      const displayEnd = displayStart + timebase;
      context.fillStyle = "#071216";
      context.fillRect(0, 0, width, height);

      // A montage/filter change invalidates the old traces immediately. Neither
      // scrolling nor resizing may repaint them under the newly selected mode.
      if (display.settingsKey !== displaySettingsKey) {
        presentFrame();
        return;
      }

      const plotTop = CHANNEL_RAIL_HEADER_HEIGHT;
      const plotHeight = Math.max(1, height - plotTop);
      const { rowHeight, yForUnit } = channelPlotGeometry(channelRowLayout, plotHeight, expandedChannels, waveformVerticalViewport);
      // A changed montage can clamp scrollTop before its scroll event fires.
      // Match the channel rail and hit testing using the live offset each paint.
      const rowScrollOffset = expandedChannels
        ? waveformScrollRef.current?.scrollTop ?? channelScrollOffsetRef.current
        : 0;
      /** Returns the top edge of the requested display row. */
      const rowTopForChannel = (channel: number) => plotTop + yForUnit(channelRowLayout.rowStartUnits[channel])
        - rowScrollOffset;
      const lastRowBottom = display.labels.length ? rowTopForChannel(display.labels.length - 1) + rowHeight : height;
      const plotBottom = Math.max(plotTop, Math.min(height, lastRowBottom));

      context.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
      context.textAlign = "center";
      context.textBaseline = "top";
      const secondsPerGrid = measuredTimeGridInterval(timebase, width, (interval) => {
        const gridLabelReference = activeCandidateTime !== null
          ? formatRelativeTime(Math.max(
              Math.abs(displayStart - activeCandidateTime),
              Math.abs(displayEnd - activeCandidateTime),
            )).replace(" s", "")
          : formatTimeGridClock(displayEnd, interval);
        return context.measureText(gridLabelReference).width;
      }, { candidateRelative: activeCandidateTime !== null });
      const gridAnchor = activeCandidateTime ?? 0;
      const firstGridIndex = Math.ceil((displayStart - gridAnchor) / secondsPerGrid);
      for (let gridIndex = firstGridIndex; ; gridIndex += 1) {
        const second = gridAnchor + gridIndex * secondsPerGrid;
        if (second > displayEnd + 1e-9) break;
        if (second < 0 || second > meta.durationSec) continue;
        const x = ((second - displayStart) / timebase) * width;
        context.strokeStyle = gridIndex % 5 === 0 ? "rgba(133,171,181,.20)" : "rgba(133,171,181,.09)";
        context.beginPath(); context.moveTo(x, 0); context.lineTo(x, plotBottom); context.stroke();
        context.fillStyle = "rgba(167,190,197,.74)";
        context.fillText(
          activeCandidateTime !== null
            ? formatRelativeTime(second - activeCandidateTime).replace(" s", "")
            : formatTimeGridClock(second, secondsPerGrid),
          x,
          5,
        );
      }

      for (const region of display.flatlineRegions) {
        if (region.endSec <= displayStart || region.startSec >= displayEnd) continue;
        const x1 = ((Math.max(region.startSec, displayStart) - displayStart) / timebase) * width;
        const x2 = ((Math.min(region.endSec, displayEnd) - displayStart) / timebase) * width;
        context.fillStyle = "rgba(243, 187, 95, .08)";
        context.fillRect(x1, plotTop, Math.max(1, x2 - x1), plotBottom - plotTop);
        context.fillStyle = "rgba(243, 187, 95, .74)";
        context.textAlign = "left";
        context.fillText("RAW SOURCE FLATLINE", x1 + 4, CHANNEL_RAIL_HEADER_HEIGHT + 3);
        context.textAlign = "center";
      }

      // Selection stores source identities, while montage/group rows can be reordered.
      const selectedSources = new Set(spectrogramChannels);
      /** Reports whether the value is selected channel. */
      const isSelectedChannel = (channel: number) => selectedSources.size
        ? selectedSources.has(display.primarySourceIndices[channel])
        : channelSelectionActive && channel === focusedChannel;

      if (activeCandidateVisible && activeCandidateTime !== null && activeCandidateTime >= displayStart && activeCandidateTime <= displayEnd) {
        const eventX = ((activeCandidateTime - displayStart) / timebase) * width;
        context.save();
        context.strokeStyle = "rgba(232, 240, 239, .9)";
        context.lineWidth = 1.2;
        context.setLineDash([6, 4]);
        context.beginPath(); context.moveTo(eventX, plotTop); context.lineTo(eventX, height); context.stroke();
        context.setLineDash([]);
        context.fillStyle = "rgba(232, 240, 239, .94)";
        context.textAlign = eventX > width - 150 ? "right" : "left";
        context.fillText("SOURCE EVENT · 0.000 s", eventX + (eventX > width - 150 ? -5 : 5), plotTop + 4);
        context.restore();
      }

      for (let channel = 0; channel < display.data.length; channel += 1) {
        const rowTop = rowTopForChannel(channel);
        const center = rowTop + rowHeight * 0.5;
        if (rowTop + rowHeight < plotTop || rowTop > height) continue;
        if (isSelectedChannel(channel)) {
          context.fillStyle = "rgba(90, 169, 255, .065)";
          context.fillRect(0, rowTop, width, rowHeight);
          if (rowHeight >= 2) {
            context.strokeStyle = "rgba(90, 169, 255, .28)";
            context.strokeRect(.5, rowTop + .5, width - 1, rowHeight - 1);
          }
        }
        context.strokeStyle = "rgba(116,153,162,.11)";
        context.beginPath(); context.moveTo(0, center); context.lineTo(width, center); context.stroke();
      }

      const waveformAnnotations = labelsVisible ? displayAnnotations : [];
      if (timebase > 5 * 60 && waveformAnnotations.length > MAX_INTERACTIVE_TIMELINE_ANNOTATIONS) {
        const densityBins = clusterTimelineDensity(
          waveformAnnotations.filter((item) => annotationGeometry(item) !== "session"),
          { start: displayStart, end: displayEnd },
          TIMELINE_DENSITY_BINS_PER_TRACK,
        );
        for (const bin of densityBins) {
          const x1 = ((bin.start - displayStart) / timebase) * width;
          const x2 = ((bin.end - displayStart) / timebase) * width;
          const alpha = Math.min(.16, .035 + Math.log2(bin.count + 1) * .025);
          context.fillStyle = bin.track === "context"
            ? `rgba(102, 174, 245, ${alpha})`
            : bin.track === "windowed"
              ? `rgba(243, 187, 95, ${alpha})`
              : `rgba(239, 127, 115, ${alpha})`;
          context.fillRect(x1, 0, Math.max(2, x2 - x1), height);
        }
      } else {
        for (const item of waveformAnnotations) {
          if (item.end < displayStart || item.start > displayEnd) continue;
          const label = annotationLabel(item, labelLibrary);
          if (!label) continue;
          const x1 = ((Math.max(item.start, displayStart) - displayStart) / timebase) * width;
          const geometry = annotationGeometry(item);
          if (geometry === "session") continue;
          const x2 = geometry === "point" ? x1 : ((Math.min(item.end, displayEnd) - displayStart) / timebase) * width;
          context.globalAlpha = item.status === "suggestion" ? 0.07 : item.status === "draft" ? 0.11 : 0.075;
          context.fillStyle = label.color;
          context.fillRect(x1, 0, Math.max(geometry === "point" ? 2 : x2 - x1, 2), height);
          context.globalAlpha = 1;
          if (geometry === "point") {
            context.strokeStyle = label.color;
            context.setLineDash(item.status === "suggestion" ? [4, 4] : []);
            context.beginPath(); context.moveTo(x1, 20); context.lineTo(x1, height); context.stroke();
            context.setLineDash([]);
          }
        }
      }

      const traceOrder = display.data.map((_, index) => index).sort((left, right) => {
        return Number(isSelectedChannel(left)) - Number(isSelectedChannel(right)) || left - right;
      });
      const confineTracesToRows = traceDisplayMode === "clamped";
      for (const channel of traceOrder) {
        const values = display.data[channel];
        const sampleRate = display.sampleRates[channel] ?? 1;
        const rowStartSec = display.startSecs[channel] ?? displayStart;
        const rowTop = rowTopForChannel(channel);
        const center = rowTop + rowHeight * 0.5;
        if (rowTop + rowHeight < plotTop || rowTop > height) continue;
        if (!values.length || !(sampleRate > 0)) continue;
        const scale = legacyRawCountDisplay
          ? (rowHeight * gain) / LEGACY_RAW_COUNTS_PER_ROW
          : (rowHeight * 0.36 * gain) / 100;
        const selected = isSelectedChannel(channel);
        let overflow = false;
        context.save();
        context.beginPath();
        if (confineTracesToRows) context.rect(0, rowTop, width, rowHeight);
        else context.rect(0, plotTop, width, plotHeight);
        context.clip();
        context.strokeStyle = selected ? "rgba(242, 255, 251, 1)" : "rgba(218, 235, 232, .72)";
        context.lineWidth = selected ? 1.25 : 0.85;
        const envelope = display.envelopes[channel];
        if (envelope) {
          const baseline = display.traceBaselines[channel] ?? 0;
          overflow = drawContinuousTrace(
            context,
            values,
            envelope.startSec,
            envelope.bucketDurationSec,
            0.5,
            displayStart,
            timebase,
            width,
            center,
            rowTop,
            rowHeight,
            baseline,
            scale,
            confineTracesToRows,
            plotTop,
            plotHeight,
            envelope.gaps,
            envelope,
          );
          if (confineTracesToRows
            && envelopeWindowMatchesViewport(
                envelope.startSec,
                envelope.bucketDurationSec,
                values.length,
                displayStart,
                timebase,
              )) {
            drawSampleClippingRibbon(
              context,
              envelope.minima,
              envelope.maxima,
              envelope.gaps,
              envelope.startSec,
              envelope.bucketDurationSec,
              displayStart,
              timebase,
              width,
              rowTop,
              rowHeight,
              baseline,
              scale,
            );
          }
        } else {
          const baseline = display.traceBaselines[channel] ?? 0;
          overflow = drawContinuousTrace(
            context,
            values,
            rowStartSec,
            1 / sampleRate,
            0,
            displayStart,
            timebase,
            width,
            center,
            rowTop,
            rowHeight,
            baseline,
            scale,
            confineTracesToRows,
            plotTop,
            plotHeight,
          );
          if (confineTracesToRows) {
            drawSampleClippingRibbon(
              context,
              values,
              values,
              undefined,
              rowStartSec,
              1 / sampleRate,
              displayStart,
              timebase,
              width,
              rowTop,
              rowHeight,
              baseline,
              scale,
            );
          }
        }
        context.restore();
        if (confineTracesToRows && overflow) {
          const markerHalfHeight = Math.min(4, rowHeight * .4);
          context.fillStyle = "rgba(255, 135, 120, .92)";
          context.beginPath();
          context.moveTo(width - 7, center - markerHalfHeight);
          context.lineTo(width - 2, center);
          context.lineTo(width - 7, center + markerHalfHeight);
          context.closePath();
          context.fill();
        }
      }

      const scaleRow = clamp(focusedChannel, 0, Math.max(0, display.data.length - 1));
      if (display.data.length) {
        const scale = legacyRawCountDisplay
          ? (rowHeight * gain) / LEGACY_RAW_COUNTS_PER_ROW
          : (rowHeight * 0.36 * gain) / 100;
        const barValue = (legacyRawCountDisplay ? 5_000 : 100) / gain;
        const x = Math.max(18, width - 34);
        const y = rowTopForChannel(scaleRow) + rowHeight * .5;
        const halfHeight = barValue * scale * .5;
        if (y + halfHeight >= plotTop && y - halfHeight <= height) {
          context.strokeStyle = "rgba(90, 169, 255, .95)";
          context.lineWidth = 1.25;
          context.beginPath();
          context.moveTo(x, y - halfHeight); context.lineTo(x, y + halfHeight);
          context.moveTo(x - 4, y - halfHeight); context.lineTo(x + 4, y - halfHeight);
          context.moveTo(x - 4, y + halfHeight); context.lineTo(x + 4, y + halfHeight);
          context.stroke();
          context.fillStyle = "rgba(155, 225, 207, .92)";
          context.textAlign = "right";
          context.textBaseline = "middle";
          context.fillText(
            legacyRawCountDisplay
              ? `${Math.round(barValue).toLocaleString()} counts`
              : formatAmplitude(barValue, display.units[scaleRow] || "a.u."),
            x - 7,
            y,
          );
        }
      }

      if (markOnset !== null) {
        const onsetX = ((markOnset - displayStart) / timebase) * width;
        context.strokeStyle = "#5aa9ff";
        context.lineWidth = 2;
        context.setLineDash([7, 4]);
        context.beginPath(); context.moveTo(onsetX, 0); context.lineTo(onsetX, height); context.stroke();
        context.setLineDash([]);
      }
      if (display.labels.length && lastRowBottom >= plotTop && lastRowBottom <= height) {
        context.fillStyle = "#3b5660";
        context.fillRect(0, Math.min(height - 1, lastRowBottom), width, 1);
      }
      presentFrame();
    };
    waveDrawRef.current = draw;
    draw();
    return () => {
      waveDrawRef.current = () => {};
      performanceDiagnostics.removeCanvasSurface("waveform");
      performanceDiagnostics.removeCanvasSurface("waveform-frame");
    };
  }, [activeCandidateTime, activeSessionContentView, activeCandidateVisible, canvasRef, channelScrollOffsetRef, displayAnnotations,
    channelRowLayout, channelSelectionActive, display, displaySettingsKey, expandedChannels, focusedChannel, gain,
    labelLibrary, labelsVisible, legacyRawCountDisplay, markOnset, meta.durationSec, montage, spectrogramChannels, timebase,
    traceDisplayMode, viewStart, waveDrawRef, waveformFrameRef, waveformScrollRef, waveformVerticalViewport]);

  // Observe the mounted waveform and request new samples only when its width changes.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    /** Updates the waveform width before requesting data at the new resolution. */
    const measure = () => {
      const nextWidth = Math.max(1, Math.round(canvas.getBoundingClientRect().width));
      if (waveformWidthRef.current === nextWidth) {
        waveDrawRef.current();
        return;
      }
      waveformWidthRef.current = nextWidth;
      // The width state drives the data reduction and then the normal draw
      // effect. Avoid drawing the old display at the new size first.
      setWaveformWidth(nextWidth);
    };
    // The canvas is absent on blank sessions and in file-structure view, so
    // measure as soon as the recording view remounts it.
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [activeSessionContentView, canvasRef, hasRecording, setWaveformWidth, waveDrawRef, waveformWidthRef]);
}
