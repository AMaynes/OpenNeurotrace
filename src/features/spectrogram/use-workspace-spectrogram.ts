/*
Purpose: Plans and loads wavelet power for the active display montage from native samples.
File Dependencies: src/infrastructure/recordings/eeg-core.ts,
  src/features/spectrogram/full-window-spectrogram-client.ts,
  src/infrastructure/recordings/matlab/matlab-file-reader.ts,
  src/features/spectrogram/matlab-spectrogram-input.ts, src/features/spectrogram/matlab-spectrogram.ts,
  src/features/waveform/workspace-display.ts, src/shared/diagnostics/workspace-performance.ts,
  src/infrastructure/recordings/workspace-source-read.ts.
*/


import { useEffect, useMemo, type Dispatch, type RefObject, type SetStateAction } from "react";
import { computeFullWindowSpectrogramOffThread } from "./full-window-spectrogram-client";
import { montagedSpectrogramInputPlan, spectrogramDisplayTraces } from "./matlab-spectrogram-input";
import { createMatlabFileReader } from "../../infrastructure/recordings/matlab/matlab-file-reader";
import { performanceDiagnostics } from "../../shared/diagnostics/workspace-performance";
import { isAbortFailure, readMatlabSourceWindow } from "../../infrastructure/recordings/workspace-source-read";
import type { MontageMode, RecordingMeta, SignalSource } from "../../infrastructure/recordings/eeg-core";
import type { MatlabSpectrogramResult } from "./matlab-spectrogram";
import type { DisplayWindow } from "../waveform/workspace-display";

/** Associates each wavelet result or error with the request that produced it. */
export type SpectrogramState = {
  requestKey: string;
  result: MatlabSpectrogramResult | null;
  progress: number;
  error: string;
};

/** Source and display inputs plus the per-workspace cache used across session switches. */
type WorkspaceSpectrogramInputs = {
  display: DisplayWindow;
  displaySettingsKey: string;
  focusedChannel: number;
  hasRecording: boolean;
  meta: RecordingMeta;
  montage: MontageMode;
  sessionKey: string;
  setSpectrogramState: Dispatch<SetStateAction<SpectrogramState | null>>;
  signalViewStart: number;
  sourceRef: RefObject<SignalSource | null>;
  spectrogramAnchor: number | null;
  spectrogramChannels: number[];
  spectrogramOpen: boolean;
  spectrogramResultsRef: RefObject<Map<string, MatlabSpectrogramResult>>;
  timebase: number;
};

