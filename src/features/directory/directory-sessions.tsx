/*
Purpose: Defines directory sessions for the NeuroTrace workspace.
File Dependencies: src/features/directory/directory-event-client.ts,
  src/features/directory/directory-import-filters.tsx, src/features/directory/directory-import.ts,
  src/features/directory/directory-sessions.css, src/features/recordings/mat-import.ts.
*/


"use client";

import { useEffect, useMemo, useState } from "react";
import { DIRECTORY_BATCH_SIZE, directoryBatchPlan, directoryRecordingIndex, type DirectoryImportPlan, type DirectoryRecording } from "./directory-import";
import { scanDirectoryEvents } from "./directory-event-client";
import { checkStandaloneMatPlan, standaloneMatIssue } from "../recordings/mat-import";
import "./directory-sessions.css";
import { DirectoryImportFilters } from "./directory-import-filters";

export type DirectorySessionStatus = {
  state: "opening" | "confirmation" | "loaded" | "error";
  message?: string;
};

type DirectorySessionsProps = {
  plan: DirectoryImportPlan;
  busy: boolean;
  statuses: Record<string, DirectorySessionStatus>;
  activeRecordingId?: string;
  onOpen(recording: DirectoryRecording): void;
  onFilter?(plan: DirectoryImportPlan): void;
  reviewMode?: boolean;
  reviewProgress?(recording: DirectoryRecording): string | undefined;
  canOpen?(recording: DirectoryRecording): boolean;
  onClose(): void;
  onClear(): void;
};

const FORMAT_NAMES = { edf: "EDF / EDF+", mat: "Standalone MAT", "mat-dat": "MAT + DAT", neurotrace: "NeuroTrace project" };
const STATUS_LABELS = {
  opening: "Opening…",
  confirmation: "Layout confirmation needed",
  loaded: "Open in a session tab",
  error: "Could not open this session",
};

/** Lists skipped files in batches so large folders keep the dialog responsive. */
export function DirectoryImportFailures({ plan, initiallyOpen = false }: {
  plan: DirectoryImportPlan;
  initiallyOpen?: boolean;
}) {
  const [visibleCount, setVisibleCount] = useState(DIRECTORY_BATCH_SIZE);
  const failures = plan.missingCompanions ?? plan.matFailures;
  if (!failures?.length) return null;
  const missingCompanions = Boolean(plan.missingCompanions);
  return <details className="directory-pair-failures" open={initiallyOpen}>
    <summary>{failures.length.toLocaleString()} {failures.length === 1 ? "file" : "files"} skipped · {missingCompanions ? "missing MAT/DAT companion" : "standalone MAT"}</summary>
    <div className="directory-pair-failures-body">
      <ul aria-label={missingCompanions ? "Files missing a MAT or DAT companion" : "Skipped standalone MAT files"}>
        {failures.slice(0, visibleCount).map((failure) => <li key={failure.filePath}>
          <strong>{failure.filePath}</strong>
          <span>{"expectedPath" in failure ? `Missing ${failure.expectedPath}` : failure.reason}</span>
        </li>)}
      </ul>
      {visibleCount < failures.length && <button type="button" className="button secondary"
        onClick={() => setVisibleCount((current) => current + DIRECTORY_BATCH_SIZE)}>
        Show {Math.min(DIRECTORY_BATCH_SIZE, failures.length - visibleCount)} more skipped files
      </button>}
    </div>
  </details>;
}

