/*
Purpose: Raw-group selection and MATLAB sample timing, covering the full visible window.
File Dependencies: src/infrastructure/recordings/eeg-core.ts, src/features/waveform/workspace-display.ts.
*/


import { anatomicalChannelGroup, type MontageMode, type RecordingMeta } from "../../infrastructure/recordings/eeg-core.ts";
import type { DisplayWindow } from "../waveform/workspace-display.ts";

type SpectrogramTrace = { label: string; primary: number; sources: number[] };
type SpectrogramSamples = Float32Array | Float64Array;

// anatomicalChannelGroup also accepts labels produced by display montages
// (LA1-2). MATLAB's ChannelMat source grouping accepts only raw contact names.
function sourceContactGroup(label: string) {
  return /^[A-Za-z]+\d+$/.test(label.trim()) ? anatomicalChannelGroup(label) : null;
}

/** Selects raw source channels and time bounds for wavelet analysis. */
export function matlabSpectrogramInputPlan(
  meta: Pick<RecordingMeta, "channelLabels" | "sampleRates" | "durationSec">,
  primarySourceIndex: number,
  viewStart: number,
  viewDuration: number,
  clickTime: number,
  selectedSources: readonly number[] = [],
) {
  const explicit = [...new Set(selectedSources)].filter((index) =>
    Number.isInteger(index) && index >= 0 && index < meta.channelLabels.length);
  const primary = explicit[0] ?? primarySourceIndex;
  const sampleRate = meta.sampleRates[primary];
  if (!Number.isInteger(primary) || primary < 0 || primary >= meta.channelLabels.length
    || !Number.isFinite(sampleRate) || !(sampleRate > 0)
    || !Number.isFinite(meta.durationSec) || !(meta.durationSec > 0)
    || !Number.isFinite(viewStart) || viewStart < 0 || !Number.isFinite(viewDuration) || !(viewDuration > 0)
    || !Number.isFinite(clickTime)) return null;
  const group = sourceContactGroup(meta.channelLabels[primary]);
  const sourceIndices = explicit.length ? explicit : group
    ? meta.channelLabels.flatMap((label, index) => sourceContactGroup(label) === group ? [index] : [])
    : [primarySourceIndex];
  if (sourceIndices.some((index) => meta.sampleRates[index] !== sampleRate)) {
    throw new Error(explicit.length ? "Selected spectrogram channels must have the same sample rate."
      : "MATLAB group spectrogram requires equal source sample rates.");
  }
  const firstSourceSample = Math.floor(viewStart * sampleRate);
  // Metadata duration is commonly sampleCount / fs; recover that integer if
  // its round trip lands just below EOF. Do not apply this correction to the
  // requested seek/duration, whose literal floors match MATLAB LoadBinary.
  const sourceLength = meta.durationSec * sampleRate;
  const nearestSourceLength = Math.round(sourceLength);
  const sourceLengthTolerance = Math.min(1e-6, 4 * Number.EPSILON * Math.max(1, sourceLength));
  const sourceEnd = Math.abs(sourceLength - nearestSourceLength) <= sourceLengthTolerance
    ? nearestSourceLength : Math.floor(sourceLength);
  const count = Math.min(Math.floor(viewDuration * sampleRate), sourceEnd - firstSourceSample);
  if (!Number.isSafeInteger(firstSourceSample) || !Number.isSafeInteger(count) || count < 1) return null;
  const origin = viewStart + 1 / sampleRate;
  // MATLAB min(abs(ts - click)) chooses the first sample on an exact tie.
  const left = Math.max(0, Math.min(count - 1, Math.floor((clickTime - origin) * sampleRate)));
  const right = Math.min(count - 1, left + 1);
  const clickIndex = Math.abs(viewStart + (left + 1) / sampleRate - clickTime)
    <= Math.abs(viewStart + (right + 1) / sampleRate - clickTime) ? left : right;
  return {
    sourceIndices, sampleRate, sampleCount: count,
    firstSourceSample,
    readStart: firstSourceSample / sampleRate,
    readDuration: count / sampleRate,
    dataStart: origin,
    baselineTime: viewStart + (clickIndex + 1) / sampleRate,
    label: explicit.length > 1 ? `Average of ${explicit.map((index) => meta.channelLabels[index]).join(" + ")}`
      : explicit.length ? meta.channelLabels[explicit[0]]
      : group ? `${group} raw group (${sourceIndices.length})` : meta.channelLabels[primarySourceIndex],
  };
}

