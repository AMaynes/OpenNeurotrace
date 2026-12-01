/*
Purpose: Displays the input-file inventory, recording structure, and waveform selection details.
File Dependencies: src/infrastructure/recordings/bids-companions.ts, src/features/waveform/cursor-readout.ts,
  src/infrastructure/recordings/eeg-core.ts, src/features/recordings/recording-info.ts,
  src/features/annotations/workspace-annotations.ts, src/features/waveform/workspace-display.ts,
  src/features/waveform/workspace-readout.ts.
*/


import { useMemo, useState } from "react";
import { formatSessionStart, formatByteCount, sourceReadProfile } from "../recordings/recording-info";
import { formatClock, formatDisplayChannelLabel, type RecordingMeta } from "../../infrastructure/recordings/eeg-core";
import { type CursorReadout } from "../waveform/cursor-readout";
import { type BidsCompanionBundle, type UploadedFileRecord } from "../../infrastructure/recordings/bids-companions";
import { type Annotation, annotationGeometry, annotationLabel } from "../annotations/workspace-annotations";
import type { DisplayWindow, InspectionBox } from "../waveform/workspace-display";
import { formatCursorAmplitude, formatCursorSample, sourceRateForDisplayRow } from "../waveform/workspace-readout";

type FileStructureNode = { title: string; detail: string };

/** Describes the container structure of the current recording format. */
function fileStructureNodes(meta: RecordingMeta): FileStructureNode[] {
  if (meta.format === "edf" || meta.format === "edf+") {
    return [
      { title: "Fixed header", detail: "Patient, recording, timing, version, and signal count fields" },
      { title: "Per-signal headers", detail: `${meta.channelCount} display channel definitions with labels, units, ranges, and samples per record` },
      { title: "Data records", detail: `${String(meta.details?.dataRecords ?? "Unknown")} record blocks · ${String(meta.details?.dataRecordDurationSec ?? "Unknown")} s each` },
      { title: "Signal samples", detail: "Channel sample blocks are calibrated and streamed from the local file on demand" },
      ...(meta.format === "edf+" ? [{ title: "EDF+ annotations", detail: `${String(meta.details?.annotationChannels ?? 0)} annotation channel(s) parsed separately from waveform signals` }] : []),
    ];
  }
  if (meta.format === "mat-v5") {
    return [
      { title: "MATLAB v5 container", detail: "Named typed elements, matrices, strings, and optional compressed blocks" },
      { title: "Selected signal matrix", detail: String(meta.details?.matrixName ?? "Largest numeric matrix") },
      { title: "Matrix dimensions", detail: String(meta.details?.matrixDimensions ?? "Not reported") },
      { title: "Viewer mapping", detail: `Matrix axis ${String(meta.details?.sampleAxis ?? "?")} is time · ${meta.channelCount} channel rows` },
      { title: "Decoded samples", detail: "The selected matrix is decoded locally into channel-major numeric arrays" },
    ];
  }
  if (meta.format === "mat-v7.3") {
    return [
      { title: "MATLAB v7.3 container", detail: "HDF5 groups, typed datasets, attributes, and MATLAB references" },
      { title: "Selected signal dataset", detail: String(meta.details?.matrixName ?? "Largest numeric dataset") },
      { title: "Dataset dimensions", detail: String(meta.details?.matrixDimensions ?? "Not reported") },
      { title: "Viewer mapping", detail: `Dataset axis ${String(meta.details?.sampleAxis ?? "?")} is time · ${meta.channelCount} channel rows` },
      { title: "File-backed samples", detail: "A dedicated worker reads bounded HDF5 time/channel slices without copying the complete matrix into memory" },
    ];
  }
  if (meta.format === "raw-int16-le") {
    return [
      { title: "Headerless DAT stream", detail: "No embedded labels, timing, or calibration metadata" },
      { title: "Sample frame", detail: `${meta.channelCount} interleaved channel values per time point` },
      { title: "Value encoding", detail: "Signed 16-bit integers · little-endian byte order" },
      { title: "Frame sequence", detail: `${String(meta.details?.totalSampleFrames ?? "Unknown")} sample frames mapped using confirmed companion metadata` },
      { title: "Physical values", detail: meta.channelUnits.some((unit) => unit === "µV") ? "Raw counts are scaled into microvolts" : "Raw digital counts are retained without an assumed physical scale" },
    ];
  }
  return [
    { title: "Generated source", detail: "Deterministic in-browser signal source" },
    { title: "Channel arrays", detail: `${meta.channelCount} generated channel streams` },
    { title: "Samples", detail: "Samples are generated locally for the requested time window" },
  ];
}

