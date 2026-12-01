/*
Purpose: Projects and draws waveform traces and clipping severity in a bounded canvas.
File Dependencies: src/features/waveform/waveform-geometry.ts, src/features/waveform/waveform-peak-path.ts.
*/


import { visitWaveformPeakSamples } from "./waveform-peak-path";
import {
  clippingExcessIntensity,
  clippingSeverityColor,
  gaussianClippingHaloIntensity,
  traceClippingRange,
} from "./waveform-geometry";

// The waveform is continuously repainted while navigating. A HiDPI backing
// store made a large desktop pane rasterize up to eight million pixels for
// every paint, even though EEG detail is already bounded to CSS pixel columns.
// One backing pixel per CSS pixel keeps trace geometry clinically faithful and
// prevents dense signals from multiplying antialiasing work by DPR squared.
const CANVAS_PIXEL_BUDGET = 4_000_000;

const MAX_WAVEFORM_CANVAS_SCALE = 1;

const TRACE_ROW_EDGE_INSET_PX = 4;

/** Bounds a plotted sample to its channel row when clamping is enabled. */
function confineTraceYValueToRow(y: number, rowTop: number, rowHeight: number) {
  const rowBottom = rowTop + rowHeight;
  // A stroke centered exactly on the clip boundary loses half its width and
  // can look broken during high-amplitude montage excursions. Keep the trace
  // inside the row with a small gap from the neighboring channel and its
  // clipping ribbon, while preserving the separate overflow indication.
  const edgeInset = Math.min(TRACE_ROW_EDGE_INSET_PX, rowHeight / 2);
  const visibleTop = rowTop + edgeInset;
  const visibleBottom = rowBottom - edgeInset;
  if (Number.isFinite(y)) return Math.min(visibleBottom, Math.max(visibleTop, y));
  if (y === Number.NEGATIVE_INFINITY) return visibleTop;
  if (y === Number.POSITIVE_INFINITY) return visibleBottom;
  return (rowTop + rowBottom) / 2;
}

/** Reports whether a plotted sample extends outside its channel row. */
function traceYOverflowsRow(y: number, rowTop: number, rowHeight: number) {
  // Warn whenever the actual inset clamp alters a sample, not only after it
  // crosses the outer row boundary. Samples exactly on the clamp remain valid.
  return !Number.isFinite(y) || y !== confineTraceYValueToRow(y, rowTop, rowHeight);
}

/** Emits a continuous waveform path while preserving finite runs, peaks, and clipping rules. */
export function drawContinuousTrace(
  context: CanvasRenderingContext2D,
  values: ArrayLike<number>,
  startSec: number,
  sampleDurationSec: number,
  sampleTimeOffset: number,
  displayStart: number,
  timebase: number,
  width: number,
  center: number,
  rowTop: number,
  rowHeight: number,
  baseline: number,
  scale: number,
  confineToRow: boolean,
  plotTop: number,
  plotHeight: number,
  gaps?: ArrayLike<number>,
  extrema?: { minima: ArrayLike<number>; maxima: ArrayLike<number> },
) {
  let overflow = false;
  let connected = false;
  context.beginPath();
  /** Projects a finite waveform point and preserves gaps and clipping state. */
  const emit = (index: number, value: number, beginsRun: boolean) => {
    if (beginsRun) connected = false;
    if (!Number.isFinite(value) || gaps?.[index]) {
      connected = false;
      return;
    }
    const sampleTime = startSec + (index + sampleTimeOffset) * sampleDurationSec;
    const x = ((sampleTime - displayStart) / timebase) * width;
    const rawY = center - (value - baseline) * scale;
    const y = confineToRow
      ? confineTraceYValueToRow(rawY, rowTop, rowHeight)
      : confineTraceYValueToRow(rawY, plotTop, plotHeight);
    if (confineToRow && traceYOverflowsRow(rawY, rowTop, rowHeight)) {
      overflow = true;
    }
    if (connected) context.lineTo(x, y);
    else context.moveTo(x, y);
    connected = true;
  };
  const first = Math.max(0, Math.floor((displayStart - startSec) / sampleDurationSec - sampleTimeOffset) - 1);
  const end = Math.min(values.length, Math.ceil((displayStart + timebase - startSec) / sampleDurationSec - sampleTimeOffset) + 2);
  if (extrema) {
    // Overview buckets encode ranges, not exact within-bucket peak times.
    // Draw both original extrema at the fixed bucket center, never its mean.
    for (let index = first; index < end; index += 1) {
      emit(index, extrema.minima[index], false);
      emit(index, extrema.maxima[index], false);
    }
  } else {
    visitWaveformPeakSamples(values, first, end,
      (index) => ((startSec + (index + sampleTimeOffset) * sampleDurationSec - displayStart) / timebase) * width,
      emit);
  }
  context.stroke();
  return overflow;
}

/** Draws clipping indicators from sample excursions beyond each channel row. */
export function drawSampleClippingRibbon(
  context: CanvasRenderingContext2D,
  minima: ArrayLike<number>,
  maxima: ArrayLike<number>,
  gaps: ArrayLike<number> | undefined,
  startSec: number,
  bucketDurationSec: number,
  displayStart: number,
  timebase: number,
  width: number,
  rowTop: number,
  rowHeight: number,
  baseline: number,
  pixelsPerUnit: number,
) {
  if (rowHeight < 4 || !minima.length || maxima.length !== minima.length) return;
  const range = traceClippingRange(rowHeight, baseline, pixelsPerUnit, TRACE_ROW_EDGE_INSET_PX);
  if (!range) return;
  const haloColorScale = .3;
  const ribbonTop = rowTop + rowHeight - Math.min(3, rowHeight * .08);
  for (let index = 0; index < minima.length; index += 1) {
    if (gaps?.[index] || !Number.isFinite(minima[index]) || !Number.isFinite(maxima[index])) continue;
    const haloIntensity = gaussianClippingHaloIntensity(
      minima,
      maxima,
      gaps,
      index,
      range.minimum,
      range.maximum,
      range.fullIntensityExcess,
    );
    if (haloIntensity < .005) continue;
    const left = ((startSec + index * bucketDurationSec - displayStart) / timebase) * width;
    const right = ((startSec + (index + 1) * bucketDurationSec - displayStart) / timebase) * width;
    const bucketWidth = Math.max(1, right - left);
    context.fillStyle = clippingSeverityColor(haloIntensity * haloColorScale);
    context.fillRect(left, ribbonTop, bucketWidth, rowTop + rowHeight - ribbonTop);

    const localIntensity = clippingExcessIntensity(
      minima[index],
      maxima[index],
      range.minimum,
      range.maximum,
      range.fullIntensityExcess,
    );
    if (localIntensity < .005) continue;
    const peakWidth = Math.min(bucketWidth, Math.max(1, bucketWidth * .3));
    context.fillStyle = clippingSeverityColor(localIntensity);
    context.fillRect(
      left + (bucketWidth - peakWidth) / 2,
      ribbonTop,
      peakWidth,
      rowTop + rowHeight - ribbonTop,
    );
  }
}

/** Limits canvas pixel scaling to the configured backing-store budget. */
export function boundedCanvasScale(width: number, height: number, requestedScale: number) {
  const safeArea = Math.max(1, width * height);
  return Math.min(
    Math.max(0.1, requestedScale),
    MAX_WAVEFORM_CANVAS_SCALE,
    Math.sqrt(CANVAS_PIXEL_BUDGET / safeArea),
  );
}