/** On-demand session catalog with a cancellable, metadata-only event-label index. */
export function DirectorySessions({ plan, busy, statuses, activeRecordingId, onOpen, onClose, onClear, reviewMode, reviewProgress, canOpen, onFilter }: DirectorySessionsProps) {
  const fullPlan = useMemo(() => plan.unfilteredRecordings ? { ...plan, recordings: [...plan.unfilteredRecordings] } : plan, [plan]);
  const [requestedPage, setRequestedPage] = useState(() => activeRecordingId
    ? Math.max(0, Math.floor(directoryRecordingIndex(plan.recordings, activeRecordingId) / DIRECTORY_BATCH_SIZE))
    : 0);
  const [checkedBatch, setCheckedBatch] = useState<{ plan: DirectoryImportPlan; page: number }>();
  const pageCount = Math.max(1, Math.ceil(plan.recordings.length / DIRECTORY_BATCH_SIZE));
  const page = Math.min(requestedPage, pageCount - 1);
  const first = page * DIRECTORY_BATCH_SIZE;
  const visible = directoryBatchPlan(plan, page).recordings;
  const checking = plan.format === "mat" && visible.some(({ primary }) => standaloneMatIssue(primary) === undefined)
    && (checkedBatch?.plan !== plan || checkedBatch.page !== page);
  const [loadedCount, errorCount] = useMemo(() => {
    let loaded = 0;
    let errors = 0;
    for (const [id, status] of Object.entries(statuses)) {
      if (directoryRecordingIndex(plan.recordings, id) < 0) continue;
      if (status.state === "loaded") loaded += 1;
      if (status.state === "error") errors += 1;
    }
    return [loaded, errors];
  }, [plan.recordings, statuses]);

  useEffect(() => {
    const controller = new AbortController();
    const batch = directoryBatchPlan(plan, page);
    /** Check this batch before handing eligible recordings to the label reader. */
    const prepare = async () => {
      const checked = batch.format === "mat" ? await checkStandaloneMatPlan(batch, controller.signal) : batch;
      if (controller.signal.aborted) return;
      if (batch.format === "mat") setCheckedBatch({ plan, page });
      await scanDirectoryEvents(checked, controller.signal, () => {});
    };
    void prepare().catch(() => {});
    return () => controller.abort();
  }, [plan, page]);

  return <div className="modal-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget && !busy) onClose();
  }}>
    <div id="directory-sessions-dialog" className="modal directory-sessions-modal" data-tutorial="directory-list" role="dialog" aria-modal="true" aria-labelledby="directory-sessions-heading" aria-describedby="directory-sessions-description" tabIndex={-1}>
      <button type="button" className="modal-close" disabled={busy} onClick={onClose} aria-label="Close directory sessions">×</button>
      <header className="directory-sessions-heading">
        <span className="modal-eyebrow">RECORDING DIRECTORY</span>
        <h2 id="directory-sessions-heading">Directory sessions</h2>
        <p id="directory-sessions-description">Browse the folder in batches. Recordings stay on this device and open one at a time.</p>
      </header>
      <div className="directory-sessions-summary" role="status" aria-live="polite">
        <strong>{FORMAT_NAMES[plan.format]}</strong>
        <span>{plan.recordings.length.toLocaleString()} session{plan.recordings.length === 1 ? "" : "s"}</span>
        <span>{loadedCount.toLocaleString()} open</span>
        {errorCount > 0 && <span>{errorCount.toLocaleString()} need attention</span>}
        {checking && <span>Checking MAT files in this batch…</span>}
      </div>
      <DirectoryImportFailures plan={plan} />
      {onFilter && <section className="directory-folder-filters" aria-label="Folder filters">
        {plan.eventKeywordFilter && <p>Folder filter · {plan.eventKeywordFilter}</p>}
        <DirectoryImportFilters plan={fullPlan} busy={busy} mode="update" onLoad={onFilter} />
      </section>}
      <ol className="directory-sessions-list" aria-label="Recordings in directory" start={first + 1}>
        {visible.map((recording, index) => {
          const status = statuses[recording.id];
          const matIssue = plan.format === "mat" ? standaloneMatIssue(recording.primary) : undefined;
          const checkingFile = checking && matIssue === undefined;
          const progress = reviewProgress?.(recording);
          const locked = canOpen?.(recording) === false;
          const action = checkingFile ? "Checking…" : matIssue ? "Skipped"
            : status?.state === "loaded" || status?.state === "confirmation" ? "Resume"
            : status?.state === "error" ? "Retry"
              : status?.state === "opening" ? "Opening…" : "Open";
          return <li className="directory-session-row" key={recording.id} data-recording-id={recording.id}>
            <div className="directory-session-info">
              <strong className="directory-session-path">{recording.relativePath}</strong>
              <span className="directory-session-meta">Session {(first + index + 1).toLocaleString()} · {FORMAT_NAMES[plan.format]}{plan.format === "mat-dat" ? " pair" : ""}</span>
              <span className="directory-session-state" data-state={matIssue ? "error" : status?.state ?? "ready"}>{matIssue ?? (checkingFile ? "Checking for embedded signal" : status ? status.message || STATUS_LABELS[status.state] : "Ready to open")}</span>
              {(progress || locked) && <span className="directory-session-state">{progress}{locked ? `${progress ? " · " : ""}Locked by blind review` : ""}</span>}

            </div>
            <button type="button" className="button secondary" disabled={busy || checkingFile || Boolean(matIssue) || status?.state === "opening" || locked} aria-label={`${action} ${recording.relativePath}`} onClick={() => onOpen(recording)}>{action}</button>
          </li>;
        })}
        {!visible.length && <li className="directory-event-empty">No recordings match the folder filter.</li>}
      </ol>
      {pageCount > 1 && <nav className="directory-sessions-pagination" aria-label="Directory batches">
        <button type="button" className="button secondary" disabled={page === 0} aria-label="Previous sessions" onClick={() => setRequestedPage(page - 1)}>Previous</button>
        <span aria-live="polite">{(first + 1).toLocaleString()}–{Math.min(first + DIRECTORY_BATCH_SIZE, plan.recordings.length).toLocaleString()} of {plan.recordings.length.toLocaleString()}</span>
        <form key={page} onSubmit={(event) => {
          event.preventDefault();
          const batch = Number(new FormData(event.currentTarget).get("batch"));
          if (Number.isInteger(batch) && batch >= 1 && batch <= pageCount) setRequestedPage(batch - 1);
        }}>
          <label>Batch <input name="batch" type="number" min={1} max={pageCount} defaultValue={page + 1} required aria-label="Batch number" /></label>
          <span>of {pageCount.toLocaleString()}</span>
          <button type="submit" className="button secondary">Go</button>
        </form>
        <button type="button" className="button secondary" disabled={page === pageCount - 1} aria-label="Next sessions" onClick={() => setRequestedPage(page + 1)}>Next</button>
      </nav>}
      <p className="directory-sessions-note">{plan.format === "neurotrace"
        ? "Projects open from their saved contents. Nearby files are not added to a project. Projects saved without recording data require the matching original recording to be opened separately."
        : "Recordings are checked as they open. MAT + DAT pairs use their companion metadata when available. Directory review state is separate from individual-file imports."}</p>
      <footer className="directory-sessions-footer">
        <span>{reviewMode ? "Review progress is kept in this browser." : "Clearing this list does not delete files or close sessions already open."}</span>
        <button type="button" className="button secondary" disabled={busy} onClick={onClear}>{reviewMode ? "Close folder" : "Clear directory list"}</button>
      </footer>
    </div>
  </div>;
}