export type MatlabSpectrogramInputPlan = NonNullable<ReturnType<typeof matlabSpectrogramInputPlan>> & {
  montage?: { mode: MontageMode; traces: SpectrogramTrace[] };
};

/** Uses the focused display row, or every row highlighted by an explicit selection. */
export function spectrogramDisplayTraces(
  display: Pick<DisplayWindow, "labels" | "primarySourceIndices" | "sourceIndices">,
  focused: number,
  selected: readonly number[],
): SpectrogramTrace[] {
  const positions = selected.length ? display.primarySourceIndices.flatMap((primary, index) =>
    selected.includes(primary) ? [index] : []) : [focused];
  return positions.flatMap((index) => {
    const sources = display.sourceIndices[index];
    const primary = display.primarySourceIndices[index];
    return sources?.includes(primary) ? [{ label: display.labels[index], primary, sources }] : [];
  });
}

/** Reuses MATLAB time bounds and the native sampling rate of the displayed derivations. */
export function montagedSpectrogramInputPlan(
  meta: Pick<RecordingMeta, "channelLabels" | "sampleRates" | "durationSec">,
  mode: MontageMode,
  traces: SpectrogramTrace[],
  viewStart: number,
  viewDuration: number,
  clickTime: number,
): MatlabSpectrogramInputPlan | null {
  if (!traces.length) return null;
  const primary = traces[0].primary;
  const plan = matlabSpectrogramInputPlan(meta, primary, viewStart, viewDuration, clickTime, [primary]);
  if (!plan) return null;
  const sourceIndices = [...new Set(traces.flatMap(({ sources }) => sources))];
  if (sourceIndices.some((index) => !Number.isFinite(meta.sampleRates[index])
    || Math.abs(meta.sampleRates[index] - plan.sampleRate) > 1e-9)) {
    throw new Error("Selected spectrogram traces must share a sample rate.");
  }
  return { ...plan, sourceIndices, montage: { mode, traces },
    label: traces.length === 1 ? traces[0].label : `Average power · ${traces.length} traces` };
}

/** Applies the displayed derivations to synchronized native samples in the wavelet worker. */
export function spectrogramMontageSamples(plan: MatlabSpectrogramInputPlan, samples: SpectrogramSamples[]): SpectrogramSamples[] {
  const montage = plan.montage;
  if (!montage) return samples;
  const bySource = new Map(plan.sourceIndices.map((index, position) => [index, samples[position]]));
  const count = samples[0].length;
  let average: Float64Array | undefined;
  if (montage.mode === "average" || montage.mode === "average-reference") {
    // buildMontage publishes the same compatible reference pool for each CAR trace.
    average = new Float64Array(count);
    const finiteCounts = new Uint32Array(count);
    for (const index of montage.traces[0].sources) {
      const values = bySource.get(index)!;
      for (let sample = 0; sample < count; sample++) {
        if (!Number.isFinite(values[sample])) continue;
        average[sample] += values[sample];
        finiteCounts[sample]++;
      }
    }
    for (let sample = 0; sample < count; sample++) average[sample] = finiteCounts[sample]
      ? average[sample] / finiteCounts[sample] : NaN;
  }
  return montage.traces.map(({ primary, sources }) => {
    const values = bySource.get(primary)!;
    const reference = average ?? (montage.mode === "bipolar" && sources.length === 2
      ? bySource.get(sources[0] === primary ? sources[1] : sources[0]) : undefined);
    if (!reference) return values;
    return Float64Array.from(values, (value, index) =>
      Number.isFinite(value) && Number.isFinite(reference[index]) ? value - reference[index] : NaN);
  });
}