/** Formats the file detail label. */
function formatFileDetailLabel(key: string) {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/^./, (character) => character.toUpperCase());
}

/** Names a file’s source, companion, or error role in the inventory. */
function uploadedFileRoleLabel(file: UploadedFileRecord) {
  if (file.status === "primary") return "SOURCE";
  if (file.status === "error") return "ERROR";
  if (file.role === "recording-companion") return "SIGNAL PART";
  return file.role.toUpperCase();
}

/** Displays selected source and companion files with their interpretation status. */
export function UploadedFilesPanel({ bundle, compact = false }: { bundle: BidsCompanionBundle; compact?: boolean }) {
  const inventoryDetails = useMemo(() => compact
    ? bundle.files.map(file => `${file.path} · ${formatByteCount(file.size)} · ${file.status} · ${file.detail}`).join("\n")
    : "", [bundle.files, compact]);
  const applied = bundle.files.filter((file) => file.status === "applied").length;
  const errors = bundle.files.filter((file) => file.status === "error").length;
  const visibleFiles = bundle.files.slice(0, compact ? 120 : 500);
  if (!bundle.files.length) return null;
  if (compact) return <section className="uploaded-files-compact" aria-label="Uploaded files"
    title={inventoryDetails}>
    <div><strong>Loaded files: {bundle.files.length}</strong><span>{applied} applied · {errors} errors</span></div>
    <small>{bundle.metadataSources.length} metadata sources · {bundle.tables.length} tables · {bundle.events.length} events</small>
  </section>;
  return <section className={`${compact ? "general-info-section " : "file-analysis-card "}uploaded-files-card`}>
    <header>
      {compact
        ? <><h3>Uploaded files</h3><span>{bundle.files.length} TOTAL</span></>
        : <><div><span>LOCAL FILE INVENTORY</span><h2>Uploaded files</h2></div><small>{applied} applied · {errors} errors · {bundle.files.length} total</small></>}
    </header>
    <div className="uploaded-file-summary"><span>{bundle.metadataSources.length} metadata source{bundle.metadataSources.length === 1 ? "" : "s"}</span><span>{bundle.tables.length} table{bundle.tables.length === 1 ? "" : "s"}</span><span>{bundle.events.length} event{bundle.events.length === 1 ? "" : "s"}</span></div>
    <div className="uploaded-file-list">
      {visibleFiles.map((file) => <article className={file.status} key={file.key}>
        <i>{uploadedFileRoleLabel(file)}</i>
        <span><strong title={file.path}>{file.path}</strong><small>{formatByteCount(file.size)} · {file.detail}</small></span>
        <b aria-label={file.status}>{file.status === "primary" ? "●" : file.status === "applied" ? "✓" : file.status === "error" ? "!" : "·"}</b>
      </article>)}
    </div>
    {visibleFiles.length < bundle.files.length && <p className="uploaded-file-limit">Showing the first {visibleFiles.length.toLocaleString()} files; all {bundle.files.length.toLocaleString()} remain catalogued in this session.</p>}
  </section>;
}

