/*
Purpose: Formats waveform amplitudes and timestamps and resolves the source sample rate and recording labels.
File Dependencies: src/features/waveform/cursor-readout.ts, src/infrastructure/recordings/eeg-core.ts,
  src/features/waveform/workspace-display.ts.
*/


import { formatClock, type RecordingMeta } from "../../infrastructure/recordings/eeg-core";
import { type CursorReadout } from "./cursor-readout";
import type { DisplayWindow } from "./workspace-display";

/** Formats the amplitude. */
export function formatAmplitude(value: number, unit = "µV") {
  if (!Number.isFinite(value)) return `— ${unit}`;
  const abs = Math.abs(value);
  if (unit === "µV" && abs >= 1000) return `${(value / 1000).toFixed(2)} mV`;
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${unit || "a.u."}`;
}

/** Formats the cursor amplitude. */
export function formatCursorAmplitude(readout: CursorReadout) {
  if (readout.kind === "range") return `Range ${formatAmplitude(readout.minimum, readout.unit)} – ${formatAmplitude(readout.maximum, readout.unit)}`;
  return readout.kind === "sample" ? formatAmplitude(readout.value, readout.unit) : "—";
}

/** Formats the cursor sample. */
export function formatCursorSample(readout: CursorReadout) {
  if (readout.kind === "range") return `Overview ${formatClock(readout.startSec, true)}–${formatClock(readout.endSec, true)} · zoom in for samples`;
  if (readout.kind === "unavailable") return "Sample unavailable";
  const hasSourceTime = readout.sourceSampleIndex !== null && readout.sourceTimeSec !== null;
  return `${hasSourceTime ? "source sample" : "display sample"} ${(hasSourceTime ? readout.sourceSampleIndex! : readout.displaySampleIndex).toLocaleString()} · ${formatClock(hasSourceTime ? readout.sourceTimeSec! : readout.sampleTimeSec, true)}`;
}

/** Formats the relative time. */
export function formatRelativeTime(value: number) {
  if (!Number.isFinite(value)) return "—";
  if (Math.abs(value) < .0005) return "0.000 s";
  return `${value > 0 ? "+" : "−"}${Math.abs(value).toFixed(3)} s`;
}

/** Resolves the original source rate for a derived display row. */
export function sourceRateForDisplayRow(display: DisplayWindow, meta: RecordingMeta, row: number) {
  return display.sourceSampleRates[row]
    ?? meta.sampleRates[display.primarySourceIndices[row]]
    ?? display.sampleRates[row]
    ?? primarySampleRate(meta);
}

/** Returns the recording’s first sample rate or the existing fallback. */
export function primarySampleRate(meta: RecordingMeta) {
  return meta.sampleRates[0] ?? 1;
}

/** Returns the source patient label or the local-session fallback. */
export function patientLabel(meta: RecordingMeta) {
  return meta.patientId || "Local session";
}

/** Returns the recording identifier or its internal identity fallback. */
export function recordingLabel(meta: RecordingMeta) {
  return meta.recordingId || meta.id;
}
