/*
Purpose: Defines the prepared display, viewport types, and shared rendering limits.
File Dependencies: src/infrastructure/recordings/eeg-core.ts.
*/


import { type SignalSamples } from "../../infrastructure/recordings/eeg-core";

/** Prepared channel samples and their source time grid for one visible window. */
export type DisplayWindow = {
  /** Wider prepared data used by continuously scrolling playback. */
  playbackBuffer?: boolean;
  /** Processing identity prevents old values appearing under newly selected controls. */
  settingsKey?: string;
  data: SignalSamples[];
  /** Recording references stay fixed during panning, progressive loads, and painting. */
  traceBaselines: number[];
  recordingAnchored?: boolean;
  /** Exact source extrema retained for clipping and dropout metadata. */
  envelopes: Array<{
    minima: SignalSamples;
    maxima: SignalSamples;
    gaps: Uint8Array;
    variation?: Float32Array;
    startSec: number;
    bucketDurationSec: number;
  } | null>;
  labels: string[];
  sampleRates: number[];
  sourceSampleRates: number[];
  sourceStartSampleIndices?: (number | null)[];
  timingConvention?: "matlab-window";
  /** Absolute time represented by sample zero for each displayed row. */
  startSecs: number[];
  units: string[];
  sourceIndices: number[][];
  primarySourceIndices: number[];
  warnings: string[];
  viewStart: number;
  /** Requested duration used to prepare this display, not an inferred sample count. */
  viewDuration?: number;
  flatlineRegions: Array<{ startSec: number; endSec: number }>;
  /** Only present while drawing a progressively indexed recording overview. */
  indexedThroughSec?: number;
  /** A coarse preview is usable while the requested finer grid is still loading. */
  refiningOverview?: boolean;
  processingThroughSec?: number;
  /** Absolute start of the unread tail, never represented as a flat signal. */
  unreadAfterSec?: number;
};

/** A selection in recording seconds and normalized vertical plot coordinates. */
export type InspectionBox = {
  dragged: boolean;
  start: number;
  end: number;
  startRow: number;
  endRow: number;
  top: number;
  bottom: number;
  channelLabels: string[];
  sourceIndices: number[];
};

/** Selects the vertical boundary used when painting excursions. */
export type TraceDisplayMode = "clamped" | "overlap";

/** Bounds a value to the inclusive minimum and maximum. */
export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export const CHANNEL_RAIL_HEADER_HEIGHT = 28;

export const DEFAULT_SPECTROGRAM_HEIGHT = 138;

export const MIN_SPECTROGRAM_HEIGHT = 96;

export const MAX_SPECTROGRAM_HEIGHT = 4096;

// A full-width drag shifts less than one window so trackpad/mouse movement can
// be precise without breaking the shared waveform/spectrogram time lock.
export const SPECTROGRAM_DRAG_PAN_SCALE = 0.3;

export const MAX_INTERACTIVE_TIMELINE_ANNOTATIONS = 400;

export const TIMELINE_DENSITY_BINS_PER_TRACK = 256;