/** Displays source metadata and format-specific structure without reading new waveform samples. */
export function FileStructurePanel({
  meta,
  companionBundle,
  selectedChannels,
  recordingType,
  verifyingSource,
  sourceHash,
}: {
  meta: RecordingMeta;
  companionBundle: BidsCompanionBundle;
  selectedChannels: Set<number>;
  recordingType: string;
  verifyingSource: boolean;
  sourceHash: string;
}) {
  const [channelQuery, setChannelQuery] = useState("");
  const normalizedQuery = channelQuery.trim().toLowerCase();
  const recommendedChannels = new Set(meta.recommendedDisplayChannels ?? []);
  const channelRows = meta.channelLabels.map((label, index) => ({
    index,
    label,
    unit: meta.channelUnits[index] || "a.u.",
    sampleRate: meta.sampleRates[index] || meta.sampleRate,
  })).filter((channel) => !normalizedQuery
    || channel.label.toLowerCase().includes(normalizedQuery)
    || channel.unit.toLowerCase().includes(normalizedQuery)
    || String(channel.sampleRate).includes(normalizedQuery));
  const sampleRates = [...new Set(meta.sampleRates.filter((rate) => Number.isFinite(rate) && rate > 0))];
  const units = [...new Set(meta.channelUnits.filter(Boolean))];
  const approximateValues = meta.sampleRates.reduce((sum, rate) => sum + Math.floor(meta.durationSec * rate), 0);
  const profile = sourceReadProfile(meta.format, true);
  const structure = fileStructureNodes(meta);
  const details = Object.entries(meta.details ?? {});
  const notices = [
    ...meta.warnings.map((text) => ({ kind: "warning", text })),
    ...(meta.assumptions ?? []).map((text) => ({ kind: "assumption", text })),
  ];
  const integrity = verifyingSource ? "Opening recording" : sourceHash ? "Ready" : "Metadata parsed";

  return <section className="file-structure-panel" aria-label="File structure analysis">
    <header className="file-structure-heading">
      <div><span>FILE STRUCTURE ANALYSIS</span><h1 title={meta.name}>{meta.name}</h1><p>Parsed information and the detected organization of this recording. Use the small structure button in the tab to return to the waveform.</p></div>
      <span className={`file-integrity-status ${sourceHash ? "verified" : ""}`}><i />{integrity}</span>
    </header>

    <div className="file-summary-grid">
      <article><span>Format</span><strong>{meta.format.replace("raw-int16-le", "DAT").toUpperCase()}</strong><small>{recordingType}</small></article>
      <article><span>File size</span><strong>{formatByteCount(meta.byteLength)}</strong><small>{profile.origin}</small></article>
      <article><span>Duration</span><strong>{formatClock(meta.durationSec)}</strong><small>{meta.durationSec.toLocaleString()} seconds</small></article>
      <article><span>Channels</span><strong>{meta.channelCount.toLocaleString()}</strong><small>{selectedChannels.size} currently shown</small></article>
      <article><span>Sample rates</span><strong>{sampleRates.length === 1 ? `${sampleRates[0].toLocaleString()} Hz` : `${sampleRates.length} rates`}</strong><small>{sampleRates.length > 1 ? sampleRates.map((rate) => `${rate.toLocaleString()} Hz`).join(" · ") : "Uniform timing"}</small></article>
      <article><span>Signal values</span><strong>{approximateValues.toLocaleString()}</strong><small>Approximate decoded values</small></article>
    </div>

    <div className="file-analysis-grid">
      <section className="file-analysis-card structure-map-card">
        <header><div><span>DETECTED LAYOUT</span><h2>How the file is organized</h2></div><small>{profile.access}</small></header>
        <div className="file-structure-map">{structure.map((node, index) => <article key={node.title}><span>{String(index + 1).padStart(2, "0")}</span><i /><div><strong>{node.title}</strong><p>{node.detail}</p></div></article>)}</div>
        <p className="file-read-note">{profile.detail} Recording data stays on this device.</p>
      </section>

      <section className="file-analysis-card metadata-card">
        <header><div><span>EMBEDDED METADATA</span><h2>File information</h2></div><small>{details.length + 4} parsed fields</small></header>
        <dl>
          <div><dt>Patient identifier</dt><dd>{meta.patientId || "Not provided"}</dd></div>
          <div><dt>Recording identifier</dt><dd>{meta.recordingId || "Not provided"}</dd></div>
          <div><dt>Start time</dt><dd>{formatSessionStart(meta.startedAt)}</dd></div>
          <div><dt>Units present</dt><dd>{units.length ? units.join(" · ") : "Not provided"}</dd></div>
          {details.map(([key, value]) => <div key={key}><dt>{formatFileDetailLabel(key)}</dt><dd>{typeof value === "boolean" ? value ? "Yes" : "No" : String(value)}</dd></div>)}
        </dl>
      </section>
    </div>

    <section className="file-analysis-card channel-analysis-card">
      <header><div><span>CHANNEL DIRECTORY</span><h2>Channel information</h2></div><label><span>Filter</span><input value={channelQuery} onChange={(event) => setChannelQuery(event.target.value)} placeholder="Label, rate, or unit…" aria-label="Filter file channels" /></label></header>
      <div className="channel-table-summary"><span>{channelRows.length} of {meta.channelCount} channels</span><span>{recommendedChannels.size} initially recommended</span></div>
      <div className="file-channel-table" role="region" aria-label="Parsed channel information" tabIndex={0}>
        <table>
          <thead><tr><th>#</th><th>Source label</th><th>Sample rate</th><th>Approx. samples</th><th>Unit</th><th>Viewer status</th></tr></thead>
          <tbody>{channelRows.map((channel) => <tr key={`${channel.index}-${channel.label}`}>
            <td>{channel.index + 1}</td><td><strong>{channel.label}</strong></td><td>{channel.sampleRate.toLocaleString()} Hz</td><td>{Math.floor(meta.durationSec * channel.sampleRate).toLocaleString()}</td><td>{channel.unit}</td><td><span className={selectedChannels.has(channel.index) ? "shown" : recommendedChannels.has(channel.index) ? "recommended" : "available"}>{selectedChannels.has(channel.index) ? "Shown" : recommendedChannels.has(channel.index) ? "Recommended" : "Available"}</span></td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>

    <section className="file-analysis-card source-notices-card">
      <header><div><span>PARSER NOTES</span><h2>Warnings and assumptions</h2></div><small>{notices.length} item{notices.length === 1 ? "" : "s"}</small></header>
      {notices.length ? <div>{notices.map((notice, index) => <article className={notice.kind} key={`${notice.kind}-${index}`}><i>{notice.kind === "warning" ? "!" : "i"}</i><p>{notice.text}</p></article>)}</div> : <div className="file-analysis-clean"><span>✓</span><p>No parser warnings or structural assumptions were reported.</p></div>}
    </section>

    <UploadedFilesPanel bundle={companionBundle} />
  </section>;
}

/** Displays the selected waveform point or range and its associated labels. */
export function GeneralInfoPanel({
  meta,
  display,
  annotations,
  focusedChannel,
  cursorTime,
  cursorReadout,
  inspectionRange,
  selection,
  channelSelectionActive,
  timebase,
  hasRecording,
}: {
  meta: RecordingMeta;
  display: DisplayWindow;
  annotations: Annotation[];
  focusedChannel: number;
  cursorTime: number;
  cursorReadout: CursorReadout;
  inspectionRange: InspectionBox | null;
  selection: { start: number; end: number } | null;
  channelSelectionActive: boolean;
  timebase: number;
  hasRecording: boolean;
}) {
  const waveformRange = inspectionRange ?? selection;
  const hasWaveformSelection = Boolean(waveformRange || channelSelectionActive);
  const rangeStart = waveformRange ? Math.min(waveformRange.start, waveformRange.end) : cursorTime;
  const rangeEnd = waveformRange ? Math.max(waveformRange.start, waveformRange.end) : cursorTime;
  const duration = rangeEnd - rangeStart;
  const isArea = inspectionRange?.dragged ?? Boolean(selection && selection.end > selection.start);
  const displayLabel = formatDisplayChannelLabel(display.labels[focusedChannel] ?? "—");
  const selectedChannelLabels = inspectionRange?.channelLabels.length
    ? inspectionRange.channelLabels.map(formatDisplayChannelLabel)
    : [displayLabel];
  const sampleRate = sourceRateForDisplayRow(display, meta, focusedChannel);
  const pointTolerance = Math.max(sampleRate > 0 ? 1 / sampleRate : 0, timebase * 0.005);
  const relatedAnnotations = hasWaveformSelection ? annotations.filter((annotation) => {
    const geometry = annotationGeometry(annotation);
    if (geometry === "session") return true;
    if (geometry === "point") {
      return annotation.start >= rangeStart - pointTolerance && annotation.start <= rangeEnd + pointTolerance;
    }
    return annotation.start <= rangeEnd && annotation.end >= rangeStart;
  }).sort((left, right) => Math.abs(left.start - rangeStart) - Math.abs(right.start - rangeStart)).slice(0, 6) : [];

  return <section className="general-info-panel" aria-label="General waveform information">
    <header className="general-info-heading"><h3>Clicked point / selection</h3></header>

    {!hasRecording ? <div className="general-info-empty"><p>No recording loaded.</p></div> : !hasWaveformSelection ? <div className="general-info-empty ready"><p>Click the recording to inspect a point or selection.</p></div> : <>
      <section className="general-info-section">
        <header><h3>Selection</h3><span>{inspectionRange?.dragged ? "ZOOMED RANGE" : isArea ? "SELECTED RANGE" : "POINT"}</span></header>
        <dl>
          <div><dt>Start</dt><dd>{formatClock(rangeStart, true)}</dd></div>
          <div><dt>End</dt><dd>{isArea ? formatClock(rangeEnd, true) : "Same point"}</dd></div>
          <div><dt>Duration</dt><dd>{isArea ? `${duration.toFixed(duration < 1 ? 3 : 2)} s` : "Instant"}</dd></div>
          <div><dt>Channel span</dt><dd title={selectedChannelLabels.join(", ")}>{selectedChannelLabels.length === 1 ? selectedChannelLabels[0] : `${selectedChannelLabels[0]}–${selectedChannelLabels[selectedChannelLabels.length - 1]} (${selectedChannelLabels.length})`}</dd></div>
          <div><dt>{cursorReadout.kind === "range" ? "Overview amplitude range" : "Pointer amplitude"}</dt><dd title={formatCursorAmplitude(cursorReadout)}>{formatCursorAmplitude(cursorReadout)}</dd></div>
          <div><dt>{cursorReadout.kind === "range" ? "Bucket interval" : "Sample"}</dt><dd title={formatCursorSample(cursorReadout)}>{formatCursorSample(cursorReadout)}</dd></div>
        </dl>
      </section>

      <section className="general-info-section nearby-labels">
        <header><h3>{isArea ? "Labels in selection" : "Labels at clicked point"}</h3><span>{relatedAnnotations.length}</span></header>
        {relatedAnnotations.length ? <div>{relatedAnnotations.map((annotation) => {
          const label = annotationLabel(annotation);
          const point = annotationGeometry(annotation) === "point";
          return <article key={annotation.id} title={`${label?.name ?? annotation.labelId} · ${point ? formatClock(annotation.start, true) : `${formatClock(annotation.start, true)}–${formatClock(annotation.end, true)}`}`} style={{ "--label-color": label?.color ?? "#6f8990" } as React.CSSProperties}><i /><span><strong>{label?.name ?? annotation.labelId}</strong><small>{point ? formatClock(annotation.start, true) : `${formatClock(annotation.start, true)}–${formatClock(annotation.end, true)}`}</small></span></article>;
        })}</div> : <p>No labels overlap this {isArea ? "area" : "point"}.</p>}
      </section>
    </>}
  </section>;
}
