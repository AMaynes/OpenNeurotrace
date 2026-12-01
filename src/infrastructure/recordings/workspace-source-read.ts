/*
Purpose: Reads source samples for MATLAB-compatible display and wavelets with shared cancellation and diagnostics.
File Dependencies: src/infrastructure/recordings/eeg-core.ts,
  src/infrastructure/recordings/file-window-worker-client.ts,
  src/infrastructure/recordings/matlab/matlab-file-reader.ts, src/shared/diagnostics/workspace-performance.ts.
*/


import { EDFSource, RawDatSource, type SignalSource, type WindowData } from "./eeg-core";
import {
  buildEDFFileWindowOffThread,
  buildRawDatFileWindowOffThread,
} from "./file-window-worker-client";
import { type MatlabFileReader } from "./matlab/matlab-file-reader";
import { performanceDiagnostics } from "../../shared/diagnostics/workspace-performance";

/** Identifies errors named AbortError so cancellation is reported separately from read failures. */
export function isAbortFailure(error: unknown) {
  return error instanceof DOMException
    ? error.name === "AbortError"
    : error instanceof Error && error.name === "AbortError";
}

/** Reads exact source samples and records read and decode metrics using workers for EDF and DAT. */
export async function readMatlabSourceWindow(source: SignalSource, startSec: number, durationSec: number,
  channelIndices: readonly number[] | undefined, options: { signal?: AbortSignal } = {}, reader?: MatlabFileReader): Promise<WindowData> {
  const read = performanceDiagnostics.beginSourceRead({ label: "MATLAB source window", phase: "Reading source samples" });
  const decode = performanceDiagnostics.beginDecode({ label: "MATLAB source decoding", phase: "Calibrating samples" });
  let previousBytes = 0;
  const workerOptions = { ...options, fallbackToMainThread: false,
    /** Updates bytes read and counts only newly allocated bytes since the last report. */
    onProgress: (progress: { bytesRead: number; totalBytes: number }) => {
      read.update({ completedBytes: progress.bytesRead, totalBytes: progress.totalBytes,
        transientAllocatedBytes: Math.max(0, progress.bytesRead - previousBytes) });
      previousBytes = progress.bytesRead;
    } };
  try {
    if (reader) {
      let reportedMetrics = false;
      const windowData = await reader.readWindow(startSec, durationSec, channelIndices, { ...workerOptions,
        /** Finishes the read and calibration spans using the worker timings. */
        onComplete: (metrics) => {
          reportedMetrics = true;
          read.finish({ completedBytes: metrics.bytesRead, durationMs: metrics.readMs });
          decode.finish({ completedBytes: metrics.bytesRead, durationMs: metrics.decodeMs });
        } });
      if (!reportedMetrics) {
        read.finish({ completedBytes: 0 });
        decode.finish({ completedBytes: windowData.data.reduce((sum, data) => sum + data.byteLength, 0) });
      }
      return windowData;
    }
    const request = { startSec, durationSec, channelIndices };
    const result = source instanceof EDFSource
      ? await buildEDFFileWindowOffThread({ ...request, format: "edf", blob: source.sourceBlob, header: source.header }, workerOptions)
      : source instanceof RawDatSource
        ? await buildRawDatFileWindowOffThread({ ...request, format: "raw-dat", ...source.envelopeWorkerSource }, workerOptions)
        : null;
    const windowData = result?.window ?? await source.getWindow(startSec, durationSec, channelIndices, options);
    read.finish({ completedBytes: result?.metrics.bytesRead ?? 0, durationMs: result?.metrics.readMs });
    decode.finish({ completedBytes: windowData.data.reduce((sum, values) => sum + values.byteLength, 0), durationMs: result?.metrics.decodeMs });
    return windowData;
  } catch (error) {
    const finish = isAbortFailure(error) ? "cancel" : "fail";
    read[finish](); decode[finish]();
    throw error;
  }
}