/** Returns the current wavelet input plan and starts or cancels its worker request as source and view settings change. */
export function useWorkspaceSpectrogram({
  display,
  displaySettingsKey,
  focusedChannel,
  hasRecording,
  meta,
  montage,
  sessionKey,
  setSpectrogramState,
  signalViewStart,
  sourceRef,
  spectrogramAnchor,
  spectrogramChannels,
  spectrogramOpen,
  spectrogramResultsRef,
  timebase,
}: WorkspaceSpectrogramInputs) {
  const displayReady = display.settingsKey === displaySettingsKey;
  // Waveform refreshes can replace these arrays while leaving the derivations unchanged.
  const tracesKey = spectrogramOpen && displayReady
    ? JSON.stringify(spectrogramDisplayTraces(display, focusedChannel, spectrogramChannels)) : "[]";
  /** Builds the request key from source inputs and a baseline inside the visible time window. */
  const spectrogramInputPlan = useMemo(() => {
    const anchor = spectrogramAnchor !== null && spectrogramAnchor >= signalViewStart && spectrogramAnchor <= signalViewStart + timebase
      ? spectrogramAnchor : signalViewStart + timebase / 2;
    try {
      const plan = montagedSpectrogramInputPlan(meta, montage, JSON.parse(tracesKey), signalViewStart, timebase, anchor);
      return { plan, error: plan || !spectrogramOpen ? "" : displayReady
        ? "Select a displayed trace with samples in this window." : "",
        requestKey: JSON.stringify([sessionKey, plan]) };
    } catch (error) {
      return { plan: null, error: error instanceof Error ? error.message : "Invalid spectrogram inputs",
        requestKey: JSON.stringify([sessionKey, signalViewStart, timebase, montage, tracesKey]) };
    }
  }, [displayReady, meta, montage, sessionKey, signalViewStart, spectrogramAnchor, spectrogramOpen, timebase, tracesKey]);

  // The worker derives the montage from bounded native source slices.
  useEffect(() => {
    const source = sourceRef.current;
    const { plan, requestKey } = spectrogramInputPlan;
    if (!spectrogramOpen
      || !hasRecording
      || !source
      || !plan) {
      setSpectrogramState(null);
      return;
    }

    const cached = spectrogramResultsRef.current.get(requestKey);
    if (cached) {
      setSpectrogramState({ requestKey, result: cached, progress: 1, error: "" });
      return;
    }
    const abortController = new AbortController();
    const reader = createMatlabFileReader(source, { signal: abortController.signal });
    const operation = performanceDiagnostics.beginDecode({
      label: `Full-window Gabor spectrogram · ${plan.label}`,
      totalBytes: plan.sampleCount * plan.sourceIndices.length * 4,
      phase: "Computing full-window Gabor wavelets",
    });
    setSpectrogramState({ requestKey, result: null, progress: 0, error: "" });
    // Serve exact raw samples to the worker using its requested sample offsets.
    void computeFullWindowSpectrogramOffThread(plan, async (offset, count) => {
      abortController.signal.throwIfAborted();
      const first = plan.firstSourceSample + offset;
      // Quarter-sample read margin avoids seek-floor roundoff. Slice using the
      // returned source origin so neither timing nor the retained count moves.
      const start = Math.max(0, first - .25) / plan.sampleRate;
      const windowData = await readMatlabSourceWindow(source, start, (count + 1) / plan.sampleRate,
        plan.sourceIndices, { signal: abortController.signal }, reader);
      abortController.signal.throwIfAborted();
      return plan.sourceIndices.map((_, position) => {
        const begin = first - Math.round(windowData.channelStartSecs[position] * plan.sampleRate);
        if (begin < 0 || windowData.data[position].length < begin + count) throw new Error("Spectrogram source read did not cover the requested samples.");
        return windowData.data[position].slice(begin, begin + count);
      });
    }, { signal: abortController.signal,
    /** Publishes progress only while the request still owns the active source. */
    onProgress: (completed, total) => {
      if (abortController.signal.aborted || sourceRef.current !== source) return;
      operation.update({ completedBytes: completed * plan.sourceIndices.length * 4 });
      setSpectrogramState({ requestKey, result: null, progress: completed / total, error: "" });
    } })
      // Keep a bounded cache so returning to a recent view can skip recomputation.
      .then((result) => {
        if (abortController.signal.aborted || sourceRef.current !== source) return;
        operation.finish({ completedBytes: plan.sampleCount * plan.sourceIndices.length * 4, durationMs: result.metrics.computeMs });
        const cache = spectrogramResultsRef.current;
        cache.set(requestKey, result);
        let bytes = [...cache.values()].reduce((sum, entry) => sum + entry.metrics.outputBytes, 0);
        while (cache.size > 4 || bytes > 64 * 1024 * 1024) {
          const oldest = cache.keys().next().value!;
          bytes -= cache.get(oldest)!.metrics.outputBytes;
          cache.delete(oldest);
        }
        setSpectrogramState({ requestKey, result, progress: 1, error: "" });
      })
      // Canceled requests should close their metrics without publishing an error.
      .catch((error) => {
        const aborted = abortController.signal.aborted || isAbortFailure(error);
        operation[aborted ? "cancel" : "fail"]();
        if (!aborted && sourceRef.current === source) {
          setSpectrogramState({ requestKey, result: null, progress: 0,
            error: error instanceof Error ? error.message : "Could not load spectrogram data." });
        }
      }).finally(() => reader.dispose());
    return () => { abortController.abort(); reader.dispose(); operation.cancel(); };
  }, [hasRecording, setSpectrogramState, sourceRef, spectrogramInputPlan, spectrogramOpen, spectrogramResultsRef]);

  return spectrogramInputPlan;
}
