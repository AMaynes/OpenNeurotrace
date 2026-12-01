/*
Purpose: Coordinates recording review, annotation, local recovery, session navigation, and export.
File Dependencies: src/features/waveform/background-recording-overview.ts,
  src/infrastructure/recordings/bids-companions.ts, src/features/waveform/bipolar-montage.ts,
  src/features/waveform/channel-layout.ts, src/features/waveform/cursor-readout.ts,
  src/features/directory/directory-event-client.ts, src/features/directory/directory-event-index.ts,
  src/features/directory/directory-import-filters.tsx, src/features/directory/directory-import.ts,
  src/features/directory/directory-review-resume.ts, src/features/directory/directory-sessions.tsx,
  src/features/directory/directory-tab-layout.ts, src/features/waveform/display-gain.ts,
  src/features/waveform/display-overlap.ts, src/features/waveform/display-processing-worker-client.ts,
  src/infrastructure/recordings/edf/edf-envelope-worker-client.ts,
  src/infrastructure/recordings/edf/edf-envelope.ts, src/infrastructure/recordings/eeg-core.ts,
  src/features/waveform/envelope-cache.ts, src/features/directory/event-keywords.ts,
  src/infrastructure/recordings/file-window-worker-client.ts, src/features/recordings/import-selection.ts,
  src/features/annotations/label-library.tsx, src/features/annotations/label-visibility.ts,
  src/infrastructure/storage/legacy-browser-recovery.ts,
  src/infrastructure/recordings/local-recording-identity.ts, src/features/recordings/mat-import.ts,
  src/features/annotations/matlab-annotations-csv.ts, src/features/waveform/matlab-display-tiles.ts,
  src/features/waveform/matlab-display-window.ts, src/infrastructure/recordings/matlab/matlab-file-reader.ts,
  src/features/spectrogram/matlab-spectrogram.ts, src/infrastructure/storage/neurotrace-project.ts,
  src/features/waveform/overview-display-policy.ts, src/features/waveform/playback.ts,
  src/features/annotations/queue-label-dictionary.tsx,
  src/infrastructure/recordings/dat/raw-dat-envelope-worker-client.ts,
  src/features/recordings/raw-dat-mapping.ts, src/features/waveform/recording-display-window.ts,
  src/features/workspace/recording-info-panels.tsx, src/features/recordings/recording-info.ts,
  src/features/annotations/recording-labels-csv.ts, src/features/annotations/recording-labels.ts,
  src/features/waveform/recording-overview.ts, src/shared/time/recording-timestamp.ts,
  src/features/workspace/resource-usage-panel.tsx, src/infrastructure/storage/review-workspace.ts,
  src/features/annotations/session-map.tsx, src/features/waveform/session-overview.ts,
  src/features/workspace/session-tab-title.tsx, src/features/workspace/shortcut-settings.tsx,
  src/features/workspace/shortcuts.ts, src/features/spectrogram/spectrogram-panel.tsx,
  src/features/annotations/timeline-density.ts, src/features/waveform/trace-centering.ts,
  src/features/tutorials/tutorial-center.tsx, src/features/tutorials/tutorial-events.ts,
  src/features/tutorials/tutorial-progress.ts, src/features/tutorials/tutorials.ts,
  src/features/waveform/use-waveform-canvas.ts, src/features/spectrogram/use-workspace-spectrogram.ts,
  src/features/waveform/waveform-geometry.ts, src/features/waveform/waveform-viewport.ts,
  src/features/waveform/window-amount.ts, src/features/annotations/workspace-annotations.ts,
  src/features/waveform/workspace-display.ts, src/features/workspace/workspace-layout.ts,
  src/features/workspace/workspace-navigation.tsx, src/shared/diagnostics/workspace-performance.ts,
  src/features/waveform/workspace-readout.ts, src/infrastructure/recordings/workspace-source-read.ts,
  src/features/waveform/zoom-history.ts.
*/


"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ResourceUsagePanel, type ResourceCacheUsage } from "./resource-usage-panel";
import { formatByteCount, sourceReadProfile } from "../recordings/recording-info";
import {
  DemoSource,
  EDFSource,
  RawDatSource,
  buildEnvelopePyramid,
  buildMontage,
  displayDecimationFactor,
  detectEnvelopeSynchronizedFlatlines,
  detectRawSynchronizedFlatlines,
  formatClock,
  formatDisplayChannelLabel,
  makeId,
  mergeNearbyFlatlineRegions,
  orderAnatomicalChannelIndices,
  inspectMatRecording,
  projectEnvelopeChannels,
  selectEnvelopePyramidLevel,
  sliceEnvelopeWindow,
  type DisplayFilterSettings,
  type EnvelopeWindowData,
  type LegacyMatMetadata,
  type MontageMode,
  type RecordingMeta,
  type SignalErrorCode,
  type SignalSource,
} from "../../infrastructure/recordings/eeg-core";
import { processDisplaySignalsOffThread } from "../waveform/display-processing-worker-client";
import { describeRawDatLayout, parseRawDatChannelNames } from "../recordings/raw-dat-mapping";
import { checkStandaloneMatPlan, MatDatImportError, pendingFilesForSelection, resolveMatDatImport } from "../recordings/mat-import";
import { DirectoryImportError, planDirectoryImport, directoryRecordingFiles, type DirectoryImportFormat, type DirectoryImportPlan, type DirectoryRecording } from "../directory/directory-import";
import { DirectoryImportFailures, DirectorySessions, type DirectorySessionStatus } from "../directory/directory-sessions";
import { DirectoryImportFilters } from "../directory/directory-import-filters";
import { directoryReviewCache, indexReviewRows, isReviewCsv, loadDirectoryReviewCsvs, reviewRowMatches } from "../directory/directory-review-resume";
import { adjacentDirectoryRecording, directoryTabHeaders } from "../directory/directory-tab-layout";
import { SessionTabTitle } from "./session-tab-title";
import { WorkspaceTabs, ToolbarCustomizer } from "./workspace-navigation";
import { WORKSPACE_TABS, INFO_TABS, LABEL_TABS, VIEW_TOOL_SECTIONS, WORKSPACE_TOOLS, isLabelToolbarTool, normalizeWorkspaceLayout, type WorkspaceTab, type InfoTab, type LabelTab, type ToolbarToolId, type WorkspaceToolId } from "./workspace-layout";
import { classifyRecordingSelection, collectDroppedRecordingFiles, completeStagedMatDatSelection, isUnmappedDatSelection } from "../recordings/import-selection";
import { scanDirectoryEvents, findNextDirectoryEvent, nextTimedEvent } from "../directory/directory-event-client";
import type { DirectoryTimedEvent } from "../directory/directory-event-index";
import { edfRecordingLabels, mergeRecordingLabels, recordingLabelAnnotations, validRecordingLabel, type RecordingLabel } from "../annotations/recording-labels";
import { annotationLabelTypeKey, collectLabelTypes, recordingLabelTypeKey } from "../annotations/label-visibility";
import { QueueLabelDictionary } from "../annotations/queue-label-dictionary";
import { createEventLabelMatcher, eventKeywords } from "../directory/event-keywords";
import {
  buildEDFFileWindowOffThread,
  buildRawDatFileWindowOffThread,
} from "../../infrastructure/recordings/file-window-worker-client";
import { buildEDFEnvelopeWindowOffThread } from "../../infrastructure/recordings/edf/edf-envelope-worker-client";
import type { EDFEnvelopeProgress } from "../../infrastructure/recordings/edf/edf-envelope";
import { buildRawDatEnvelopeWindowOffThread } from "../../infrastructure/recordings/dat/raw-dat-envelope-worker-client";
import type { MatlabSpectrogramResult } from "../spectrogram/matlab-spectrogram";
import { buildMatlabDisplayWindow, type MatlabDisplayWindow } from "../waveform/matlab-display-window";
import { createMatlabDisplayTileCache, MATLAB_TILE_CACHE_BYTES } from "../waveform/matlab-display-tiles";
import { createMatlabFileReader } from "../../infrastructure/recordings/matlab/matlab-file-reader";
import { localRecordingIdentity } from "../../infrastructure/recordings/local-recording-identity";
import { buildBackgroundRecordingOverview } from "../waveform/background-recording-overview";
import { listOlderBrowserReviews, type BrowserReviewEntry } from "../../infrastructure/storage/legacy-browser-recovery";
import { parseRecordingTimestamp } from "../../shared/time/recording-timestamp";
import { editWindowAmount, formatWindowAmount, parseWindowAmount, windowAmountPresentation, WINDOW_TIME_UNITS, WINDOW_UNIT_LABELS, WINDOW_UNIT_SECONDS, type WindowTimeUnit } from "../waveform/window-amount";
import { nextPlaybackStep, playbackWindowReady } from "../waveform/playback";
import { normalizeChannelGroupGap, normalizeChannelFitRestore, buildChannelRowLayout, channelNameGroup, channelPlotGeometry, channelRowFromFraction, matlabDisplayGroup, channelGroupOrder, orderGroupedDisplayRows, remapDisplayFocus, type ChannelLayoutView } from "../waveform/channel-layout";
import { mergeAdjacentEnvelopeWindows, planAlignedEnvelopeRequest, planEnvelopeExtension } from "../waveform/envelope-cache";
import {
  RecordingOverviewCache,
  RECORDING_OVERVIEW_CACHE_BYTES,
  recordingOverviewDisplayWindow,
  recordingOverviewPlan,
  type RecordingOverviewEntry,
} from "../waveform/recording-overview";
import { recordingOverviewDisplayPolicy } from "../waveform/overview-display-policy";
import { bipolarMontageKind, bipolarMontageLabel } from "../waveform/bipolar-montage";
import { readCursorReadout, type CursorReadout } from "../waveform/cursor-readout";
import { buildSessionOverview } from "../waveform/session-overview";
import { TutorialCenter } from "../tutorials/tutorial-center";
import { ShortcutSettings } from "./shortcut-settings";
import { DEFAULT_CONTROLS, normalizeControlBindings, matchesShortcut, shortcutAction, shortcutHint, type ControlBindings, type ShortcutAction } from "./shortcuts";
import type { TutorialTopic } from "../tutorials/tutorials";
import { notifyTutorialAction, type TutorialAssistAction } from "../tutorials/tutorial-events";
import { useTutorialMilestones } from "../tutorials/tutorial-progress";
import { previousWaveformBoxView, recordZoomChange, type ZoomView, type ZoomHistoryEntry, type ZoomGestureState, type SpectrogramFrequencyRange } from "../waveform/zoom-history";
import { MAX_DISPLAY_GAIN, MIN_DISPLAY_GAIN, normalizeDisplayGain, stepDisplayGain } from "../waveform/display-gain";
import { centerDisplayWindow } from "../waveform/trace-centering";
import { createRecordingDisplayCache } from "../waveform/recording-display-window";
import { retainDisplayOverlap } from "../waveform/display-overlap";
import { clusterTimelineDensity } from "../annotations/timeline-density";
import { waveformOverviewColumnBudget } from "../waveform/waveform-geometry";
import {
  panVerticalViewport,
  type NormalizedVerticalViewport,
} from "../waveform/waveform-viewport";
import {
  analyzeBidsCompanions,
  detectRecordingType,
  emptyBidsCompanionBundle,
  mergeSelectedFiles,
  relativeFilePath,
  type BidsCompanionBundle,
  type BidsEventRecord,
} from "../../infrastructure/recordings/bids-companions";
import {
  importCustomToolFiles,
  mergeCustomToolAssets,
  type ImportedNeurotraceProject,
  type NeurotraceCustomToolAsset,
} from "../../infrastructure/storage/neurotrace-project";
import { matlabAnnotationRows, MatlabReviewCsvCache, type MatlabAnnotationRow } from "../annotations/matlab-annotations-csv";
import { parseRecordingLabelsCsv, recordingSourcePath, serializeRecordingLabels, type CsvRecording } from "../annotations/recording-labels-csv";
import { LabelLibraryEditor } from "../annotations/label-library";
import {
  canOpenReviewRecording,
  emptyLabelLibrary,
  isReviewWorkspaceFile,
  listReviewWorkspaces,
  newReviewWorkspace,
  normalizeReviewerId,
  parseLabelLibrary,
  persistReviewWorkspace,
  readReviewWorkspace,
  reconnectReviewWorkspace,
  reviewFolderKey,
  reviewWorkspaceFromCsv,
  reviewWorkspaceNames,
  type LabelLibrary,
  type ReviewWorkspace,
} from "../../infrastructure/storage/review-workspace";
import { FileStructurePanel, GeneralInfoPanel, UploadedFilesPanel } from "./recording-info-panels";
import { SessionMap } from "../annotations/session-map";
import { SpectrogramPanel } from "../spectrogram/spectrogram-panel";
import { type Annotation, annotationGeometry, annotationLabel, type AnnotationOrigin, type AnnotationStatus, assignAnnotationLanes, type Geometry, LABEL_BY_ID, type LabelDefinition, LABELS, type Reliability, type SnapMode, type TrackId } from "../annotations/workspace-annotations";
import { CHANNEL_RAIL_HEADER_HEIGHT, clamp, type DisplayWindow, type InspectionBox, MAX_INTERACTIVE_TIMELINE_ANNOTATIONS, TIMELINE_DENSITY_BINS_PER_TRACK, type TraceDisplayMode } from "../waveform/workspace-display";
import { performanceDiagnostics } from "../../shared/diagnostics/workspace-performance";
import { formatCursorAmplitude, formatCursorSample, formatRelativeTime, primarySampleRate, sourceRateForDisplayRow } from "../waveform/workspace-readout";
import { isAbortFailure, readMatlabSourceWindow } from "../../infrastructure/recordings/workspace-source-read";
import { useWorkspaceSpectrogram, type SpectrogramState } from "../spectrogram/use-workspace-spectrogram";
import { useWaveformCanvas } from "../waveform/use-waveform-canvas";
type PlacementIntent = "native" | "instance" | "windowed" | "context-instance" | "context-window";
type AnnotationDragPatch = Pick<Annotation, "start" | "end" | "track" | "geometry">;
type AnnotationSelectionBox = { left: number; top: number; width: number; height: number };
type WavePointerState = {
  pointerId: number;
  startX: number;
  startY: number;
  startTime: number;
  startRow: number;
  moved: boolean;
};

type Candidate = {
  id: string;
  time: number;
  label: string;
  source: Reliability;
  status: "active" | "queued" | "reviewed" | "skipped" | "conflict";
  confidence: number;
  uncertainty?: number;
  /** Optional MATLAB-review compatibility fields. */
  ictalChannels?: string;
  /** MATLAB bad_channels: free text, independent of ictal channels. */
  badChannels?: string;
  legacyConfidence?: "" | "1" | "2" | "3";
  reviewedAt?: string;
  reviewerInitials?: string;
};

type AnnotationHistorySnapshot = {
  kind?: "annotation";
  annotations: Annotation[];
  candidates: Candidate[];
  activeCandidate: number;
};

type WorkspaceHistorySnapshot = AnnotationHistorySnapshot | ZoomHistoryEntry;

type MatlabExportIdentity = {
  patientId: string;
  matPath: string;
  dataDirectory: string;
  datFile: string;
};

type RawDatMapping = {
  sampleRate: number;
  channelCount: number;
  /** Blank preserves the headerless file as raw ADC counts. */
  physicalScale: number | "";
};

type UploadErrorMessage = {
  title: string;
  message: string;
  files: string[];
};

type ImportChoice = "edf" | "mat" | "mat-dat";

type DirectoryOpenRequest = {
  csvReviewRows?: MatlabAnnotationRow[];
  event?: DirectoryTimedEvent;
  incompleteEventChecks?: number;
  catalogId: string;
  recordingId: string;
  sessionId: string;
  format: DirectoryImportFormat;
  files: File[];
  replaceSessionId?: string;
};

type DirectoryCatalog = { id: string; plan: DirectoryImportPlan; review?: Pick<ReviewWorkspace, "reviewerId" | "reviewSessionId" | "instanceId" | "blind"> };
type DirectoryCatalogWorkspace = {
  sessions: Map<string, { sessionId: string; files: File[] }>;
  statuses: Record<string, DirectorySessionStatus>;
  eventRecovery?: Map<string, { key: string; duration: number; channelCount: number }>;
  review?: ReviewWorkspace;
  savedToDiskAt?: string;
};


type SourceImportContext = {
  csvReviewRows?: MatlabAnnotationRow[];
  primaryFile: File;
  uploadedFileInputs: File[];
  companionBundle: BidsCompanionBundle;
  importedAnnotations: Annotation[];
  companionMatFile?: File;
};

type SessionTab = {
  id: string;
  title: string;
  hasRecording: boolean;
  recoveryStatus: "saved" | "error";
  contentView: "recording" | "structure";
  directoryId?: string;
  directoryRecordingId?: string;
};

/** Keep source groups contiguous in the actual keyboard-navigation order. */
function groupDirectorySessionTabs(tabs: SessionTab[]): SessionTab[] {
  const groups = new Map<string, SessionTab[]>();
  for (const tab of tabs) {
    if (!tab.directoryId) continue;
    const group = groups.get(tab.directoryId) ?? [];
    group.push(tab);
    groups.set(tab.directoryId, group);
  }
  return tabs.flatMap((tab) => {
    if (!tab.directoryId) return [tab];
    const group = groups.get(tab.directoryId) ?? [];
    groups.delete(tab.directoryId);
    return group;
  });
}

type RawWindowCache = {
  source: SignalSource;
  channelKey: string;
  startSec: number;
  endSec: number;
  data: Float32Array[];
  sampleRates: number[];
  channelStartSecs: number[];
  channelUnits: string[];
  byteLength: number;
  flatlineRegions: Array<{ startSec: number; endSec: number }>;
};

type ProcessedWindowCache = {
  raw: RawWindowCache;
  settingsKey: string;
  data: Float32Array[];
  sampleRates: number[];
  channelStartSecs: number[];
  factors: number[];
  byteLength: number;
};

type EnvelopeWindowCache = {
  source: SignalSource;
  channelKey: string;
  startSec: number;
  endSec: number;
  levels: EnvelopeWindowData[];
  byteLength: number;
};

type SessionWorkspaceSnapshot = {
  hasRecording: boolean;
  source: SignalSource;
  primaryFile: File | null;
  uploadedFileInputs: File[];
  companionBundle: BidsCompanionBundle;
  customTools: NeurotraceCustomToolAsset[];
  labelLibrary?: LabelLibrary;
  meta: RecordingMeta;
  sessionKey: string;
  reviewer: string;
  viewStart: number;
  timebase: number;
  gain: number;
  traceDisplayMode: TraceDisplayMode;
  montage: MontageMode;
  filters: DisplayFilterSettings;
  selectedChannels: number[];
  focusedChannel: number;
  spectrogramChannels?: number[];
  annotations: Annotation[];
  recordingLabelsImported: boolean;
  selectedAnnotationId: string | null;
  selection: { start: number; end: number } | null;
  cursorTime: number;
  cursorAmplitude: number | null;
  cursorLocked: boolean;
  snapMode: SnapMode;
  spectrogramOpen: boolean;
  expandedChannels: boolean;
  channelGroupGap?: number | null;
  channelFitRestore?: ChannelLayoutView | null;
  anatomicalGroups: boolean;
  candidates: Candidate[];
  activeCandidate: number;
  sourceHash: string;
  rawSourceHash: string;
  sourceInterpretation: Record<string, unknown> | null;
  recoveryStatus: "saved" | "error";
  waveformVerticalViewport: NormalizedVerticalViewport | null;
  channelScrollTop: number;
  spectrogramFrequencyRange: SpectrogramFrequencyRange;
  undo: WorkspaceHistorySnapshot[];
  redo: WorkspaceHistorySnapshot[];
};

/** Returns source events with usable timing for queue navigation. */
function timedNavigationEvents(annotations: readonly Annotation[], candidates: readonly Candidate[], duration: number): DirectoryTimedEvent[] {
  const events = candidates.map(({ label, time }) => ({ label, timeSec: time }));
  for (const item of annotations) {
    if (annotationGeometry(item) === "session") continue;
    events.push({ label: annotationLabel(item)?.name ?? item.labelId, timeSec: item.start });
  }
  return events.filter(({ timeSec }) => timeSec >= 0 && timeSec < duration);
}

/** Returns recording-provided labels exposed by the current source. */
function detectedRecordingLabels(source: SignalSource): readonly RecordingLabel[] {
  return source instanceof EDFSource ? edfRecordingLabels(source.events) : source.recordingLabels ?? [];
}
const LEGACY_SEIZURE_EVENT_TERMS = ["sz", "seiz", "tonic", "eeg onset", "ictal"] as const;
const SUPPORTED_RECORDING_EXTENSIONS = new Set(["edf", "mat", "dat"]);
const SIGNAL_ERROR_CODES = new Set<SignalErrorCode>([
  "UNSUPPORTED_FORMAT",
  "INVALID_HEADER",
  "TRUNCATED_FILE",
  "INVALID_WINDOW",
  "DECOMPRESSION_UNAVAILABLE",
  "NO_SIGNAL_MATRIX",
]);
const PALETTE_BUTTON_NAMES: Record<string, string> = {
  preictal: "Pre",
  ictal: "Ictal",
  postictal: "Post",
  spikes: "Spikes",
  slowing: "Slowing",
  suppression: "Suppression",
  wake: "Wake",
  "sleep-unspecified": "Sleep",
  rem: "REM",
  normal: "Normal",
  abnormal: "Abnormal",
  artifact: "Artifact",
  uncertain: "Unknown",
};

/** Reports whether the value is legacy seizure candidate. */
function isLegacySeizureCandidate(label: string) {
  const normalized = label.trim().toLowerCase();
  return LEGACY_SEIZURE_EVENT_TERMS.some((term) => normalized.includes(term));
}

/** Returns the lowercase extension used to classify a recording selection. */
function recordingExtension(file: File) {
  return file.name.split(".").at(-1)?.toLowerCase() ?? "";
}

/** Validates the upload selection. */
function validateUploadSelection(files: readonly File[]): UploadErrorMessage | null {
  const incomplete = files.filter((file) => {
    const extension = recordingExtension(file);
    if (!SUPPORTED_RECORDING_EXTENSIONS.has(extension)) return false;
    if (file.size === 0) return true;
    if (extension === "edf") return file.size < 256;
    if (extension === "mat") return file.size < 128;
    return extension === "dat" && (file.size < 2 || file.size % 2 !== 0);
  });
  if (incomplete.length) {
    return {
      title: "Incomplete or damaged file",
      message: "One or more files are too short for their format or end in a partial sample. Copy or export the recording again before retrying.",
      files: incomplete.map((file) => file.name),
    };
  }
  return null;
}

/** Chooses the primary recording. */
function choosePrimaryRecording(files: readonly File[]): File | null {
  const supported = files
    .filter((file) => SUPPORTED_RECORDING_EXTENSIONS.has(recordingExtension(file)))
    .sort((left, right) => relativeFilePath(left).localeCompare(relativeFilePath(right), undefined, { numeric: true }));
  const edf = supported.find((file) => recordingExtension(file) === "edf");
  if (edf) return edf;
  const dat = supported.find((file) => recordingExtension(file) === "dat");
  if (dat) return dat;
  return supported.find((file) => recordingExtension(file) === "mat") ?? null;
}

/** Formats metadata values for the compact file details view. */
function compactMetadataValue(value: unknown): string | number | boolean | null {
  if (typeof value === "string") return value.length > 240 ? `${value.slice(0, 237)}…` : value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value === null) return "n/a";
  try {
    const serialized = JSON.stringify(value);
    return serialized.length > 240 ? `${serialized.slice(0, 237)}…` : serialized;
  } catch {
    return null;
  }
}

/** Applies the companion bundle to meta. */
function applyCompanionBundleToMeta(meta: RecordingMeta, bundle: BidsCompanionBundle) {
  if (bundle.channels.length === meta.channelCount) {
    const labels = bundle.channels.map((channel) => channel.name);
    if (new Set(labels.map((label) => label.toLowerCase())).size === labels.length) {
      meta.channelLabels = labels;
    }
  }
  if (bundle.subjectId) meta.patientId = bundle.subjectId;
  const acquisitionTime = typeof bundle.metadata.acq_time === "string"
    ? bundle.metadata.acq_time
    : typeof bundle.metadata.AcquisitionTime === "string"
      ? bundle.metadata.AcquisitionTime
      : null;
  if (acquisitionTime) {
    const parsed = new Date(acquisitionTime);
    if (!Number.isNaN(parsed.getTime())) {
      meta.startedAt = parsed;
      meta.startDateTime = parsed.toISOString();
    }
  }
  const bidsDetails: Record<string, string | number | boolean> = {
    bidsCompanionFiles: bundle.files.filter((file) => file.status === "applied").length,
    bidsMetadataSources: bundle.metadataSources.length,
    bidsTables: bundle.tables.length,
    bidsEvents: bundle.events.length,
  };
  for (const [key, value] of Object.entries(bundle.metadata).slice(0, 40)) {
    const compact = compactMetadataValue(value);
    if (compact !== null) bidsDetails[key] = compact;
  }
  meta.details = { ...(meta.details ?? {}), ...bidsDetails };
  meta.warnings = [...new Set([...meta.warnings, ...bundle.warnings])];
}

/** Maps a BIDS event category to an existing viewer label. */
function bidsEventLabelId(event: BidsEventRecord): string {
  const normalized = `${event.label} ${event.description}`.trim().toLowerCase();
  if (/pre[-_ ]?ictal/.test(normalized)) return "preictal";
  if (/post[-_ ]?ictal/.test(normalized)) return "postictal";
  if (/ictal|seizure|\bsz\b/.test(normalized)) return "ictal";
  if (/spike|sharp wave/.test(normalized)) return "spikes";
  if (/slowing/.test(normalized)) return "slowing";
  if (/suppression/.test(normalized)) return "suppression";
  if (/artifact|artefact/.test(normalized)) return "artifact";
  if (/medication|medicine|drug/.test(normalized)) return "medication";
  if (/\brem\b/.test(normalized)) return "rem";
  if (/\bn1\b/.test(normalized)) return "n1";
  if (/\bn2\b/.test(normalized)) return "n2";
  if (/\bn3\b/.test(normalized)) return "n3";
  if (/\bwake\b/.test(normalized)) return "wake";
  if (/sleep/.test(normalized)) return "sleep-unspecified";
  return event.duration > 0 ? "uncertain" : "clinical";
}

/** Converts compatible BIDS events into review annotations with source provenance. */
function bidsEventAnnotations(
  bundle: BidsCompanionBundle,
  durationSec: number,
  channelLabels: readonly string[],
): Annotation[] {
  const channelLookup = new Map(channelLabels.map((label, index) => [label.trim().toLowerCase(), index]));
  const timestamp = new Date().toISOString();
  return bundle.events.flatMap((event): Annotation[] => {
    if (event.onset >= durationSec || event.onset + event.duration < 0) return [];
    const labelId = bidsEventLabelId(event);
    const definition = LABEL_BY_ID.get(labelId) ?? LABEL_BY_ID.get("clinical")!;
    const start = clamp(event.onset, 0, durationSec);
    const end = clamp(event.onset + event.duration, start, durationSec);
    const geometry: Geometry = event.duration > 0 && end > start ? "interval" : "point";
    const channels = event.channels.flatMap((label) => {
      const index = channelLookup.get(label.toLowerCase());
      return index === undefined ? [] : [index];
    });
    const sourceNote = `${event.label}${event.description && event.description !== event.label ? ` · ${event.description}` : ""}`;
    return [{
      id: event.id,
      labelId: definition.id,
      start,
      end: geometry === "point" ? start : end,
      track: geometry === "point" ? "instance" : definition.track,
      geometry,
      channels,
      confidence: 0,
      reliability: "silver",
      origin: "imported",
      sourceLabel: event.label,
      reviewer: "",
      notes: `${sourceNote} · ${event.sourcePath} row ${event.rowIndex + 2}`,
      status: "draft",
      revision: 1,
      createdAt: timestamp,
      updatedAt: timestamp,
    }];
  });
}

/** Prepares the source import context. */
async function prepareSourceImportContext(
  source: SignalSource,
  primary: File,
  files: readonly File[],
): Promise<SourceImportContext> {
  const uploadedFileInputs = mergeSelectedFiles([], files);
  const bundle = await analyzeBidsCompanions(uploadedFileInputs, {
    recordingFile: primary,
    channelCount: source.meta.channelCount,
    channelLabels: source.meta.channelLabels,
  });
  const additionalRecordings = bundle.files.filter((file) =>
    file.role === "recording" && file.status === "available").length;
  if (additionalRecordings) {
    bundle.warnings.push(`${additionalRecordings} additional supported recording file${additionalRecordings === 1 ? " was" : "s were"} catalogued but not opened in this session.`);
  }
  applyCompanionBundleToMeta(source.meta, bundle);
  return {
    primaryFile: primary,
    uploadedFileInputs,
    companionBundle: bundle,
    importedAnnotations: bidsEventAnnotations(bundle, source.meta.durationSec, source.meta.channelLabels),
  };
}

/** Converts a source import failure into the existing user-facing error contract. */
function uploadErrorFrom(error: unknown, files: readonly File[]): UploadErrorMessage {
  if (error instanceof MatDatImportError) {
    return { title: error.title, message: error.message, files: files.map((file) => file.name) };
  }
  const detail = error instanceof Error ? error.message : "The selected recording could not be opened.";
  const possibleCode = error && typeof error === "object" && "code" in error
    ? (error as { code?: unknown }).code
    : undefined;
  const code = typeof possibleCode === "string" && SIGNAL_ERROR_CODES.has(possibleCode as SignalErrorCode)
    ? possibleCode as SignalErrorCode
    : undefined;
  const title = code === "TRUNCATED_FILE" || /truncat|shorter than|past the end|incomplete/i.test(detail)
    ? "Incomplete or damaged file"
    : code === "UNSUPPORTED_FORMAT" || /unsupported|not a matlab|choose an edf/i.test(detail)
      ? "Unsupported recording format"
      : code === "INVALID_HEADER" || /header/i.test(detail)
        ? "Invalid recording header"
        : code === "NO_SIGNAL_MATRIX"
          ? "No EEG signal matrix found"
          : code === "DECOMPRESSION_UNAVAILABLE"
            ? "Compressed MAT file cannot be opened"
            : error instanceof Error && error.name === "AbortError"
              ? "Upload canceled"
              : "Recording could not be opened";
  const guidance = title === "Incomplete or damaged file"
    ? " The file may be incomplete; copy or export it again and retry."
    : title === "Invalid recording header"
      ? " Confirm that the filename extension matches the original recording format."
      : "";
  return {
    title,
    message: `${detail}${guidance}`,
    files: files.map((file) => file.name),
  };
}

/** Normalizes the annotation geometry. */
function normalizeAnnotationGeometry(annotation: Annotation, durationSec: number): Annotation {
  const label = LABEL_BY_ID.get(annotation.labelId);
  if (!label) return annotation;
  const geometry = annotationGeometry(annotation);
  const duration = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
  let start = clamp(Number.isFinite(annotation.start) ? annotation.start : 0, 0, duration);
  let end = clamp(Number.isFinite(annotation.end) ? annotation.end : start, 0, duration);
  if (geometry === "point") {
    if (duration > 0) start = Math.min(start, Math.max(0, duration - 1e-6));
    end = start;
  } else if (geometry === "session") {
    start = 0;
    end = duration;
  } else if (geometry === "window") {
    if (duration > 0 && start >= duration) start = Math.max(0, duration - 1e-6);
    start = Math.floor(start / 30) * 30;
    end = Math.min(duration, start + 30);
  } else {
    if (end < start) [start, end] = [end, start];
    if (duration > 0 && end <= start) {
      const minimumDuration = Math.min(0.1, duration);
      if (start >= duration) start = Math.max(0, duration - minimumDuration);
      end = Math.min(duration, start + minimumDuration);
    }
  }
  const track: TrackId = ["context", "windowed", "instance"].includes(annotation.track)
    ? annotation.track
    : label.track;
  const sourceTimeOffsetSec = typeof annotation.sourceTimeOffsetSec === "number"
    && Number.isFinite(annotation.sourceTimeOffsetSec) && annotation.sourceTimeOffsetSec >= 0
    && annotation.sourceTimeOffsetSec <= Math.max(1, duration)
    ? annotation.sourceTimeOffsetSec : undefined;
  const timingSampleRateHz = typeof annotation.timingSampleRateHz === "number"
    && Number.isFinite(annotation.timingSampleRateHz) && annotation.timingSampleRateHz > 0
    ? annotation.timingSampleRateHz : undefined;
  return { ...annotation, start, end, geometry, track,
    ...(annotation.sourceTimeOffsetSec !== undefined ? { sourceTimeOffsetSec } : {}),
    ...(annotation.timingSampleRateHz !== undefined ? { timingSampleRateHz } : {}) };
}

/** Checks whether an annotation intersects the visible time interval. */
function annotationOverlapsWindow(annotation: Annotation, start: number, end: number) {
  const point = annotationGeometry(annotation) === "point";
  return point
    ? annotation.start >= start && annotation.start < end
    : annotation.start < end && annotation.end > start;
}

/** Migrates the annotation list. */
function migrateAnnotationList(value: unknown, durationSec: number, channelCount = Number.POSITIVE_INFINITY): Annotation[] {
  if (!Array.isArray(value)) return [];
  const seenIds = new Set<string>();
  return value.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const saved = raw as Annotation;
    if (typeof saved.id !== "string" || !saved.id || seenIds.has(saved.id)) return [];
    seenIds.add(saved.id);
    const labelId = saved.labelId === "iiic" ? "rpp-unspecified" : saved.labelId === "nrem" ? "sleep-unspecified" : saved.labelId;
    const label = LABEL_BY_ID.get(labelId);
    if (!label || !Number.isFinite(Number(saved.start)) || !Number.isFinite(Number(saved.end))) return [];
    if (saved.recordingLabel !== undefined && !validRecordingLabel(saved.recordingLabel)) return [];
    if (labelId === "recording-label" && !validRecordingLabel(saved.recordingLabel)) return [];
    if (labelId === "dictionary-label" && !parseLabelLibrary({ labels: [saved.dictionaryLabel] }).labels.length) return [];
    const status: AnnotationStatus = ["draft", "committed", "suggestion"].includes(saved.status) ? saved.status : "draft";
    const reliability: Reliability = ["gold", "silver", "bronze", "gray"].includes(saved.reliability) ? saved.reliability : "gray";
    const origin: AnnotationOrigin = ["manual", "imported", "detector", "legacy"].includes(saved.origin) ? saved.origin : "legacy";
    const channels = Array.isArray(saved.channels) ? saved.channels.filter((index) => Number.isInteger(index) && index >= 0 && index < channelCount) : [];
    const scopeIndices = Array.isArray(saved.channelScope?.sourceIndices)
      ? saved.channelScope.sourceIndices.filter((index) => Number.isInteger(index) && index >= 0 && index < channelCount)
      : [];
    const validScope = saved.channelScope
      && Number.isInteger(saved.channelScope.primarySourceIndex)
      && saved.channelScope.primarySourceIndex >= 0
      && saved.channelScope.primarySourceIndex < channelCount
      && scopeIndices.length > 0;
    const revisions = Array.isArray(saved.revisions)
      ? saved.revisions.filter((revision) => revision
        && Number.isInteger(revision.revision)
        && typeof revision.committedAt === "string"
        && typeof revision.sourceHash === "string"
        && typeof revision.sourceContentHash === "string"
        && typeof revision.notes === "string"
        && ["point", "interval", "window", "session"].includes(revision.geometry)
        && ["context", "windowed", "instance"].includes(revision.track))
      : [];
    const migrated = {
      ...saved,
      labelId,
      track: ["context", "windowed", "instance"].includes(saved.track) ? saved.track : label.track,
      geometry: ["point", "interval", "window", "session"].includes(saved.geometry) ? saved.geometry : label.geometry,
      channels,
      channelScope: validScope ? {
        displayLabel: typeof saved.channelScope?.displayLabel === "string" ? saved.channelScope.displayLabel : `Display row ${saved.channelScope?.primarySourceIndex ?? 0}`,
        montage: ["referential", "average", "average-reference", "bipolar"].includes(saved.channelScope?.montage ?? "") ? saved.channelScope!.montage : "referential",
        primarySourceIndex: saved.channelScope!.primarySourceIndex,
        sourceIndices: scopeIndices,
        sourceLabels: scopeIndices.map((index) => saved.channelScope?.sourceLabels?.[saved.channelScope.sourceIndices.indexOf(index)] ?? `Ch ${index + 1}`),
      } : undefined,
      confidence: clamp(Number.isFinite(saved.confidence) ? saved.confidence : 50, 0, 100),
      reliability,
      origin,
      reviewer: typeof saved.reviewer === "string" ? saved.reviewer : "",
      notes: typeof saved.notes === "string" ? saved.notes : "",
      status,
      revisions,
      revision: Number.isInteger(saved.revision) && saved.revision > 0 ? saved.revision : 1,
      createdAt: typeof saved.createdAt === "string" ? saved.createdAt : new Date().toISOString(),
      updatedAt: typeof saved.updatedAt === "string" ? saved.updatedAt : new Date().toISOString(),
    };
    return [normalizeAnnotationGeometry(migrated, durationSec)];
  });
}

/** Migrates the candidate list. */
function migrateCandidateList(value: unknown, durationSec: number): Candidate[] {
  if (!Array.isArray(value)) return [];
  const seenIds = new Set<string>();
  return value.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const candidate = raw as Candidate;
    if (typeof candidate.id !== "string" || !candidate.id || seenIds.has(candidate.id)) return [];
    if (!Number.isFinite(candidate.time) || candidate.time < 0 || candidate.time >= durationSec) return [];
    if (typeof candidate.label !== "string" || !candidate.label.trim()) return [];
    if (!["active", "queued", "reviewed", "skipped", "conflict"].includes(candidate.status)) return [];
    if (!["gold", "silver", "bronze", "gray"].includes(candidate.source)) return [];
    seenIds.add(candidate.id);
    return [{
      ...candidate,
      label: candidate.label,
      ictalChannels: typeof candidate.ictalChannels === "string" ? candidate.ictalChannels : "",
      badChannels: typeof candidate.badChannels === "string" ? candidate.badChannels : "",
      legacyConfidence: ["1", "2", "3"].includes(candidate.legacyConfidence ?? "")
        ? candidate.legacyConfidence
        : "",
      reviewedAt: typeof candidate.reviewedAt === "string" ? candidate.reviewedAt : undefined,
      reviewerInitials: typeof candidate.reviewerInitials === "string" ? candidate.reviewerInitials : "",
      confidence: Math.round(clamp(
        Number.isFinite(candidate.confidence)
          ? candidate.confidence
          : Number.isFinite(candidate.uncertainty)
            ? 100 - Number(candidate.uncertainty)
            : 0,
        0,
        100,
      )),
    }];
  });
}

/** Reconciles the candidate queue. */
function reconcileCandidateQueue(imported: Candidate[], restored: Candidate[], restoredActiveCandidate: number) {
  const importedIds = new Set(imported.map((candidate) => candidate.id));
  const restoredTerminalDecisions = restored.filter((candidate) =>
    ["reviewed", "skipped", "conflict"].includes(candidate.status) && !importedIds.has(candidate.id));
  const merged = [...imported.map((candidate) => {
    const prior = restored.find((item) => item.id === candidate.id);
    return prior ? {
      ...candidate,
      status: prior.status,
      confidence: prior.confidence,
      ictalChannels: prior.ictalChannels ?? "",
      badChannels: prior.badChannels ?? "",
      legacyConfidence: prior.legacyConfidence ?? "",
      reviewedAt: prior.reviewedAt,
      reviewerInitials: prior.reviewerInitials ?? "",
    } : candidate;
  }), ...restoredTerminalDecisions]
    .sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
  const restoredActiveId = restored[restoredActiveCandidate]?.id
    ?? restored.find((item) => item.status === "active")?.id;
  let activeIndex = restoredActiveId
    ? merged.findIndex((item) => item.id === restoredActiveId && !["reviewed", "skipped", "conflict"].includes(item.status))
    : -1;
  if (activeIndex < 0) {
    activeIndex = merged.findIndex((item) => !["reviewed", "skipped", "conflict"].includes(item.status));
  }
  if (activeIndex < 0 && merged.length) activeIndex = clamp(restoredActiveCandidate, 0, merged.length - 1);
  return {
    candidates: merged.map((item, index) => {
      if (index === activeIndex && (item.status === "queued" || item.status === "active")) return { ...item, status: "active" as const };
      if (index !== activeIndex && item.status === "active") return { ...item, status: "queued" as const };
      return item;
    }),
    activeIndex: Math.max(0, activeIndex),
  };
}

/** Accepted CSV reviews supplement the queue; local drafts and decisions retain authority. */
function restoreCsvCandidateReviews(candidates: Candidate[], annotations: Annotation[], rows: MatlabAnnotationRow[], meta: RecordingMeta) {
  const nextAnnotations = [...annotations];
  const rate = meta.sampleRates[0];
  const sampleRate = meta.sampleRates.every(value => value === rate) ? rate : NaN;
  const used = new Set<MatlabAnnotationRow>();
  const indexedRows = indexReviewRows(rows);
  const linked = new Set(annotations.map(annotation => annotation.candidateId));
  const nextCandidates = candidates.map(candidate => {
    if (["reviewed", "skipped", "conflict"].includes(candidate.status)
      || linked.has(candidate.id)) return candidate;
    const row = (indexedRows.get(candidate.time.toFixed(6)) ?? []).find(row => !used.has(row) && reviewRowMatches(row, { timeSec: candidate.time, label: candidate.label },
      { sampleRate, channelCount: meta.channelCount, durationSec: meta.durationSec }));
    if (!row) return candidate;
    const reviewedAt = new Date(String(row.review_timestamp).replace(" ", "T"));
    if (!Number.isFinite(reviewedAt.getTime())) return candidate;
    const timestamp = reviewedAt.toISOString();
    used.add(row);
    nextAnnotations.push({
      id: `csv-review-${candidate.id}`, labelId: "ictal", start: Number(row.onset_time_adjusted_sec), end: Number(row.offset_time_adjusted_sec),
      track: "instance", geometry: "interval", channels: [], confidence: 0, reliability: "gold", origin: "imported",
      reviewer: "CSV import", notes: "Accepted review restored from annotation CSV.", status: "committed", candidateId: candidate.id,
      revision: 1, createdAt: timestamp, updatedAt: timestamp,
    });
    return { ...candidate, status: "reviewed" as const, badChannels: String(row.bad_channels), reviewedAt: timestamp };
  });
  const queue = reconcileCandidateQueue(nextCandidates, nextCandidates, 0);
  return { ...queue, annotations: nextAnnotations, restoredCount: used.size };
}

type RecoveredProject = {
  annotations: Annotation[];
  candidates: Candidate[];
  activeCandidate: number;
  reviewer: string | null;
  matlabExportIdentity: MatlabExportIdentity | null;
  recordingLabelsImported: boolean;
};

/** Reports whether the value has valid recovery bounds. */
function hasValidRecoveryBounds(value: unknown, durationSec: number): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const annotation = value as Record<string, unknown>;
  if (typeof annotation.labelId !== "string" || !LABEL_BY_ID.has(annotation.labelId)) return false;
  if (typeof annotation.start !== "number" || !Number.isFinite(annotation.start)
    || typeof annotation.end !== "number" || !Number.isFinite(annotation.end)) return false;
  if (annotation.start < 0 || annotation.end > durationSec || annotation.end < annotation.start) return false;
  const rawGeometry = annotation.geometry ?? LABEL_BY_ID.get(annotation.labelId)?.geometry;
  if (rawGeometry !== "point" && rawGeometry !== "interval" && rawGeometry !== "window" && rawGeometry !== "session") return false;
  if (rawGeometry === "point") return annotation.start === annotation.end && annotation.start < durationSec;
  if (rawGeometry === "session") return annotation.start === 0 && annotation.end === durationSec;
  return annotation.end > annotation.start;
}

/** Validates recovered annotations against the current recording duration. */
function parseRecoveryDraft(raw: string, durationSec: number, channelCount: number): Annotation[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("Draft labels are not a list");
  if (parsed.some((annotation) => !hasValidRecoveryBounds(annotation, durationSec))) throw new Error("Draft label bounds failed validation");
  const annotations = migrateAnnotationList(parsed, durationSec, channelCount);
  if (annotations.length !== parsed.length) throw new Error("Draft labels failed validation");
  return annotations;
}

/** Validates a saved browser review before restoring its annotations and view state. */
function parseRecoveryProject(raw: string, durationSec: number, channelCount: number): RecoveredProject {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Project is not an object");
  const project = parsed as Record<string, unknown>;
  if (project.version !== 2) throw new Error("Project version is unsupported");
  if (!Array.isArray(project.annotations)) throw new Error("Project labels are missing");
  if (project.annotations.some((annotation) => !hasValidRecoveryBounds(annotation, durationSec))) throw new Error("Project label bounds failed validation");
  const annotations = migrateAnnotationList(project.annotations, durationSec, channelCount);
  if (annotations.length !== project.annotations.length) throw new Error("Project labels failed validation");

  if (project.candidates !== undefined && !Array.isArray(project.candidates)) throw new Error("Project events are invalid");
  const rawCandidates: unknown[] = Array.isArray(project.candidates) ? project.candidates : [];
  const candidates = migrateCandidateList(rawCandidates, durationSec);
  if (candidates.length !== rawCandidates.length) throw new Error("Project events failed validation");

  const activeCandidate = project.activeCandidate === undefined ? 0 : Number(project.activeCandidate);
  if (!Number.isInteger(activeCandidate) || activeCandidate < 0
    || (candidates.length > 0 && activeCandidate >= candidates.length)
    || (candidates.length === 0 && activeCandidate !== 0)) {
    throw new Error("Project event position is invalid");
  }
  if (project.reviewer !== undefined && typeof project.reviewer !== "string") throw new Error("Project reviewer is invalid");
  // EDF autosaves explicitly store null because they have no MATLAB identity.
  if (project.matlabExportIdentity !== undefined && project.matlabExportIdentity !== null && (
    !project.matlabExportIdentity
    || typeof project.matlabExportIdentity !== "object"
    || Array.isArray(project.matlabExportIdentity)
  )) throw new Error("Project MATLAB export identity is invalid");
  const rawMatlabExportIdentity = project.matlabExportIdentity as Record<string, unknown> | null | undefined;
  if (rawMatlabExportIdentity && ["patientId", "matPath", "dataDirectory", "datFile"].some((key) =>
    rawMatlabExportIdentity[key] !== undefined && typeof rawMatlabExportIdentity[key] !== "string")) {
    throw new Error("Project MATLAB export identity fields are invalid");
  }

  return {
    annotations,
    candidates,
    activeCandidate: candidates.length ? activeCandidate : 0,
    reviewer: typeof project.reviewer === "string" ? project.reviewer : null,
    recordingLabelsImported: project.recordingLabelsImported === true,
    matlabExportIdentity: rawMatlabExportIdentity ? {
      patientId: typeof rawMatlabExportIdentity.patientId === "string" ? rawMatlabExportIdentity.patientId : "",
      matPath: typeof rawMatlabExportIdentity.matPath === "string" ? rawMatlabExportIdentity.matPath : "",
      dataDirectory: typeof rawMatlabExportIdentity.dataDirectory === "string" ? rawMatlabExportIdentity.dataDirectory : "",
      datFile: typeof rawMatlabExportIdentity.datFile === "string" ? rawMatlabExportIdentity.datFile : "",
    } : null,
  };
}

/** Initial source labels; saved review edits and deletions remain authoritative. */
function previewSourceAnnotations(source: SignalSource, imported: readonly Annotation[], projectReview: unknown) {
  const { durationSec, channelLabels } = source.meta;
  const detected = recordingLabelAnnotations(detectedRecordingLabels(source), durationSec, channelLabels);
  let saved: Annotation[] = [];
  let alreadyImported = false;
  if (projectReview && typeof projectReview === "object" && !Array.isArray(projectReview)) {
    const review = projectReview as Record<string, unknown>;
    if (Array.isArray(review.annotations) && review.annotations.every((item) => hasValidRecoveryBounds(item, durationSec))) {
      const migrated = migrateAnnotationList(review.annotations, durationSec, channelLabels.length);
      if (migrated.length === review.annotations.length) {
        saved = migrated;
        alreadyImported = review.recordingLabelsImported === true;
      }
    }
  }
  const labels = mergeRecordingLabels<Annotation>(saved, detected.annotations, alreadyImported);
  return { annotations: mergeRecordingLabels(labels, imported), warnings: detected.warnings };
}

const DEFAULT_FILTERS: DisplayFilterSettings = {
  highPassHz: 0,
  lowPassHz: 200,
  notchHz: 0,
  enabled: false,
};

const EMPTY_DISPLAY: DisplayWindow = {
  data: [],
  traceBaselines: [],
  envelopes: [],
  labels: [],
  sampleRates: [],
  sourceSampleRates: [],
  startSecs: [],
  units: [],
  sourceIndices: [],
  primarySourceIndices: [],
  warnings: [],
  viewStart: 0,
  flatlineRegions: [],
};

const RAW_WINDOW_CACHE_BUDGET_BYTES = 64 * 1024 * 1024;
// Large desktop recordings benefit far more from a reusable multiresolution
// index than from leaving nearly the entire browser memory allowance idle.
const ENVELOPE_CACHE_BUDGET_BYTES = 256 * 1024 * 1024;
// Leave room for a close-up beside a wide index instead of evicting that index
// on the first zoom-in and rereading the entire recording when zooming out.
const ENVELOPE_ENTRY_BUDGET_BYTES = ENVELOPE_CACHE_BUDGET_BYTES / 2;
const SOURCE_READ_AHEAD_BUDGET_BYTES = 96 * 1024 * 1024;
const INITIAL_PREVIEW_READ_BUDGET_BYTES = 16 * 1024 * 1024;
const TOTAL_SIGNAL_CACHE_BUDGET_BYTES = RAW_WINDOW_CACHE_BUDGET_BYTES * 2 + ENVELOPE_CACHE_BUDGET_BYTES + RECORDING_OVERVIEW_CACHE_BYTES + MATLAB_TILE_CACHE_BYTES + 48 * 1024 * 1024;
const MIN_WAVEFORM_WIDTH_FOR_ENVELOPE = 64;
const MAX_REUSABLE_ENVELOPE_BUCKETS = 524_288;
// A full-session index is an overview, not a replacement for exact local
// windows. Keeping 32 source buckets per nominal display column is ample for
// hours-wide navigation while avoiding the former ~245 MiB, 524k-bucket
// pyramid for an ordinary 18-channel recording.
const FULL_SESSION_ENVELOPE_REFINEMENT = 32;
const LOCAL_ENVELOPE_REFINEMENT = 4;
// Incremental DAT/MAT windows retain one fixed grid. Two bins per display
// column support nearby zooms without rebuilding a large pyramid after a pan
// or shifting coarse bucket centers when the cached span changes.
const INCREMENTAL_ENVELOPE_REFINEMENT = 2;
const WINDOW_ZOOM_STEP_SECONDS = .1;
const MIN_TIME_WINDOW_SECONDS = WINDOW_ZOOM_STEP_SECONDS;
// Fewer samples cannot form a stable trace or survive the AR(2) whitening
// prefix used by the spectrogram at deep zoom.
const MIN_RENDERABLE_SAMPLE_COUNT = 8;
const WHEEL_PAN_SETTLE_MS = 180;
const FLATLINE_DISPLAY_MERGE_GAP_SECONDS = 2;

/** Bounds overview refinement by the shared envelope memory budget. */
function reusableEnvelopeBucketCount(
  channelCount: number,
  requiredBucketCount: number,
  fullSession: boolean,
  incremental = false,
) {
  const maxBucketsByBudget = Math.max(
    1,
    // Data, min, max, gap, and variation pyramids consume less than twice the
    // finest level: four Float32 values plus one gap byte per bucket.
    Math.floor(ENVELOPE_ENTRY_BUDGET_BYTES / Math.max(1, channelCount * 17 * 2)),
  );
  const refinement = incremental
    ? INCREMENTAL_ENVELOPE_REFINEMENT
    : fullSession ? FULL_SESSION_ENVELOPE_REFINEMENT : LOCAL_ENVELOPE_REFINEMENT;
  return clamp(
    Math.ceil(requiredBucketCount * refinement),
    1,
    Math.min(MAX_REUSABLE_ENVELOPE_BUCKETS, maxBucketsByBudget),
  );
}

/** Totals the retained sample arrays in an envelope window. */
function envelopeWindowByteLength(window: EnvelopeWindowData) {
  return window.data.reduce((sum, channel) => sum + channel.byteLength, 0)
    + window.minima.reduce((sum, channel) => sum + channel.byteLength, 0)
    + window.maxima.reduce((sum, channel) => sum + channel.byteLength, 0)
    + window.gaps.reduce((sum, channel) => sum + channel.byteLength, 0)
    + (window.variation?.reduce((sum, channel) => sum + channel.byteLength, 0) ?? 0);
}

/** Creates the envelope cache entry. */
function makeEnvelopeCacheEntry(
  source: SignalSource,
  channelKey: string,
  base: EnvelopeWindowData,
  workerLevels?: EnvelopeWindowData[],
): EnvelopeWindowCache {
  let levels = workerLevels;
  if (!levels?.length) {
    const startedAt = performance.now();
    levels = buildEnvelopePyramid(base);
    performanceDiagnostics.recordDecode(
      envelopeWindowByteLength(base),
      performance.now() - startedAt,
    );
  }
  return {
    source,
    channelKey,
    startSec: base.startSec,
    endSec: base.startSec + base.durationSec,
    levels,
    byteLength: levels.reduce((sum, level) => sum + envelopeWindowByteLength(level), 0),
  };
}

/** Calculates the expected byte length of the declared EDF record data. */
function expectedEDFRecordBytes(source: EDFSource, startSec: number, durationSec: number) {
  const firstRecord = Math.floor(startSec / source.header.dataRecordDurationSec);
  const lastRecord = Math.min(
    source.header.dataRecordCount,
    Math.ceil((startSec + durationSec) / source.header.dataRecordDurationSec),
  );
  return Math.max(0, lastRecord - firstRecord) * source.header.bytesPerDataRecord;
}
/** Quantizes the window zoom. */
function quantizeWindowZoom(value: number) {
  return Number((Math.round(value / WINDOW_ZOOM_STEP_SECONDS) * WINDOW_ZOOM_STEP_SECONDS).toFixed(10));
}

/** Snaps the time. */
function snapTime(value: number, mode: SnapMode, sampleRate: number, bypass = false, origin = 0) {
  if (bypass || mode === "none") return value;
  if (mode === "1s") return Math.round(value);
  if (mode === "100ms") return Math.round(value * 10) / 10;
  return origin + Math.round((value - origin) * sampleRate) / sampleRate;
}

/** Returns the one-based MATLAB window origin or the recording origin for sample snapping. */
function sampleSnapOrigin(display: DisplayWindow, sampleRate: number) {
  return display.timingConvention === "matlab-window" ? display.viewStart + 1 / sampleRate : 0;
}

/** Normalizes the channel list. */
function normalizeChannelList(value: string) {
  return value
    .split(/[,;]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .join(",");
}

/** Splits a source path into portable directory and filename components. */
function portablePathParts(value: string) {
  const normalized = value.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const parts = normalized.split("/").filter(Boolean);
  return {
    path: normalized,
    directory: parts.slice(0, -1).join("/"),
    fileName: parts.at(-1) ?? "",
    topDirectory: parts.length > 1 ? parts[0] : "",
  };
}

/** Builds the interpretation values included in a local recording identity. */
function sourceIdentityInterpretation(interpretation: Record<string, unknown> | undefined) {
  if (!interpretation) return undefined;
  const exportOnlyKeys = new Set([
    "patient_id_hint",
    "companion_mat_name",
    "companion_mat_path",
    "dat_file_name",
    "dat_file_base",
    "data_dir_hint",
    "display_amplitude_mode",
  ]);
  return Object.fromEntries(Object.entries(interpretation).filter(([key]) => !exportOnlyKeys.has(key)));
}

/** Reads the MATLAB source identity retained in the import interpretation. */
function matlabExportIdentityFromInterpretation(interpretation: Record<string, unknown> | null | undefined): MatlabExportIdentity | null {
  if (interpretation?.kind !== "raw-int16-le") return null;
  /** Reads a string-valued source interpretation field. */
  const stringValue = (key: string) => typeof interpretation[key] === "string" ? interpretation[key] as string : "";
  return {
    patientId: stringValue("patient_id_hint"),
    matPath: stringValue("companion_mat_path") || stringValue("companion_mat_name"),
    dataDirectory: stringValue("data_dir_hint"),
    datFile: stringValue("dat_file_base") || stringValue("dat_file_name").replace(/\.dat$/i, ""),
  };
}

/** Applies the matlab export identity. */
function applyMatlabExportIdentity(
  interpretation: Record<string, unknown> | undefined,
  identity: MatlabExportIdentity | null,
): Record<string, unknown> | undefined {
  if (!interpretation || !identity || interpretation.kind !== "raw-int16-le") return interpretation;
  return {
    ...interpretation,
    patient_id_hint: identity.patientId || null,
    companion_mat_path: identity.matPath || null,
    data_dir_hint: identity.dataDirectory || null,
    dat_file_base: identity.datFile || null,
  };
}

/** Resolves the source rate used for annotation sample snapping. */
function annotationTimingSampleRate(annotation: Annotation, display: DisplayWindow, meta: RecordingMeta, row: number) {
  if (Number.isFinite(annotation.timingSampleRateHz) && annotation.timingSampleRateHz! > 0) {
    return annotation.timingSampleRateHz!;
  }
  return annotation.channelScope
    ? meta.sampleRates[annotation.channelScope.primarySourceIndex] ?? primarySampleRate(meta)
    : sourceRateForDisplayRow(display, meta, row);
}

/** Downloads a local Blob and releases its temporary object URL. */
function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Returns the metadata owned by the active signal source. */
function sourceMeta(source: SignalSource) {
  return source.meta;
}

/** Creates an independent blank session with the current default controls. */
function blankSessionSnapshot(source: SignalSource, id: string): SessionWorkspaceSnapshot {
  return {
    hasRecording: false,
    source,
    primaryFile: null,
    uploadedFileInputs: [],
    companionBundle: emptyBidsCompanionBundle(),
    customTools: [],
    meta: sourceMeta(source),
    sessionKey: `blank-${id}`,
    reviewer: "",
    viewStart: 0,
    timebase: 20,
    gain: 1,
    traceDisplayMode: "clamped",
    montage: "referential",
    filters: { ...DEFAULT_FILTERS },
    selectedChannels: [],
    focusedChannel: 0,
    annotations: [],
    recordingLabelsImported: false,
    selectedAnnotationId: null,
    selection: null,
    cursorTime: 0,
    cursorAmplitude: 0,
    cursorLocked: false,
    snapMode: "none",
    spectrogramOpen: false,
    expandedChannels: false,
    anatomicalGroups: true,
    waveformVerticalViewport: null,
    channelScrollTop: 0,
    spectrogramFrequencyRange: { min: 0, max: 150 },
    candidates: [],
    activeCandidate: 0,
    sourceHash: "",
    rawSourceHash: "",
    sourceInterpretation: null,
    recoveryStatus: "saved",
    undo: [],
    redo: [],
  };
}

/** Records read and decode measurements around an import operation without swallowing errors. */
async function measureLocalFileDecode<T>(
  file: File,
  label: string,
  operation: () => Promise<T>,
) {
  const read = performanceDiagnostics.beginSourceRead({
    label: `${label} file load`,
    totalBytes: file.size,
    phase: "Reading local file into the parser",
  });
  const decode = performanceDiagnostics.beginDecode({
    label,
    totalBytes: file.size,
    phase: "Parsing and decoding file structures",
  });
  try {
    const result = await operation();
    read.finish({
      completedBytes: file.size,
      totalBytes: file.size,
      transientAllocatedBytes: file.size,
    });
    decode.finish({ completedBytes: file.size, totalBytes: file.size });
    return result;
  } catch (error) {
    const finish = isAbortFailure(error) ? "cancel" : "fail";
    read[finish]();
    decode[finish]();
    throw error;
  }
}

/** Coordinates recording sources, review state, asynchronous display requests, and workspace interactions. */
export default function Home() {
  const demoSource = useMemo(() => {
    return new DemoSource({ name: "blank-session", durationSec: 1, sampleRate: 256 });
  }, []);
  const sourceRef = useRef<SignalSource>(demoSource);
  const sessionSnapshotsRef = useRef<Map<string, SessionWorkspaceSnapshot>>(new Map());
  const matlabCsvCacheRef = useRef(new MatlabReviewCsvCache());
  const activeSessionIdRef = useRef("initial-session");
  const importBusyRef = useRef(false);
  const directoryCatalogIdRef = useRef<string | null>(null);
  const directorySessionTabsRef = useRef(new Map<string, { sessionId: string; files: File[] }>());
  const directoryCatalogWorkspacesRef = useRef(new Map<string, DirectoryCatalogWorkspace>());
  const queuedDirectoryOpenRef = useRef<DirectoryOpenRequest | null>(null);
  const directoryConfirmationRef = useRef<DirectoryOpenRequest | null>(null);
  const guidedFilesInputRef = useRef<HTMLInputElement | null>(null);
  const guidedDirectoryInputRef = useRef<HTMLInputElement | null>(null);
  const directoryImportRunnerRef = useRef<(files: File[], format: DirectoryImportFormat, keepSeparate?: boolean, csvReviewRows?: MatlabAnnotationRow[]) => Promise<DirectorySessionStatus | undefined>>(async () => undefined);
  const sourceReviewCsvRowsRef = useRef(new WeakMap<SignalSource, MatlabAnnotationRow[]>());
  const sourceVerificationRef = useRef(false);
  const sourceVerificationAbortRef = useRef<AbortController | null>(null);
  const overviewBuildSourceRef = useRef<SignalSource | null>(null);
  const pendingEdfReviewNavigationRef = useRef<SignalSource | null>(null);
  const flushSessionRef = useRef<() => void>(() => {});
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const waveformFrameRef = useRef<HTMLCanvasElement | null>(null);
  const playbackStateRef = useRef({ timeSec: 0, playing: false });
  const playbackPendingViewRef = useRef<{ source: SignalSource; startSec: number; durationSec: number } | null>(null);
  const playbackBufferRangeRef = useRef<typeof playbackPendingViewRef.current>(null);
  const playbackDisplayRef = useRef<DisplayWindow>(EMPTY_DISPLAY);
  const waveformWidthRef = useRef(1);
  const waveformScrollRef = useRef<HTMLDivElement>(null);
  const channelScrollOffsetRef = useRef(0);
  const overviewRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const waveDrawRef = useRef<() => void>(() => {});
  const viewerWheelRef = useRef<(event: WheelEvent) => void>(() => {});
  const pendingProjectImportRef = useRef<ImportedNeurotraceProject | null>(null);
  const fileDragDepthRef = useRef(0);
  const annotationsRef = useRef<Annotation[]>([]);
  const candidatesRef = useRef<Candidate[]>([]);
  const activeCandidateIndexRef = useRef(0);
  const undoRef = useRef<WorkspaceHistorySnapshot[]>([]);
  const redoRef = useRef<WorkspaceHistorySnapshot[]>([]);
  const zoomGestureRef = useRef<ZoomGestureState>({});
  const pendingZoomScrollRef = useRef<number | null>(null);
  const pointerRef = useRef<WavePointerState | null>(null);
  const wheelFrameRef = useRef<number | null>(null);
  const wheelPanSettleTimerRef = useRef<number | null>(null);
  const wheelPanTargetRef = useRef(0);
  const viewStartRef = useRef(0);
  const zoomWheelFrameRef = useRef<number | null>(null);
  const channelScrollFrameRef = useRef<number | null>(null);
  const wheelDeltaRef = useRef(0);
  const wheelWidthRef = useRef(1);
  const zoomWheelDeltaRef = useRef(0);
  const zoomWheelAnchorRef = useRef(0);
  const displayRequestIdRef = useRef(0);
  const displayAppliedRequestIdRef = useRef(0);
  const displayPreviewReadyRef = useRef(false);
  const displayAbortRef = useRef<AbortController | null>(null);
  const displayRefreshPendingRef = useRef<(() => Promise<void>) | null>(null);
  const displayRefreshActiveRef = useRef(false);
  const rawWindowCacheRef = useRef<RawWindowCache[]>([]);
  const matlabWindowCacheRef = useRef<Array<{ source: SignalSource; key: string; value: MatlabDisplayWindow }>>([]);
  const matlabTileCacheRef = useRef<ReturnType<typeof createMatlabDisplayTileCache> | null>(null);
  const recordingDisplayCacheRef = useRef<ReturnType<typeof createRecordingDisplayCache> | null>(null);
  const processedWindowCacheRef = useRef<ProcessedWindowCache[]>([]);
  const envelopeWindowCacheRef = useRef<EnvelopeWindowCache[]>([]);
  const recordingOverviewCacheRef = useRef(new RecordingOverviewCache());
  const [recordingOverviewRevision, setRecordingOverviewRevision] = useState(0);
  const [activeRecordingOverview, setActiveRecordingOverview] = useState<RecordingOverviewEntry>();
  const cursorFrameRef = useRef<number | null>(null);
  const pendingCursorRef = useRef<{
    time: number;
    row: number;
    selection?: { start: number; end: number };
    inspectionBox?: InspectionBox;
  } | null>(null);
  const contextResizeRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const dragFrameRef = useRef<number | null>(null);
  const pendingAnnotationDragRef = useRef<Record<string, AnnotationDragPatch> | null>(null);
  const dragAnnotationRef = useRef<{
    id: string;
    mode: "move" | "start" | "end";
    originX: number;
    original: Annotation;
    originals: Annotation[];
    snapshot: Annotation[];
    moved: boolean;
  } | null>(null);
  const annotationSelectionRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    selectedIds: Set<string>;
  } | null>(null);
  const readResourceCacheUsage = useCallback((): ResourceCacheUsage => ({
    rawBytes: rawWindowCacheRef.current.reduce((sum, entry) => sum + entry.byteLength, 0),
    rawEntries: rawWindowCacheRef.current.length,
    processedBytes: processedWindowCacheRef.current.reduce((sum, entry) => sum + entry.byteLength, 0)
      + matlabWindowCacheRef.current.reduce((sum, entry) => sum + entry.value.byteLength, 0)
      + (matlabTileCacheRef.current?.byteLength ?? 0)
      + (recordingDisplayCacheRef.current?.samples.byteLength ?? 0) + (recordingDisplayCacheRef.current?.summaries.byteLength ?? 0),
    processedEntries: processedWindowCacheRef.current.length + matlabWindowCacheRef.current.length + (matlabTileCacheRef.current?.size ?? 0)
      + (recordingDisplayCacheRef.current?.samples.size ?? 0) + (recordingDisplayCacheRef.current?.summaries.size ?? 0),
    envelopeBytes: envelopeWindowCacheRef.current.reduce((sum, entry) => sum + entry.byteLength, 0)
      + recordingOverviewCacheRef.current.byteLength,
    envelopeEntries: envelopeWindowCacheRef.current.length + recordingOverviewCacheRef.current.size,
  }), []);

  const [meta, setMeta] = useState<RecordingMeta>(() => sourceMeta(demoSource));
  const [hasRecording, setHasRecording] = useState(false);
  const [primaryFile, setPrimaryFile] = useState<File | null>(null);
  const [uploadedFileInputs, setUploadedFileInputs] = useState<File[]>([]);
  const [companionBundle, setCompanionBundle] = useState<BidsCompanionBundle>(() => emptyBidsCompanionBundle());
  const [customTools, setCustomTools] = useState<NeurotraceCustomToolAsset[]>([]);
  const [labelLibrary, setLabelLibrary] = useState<LabelLibrary>(emptyLabelLibrary);
  const [sessionTabs, setSessionTabs] = useState<SessionTab[]>([
    { id: "initial-session", title: "Session 1", hasRecording: false, recoveryStatus: "saved", contentView: "recording" },
  ]);
  const [activeSessionId, setActiveSessionId] = useState("initial-session");
  const activeSessionContentView = sessionTabs.find((tab) => tab.id === activeSessionId)?.contentView ?? "recording";
  const [sessionKey, setSessionKey] = useState("blank-initial-session");
  const recordingType = useMemo(() => detectRecordingType({
    recordingPath: primaryFile ? relativeFilePath(primaryFile) : meta.name,
    metadata: companionBundle.metadata,
    channels: companionBundle.channels,
    channelLabels: meta.channelLabels,
  }), [companionBundle.channels, companionBundle.metadata, meta.channelLabels, meta.name, primaryFile]);
  const [viewStart, setViewStart] = useState(0);
  const [signalViewStart, setSignalViewStart] = useState(0);
  const [timebase, setTimebase] = useState(20);
  const [windowDraftUnit, setWindowDraftUnit] = useState<WindowTimeUnit>("s");
  const [windowDraftValue, setWindowDraftValue] = useState<string | null>(null);
  const windowAmountInputRef = useRef<HTMLInputElement>(null);
  const [gain, setGain] = useState(1);
  const [traceDisplayMode, setTraceDisplayMode] = useState<TraceDisplayMode>("clamped");
  const [montage, setMontage] = useState<MontageMode>("referential");
  const [filters, setFilters] = useState<DisplayFilterSettings>(DEFAULT_FILTERS);
  const [selectedChannels, setSelectedChannels] = useState<Set<number>>(() => new Set());
  const [focusedChannel, setFocusedChannel] = useState(0);
  const [spectrogramChannels, setSpectrogramChannels] = useState<number[]>([]);
  const [channelSelectionActive, setChannelSelectionActive] = useState(false);
  const clearChannelSelection = useCallback(() => {
    setSpectrogramChannels([]);
    setChannelSelectionActive(false);
  }, []);
  const [anatomicalGroups, setAnatomicalGroups] = useState(true);
  const [preparedDisplay, setDisplay] = useState<DisplayWindow>(EMPTY_DISPLAY);
  const channelGroupingMode = meta.format === "edf" || meta.format === "edf+" ? "name" : "matlab";
  const display = useMemo(() => anatomicalGroups ? orderGroupedDisplayRows(preparedDisplay, channelGroupingMode) : preparedDisplay,
    [anatomicalGroups, channelGroupingMode, preparedDisplay]);
  const spectrogramResultsRef = useRef(new Map<string, MatlabSpectrogramResult>());
  const [spectrogramState, setSpectrogramState] = useState<SpectrogramState | null>(null);
  const [waveformWidth, setWaveformWidth] = useState(1);
  const [channelViewportHeight, setChannelViewportHeight] = useState(245);
  const [playing, setPlaying] = useState(false);
  const [playbackBuffering, setPlaybackBuffering] = useState(false);
  const [playbackRequestRevision, setPlaybackRequestRevision] = useState(0);
  const [loadingSignal, setLoadingSignal] = useState(false);
  const signalLoadingVisible = loadingSignal && (!playing || playbackBuffering);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const recordingLabelsImportedRef = useRef(false);
  const [queueSearch, setQueueSearch] = useState("");
  const [queueLimit, setQueueLimit] = useState(100);
  const [annotationDragPreview, setAnnotationDragPreview] = useState<{ patches: Record<string, AnnotationDragPatch> } | null>(null);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [selectedAnnotationIds, setSelectedAnnotationIds] = useState<Set<string>>(() => new Set());
  const [annotationSelectionBox, setAnnotationSelectionBox] = useState<AnnotationSelectionBox | null>(null);
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);
  const [inspectionRange, setInspectionRange] = useState<InspectionBox | null>(null);
  const [inspectionDragging, setInspectionDragging] = useState(false);
  const [boxZoomActive, setBoxZoomActive] = useState(false);
  const [waveformVerticalViewport, setWaveformVerticalViewport] = useState<NormalizedVerticalViewport | null>(null);
  const [cursorTime, setCursorTime] = useState(0);
  const [spectrogramAnchor, setSpectrogramAnchor] = useState<number | null>(null);
  const displaySettingsKey = useMemo(() => JSON.stringify([
    meta.id, montage, filters.enabled ? filters : { enabled: false }, [...selectedChannels].sort((a, b) => a - b),
  ]), [meta.id, montage, filters, selectedChannels]);
  const displayReadoutReady = display.settingsKey === displaySettingsKey
    && (playing || display.playbackBuffer
      ? (!loadingSignal || playing) && playbackWindowReady(display, viewStart, timebase, meta.durationSec)
      : display.viewDuration === timebase && !loadingSignal && display.viewStart === signalViewStart);
  const cursorReadout = useMemo<CursorReadout>(() => !displayReadoutReady
    ? { kind: "unavailable", unit: display.units[focusedChannel] || "a.u.", reason: "no-data" }
    : readCursorReadout(display, focusedChannel, cursorTime), [cursorTime, display, focusedChannel, displayReadoutReady]);
  // Legacy snapshots retain this optional scalar, never a bucket average.
  const cursorAmplitude = cursorReadout.kind === "sample" ? cursorReadout.value : null;
  const [cursorLocked, setCursorLocked] = useState(false);
  const [activeTool, setActiveTool] = useState<"cursor" | "seizure">("cursor");
  const [markOnset, setMarkOnset] = useState<number | null>(null);
  const [snapMode, setSnapMode] = useState<SnapMode>("none");
  // Synchronizes the cursor and playback flag for navigation callbacks before paint.
  useLayoutEffect(() => {
    playbackStateRef.current = { timeSec: cursorTime, playing };
  }, [cursorTime, playing]);
  // Makes the prepared display available to the next playback tick.
  useLayoutEffect(() => { playbackDisplayRef.current = display; }, [display]);
  const [spectrogramOpen, setSpectrogramOpen] = useState(false);
  const [spectrogramToolsHost, setSpectrogramToolsHost] = useState<HTMLDivElement | null>(null);
  const [expandedChannels, setExpandedChannels] = useState(false);
  const [channelGroupGap, setChannelGroupGap] = useState<number | null>(null);
  const [channelFitRestore, setChannelFitRestore] = useState<ChannelLayoutView | null>(null);
  const channelGapResizeRef = useRef<{ startY: number; startGap: number } | null>(null);
  const [spectrogramFrequencyRange, setSpectrogramFrequencyRange] = useState<SpectrogramFrequencyRange>({ min: 0, max: 150 });
  const zoomViewRef = useRef<ZoomView>({ viewStart, timebase, gain, verticalViewport: waveformVerticalViewport, expandedChannels, channelGroupGap, channelFitRestore, anatomicalGroups, channelScrollTop: 0, frequencyRange: spectrogramFrequencyRange });
  // Records the current time, gain, and vertical view for zoom history.
  useLayoutEffect(() => {
    zoomViewRef.current = { viewStart, timebase, gain, verticalViewport: waveformVerticalViewport, expandedChannels, channelGroupGap, channelFitRestore, anatomicalGroups, channelScrollTop: channelScrollOffsetRef.current, frequencyRange: spectrogramFrequencyRange };
  }, [viewStart, timebase, gain, waveformVerticalViewport, expandedChannels, channelGroupGap, channelFitRestore, anatomicalGroups, spectrogramFrequencyRange]);
  // Restores saved vertical scroll after the requested waveform rows have mounted.
  useLayoutEffect(() => {
    const scrollTop = pendingZoomScrollRef.current;
    if (scrollTop === null || !waveformScrollRef.current) return;
    // Session restoration briefly has no rows; scrolling now would clamp the saved offset to zero.
    if (scrollTop > 0 && expandedChannels && !display.data.length) return;
    waveformScrollRef.current.scrollTop = scrollTop;
    channelScrollOffsetRef.current = waveformScrollRef.current.scrollTop;
    pendingZoomScrollRef.current = null;
  });
  const [paletteSearch, setPaletteSearch] = useState("");
  const [enabledEphysLabelIds, setEnabledEphysLabelIds] = useState<Set<string>>(() => new Set(["ictal"]));
  const [showEphysLabelPicker, setShowEphysLabelPicker] = useState(false);
  const [labelsVisible, setLabelsVisible] = useState(true);
  const [hiddenLabelTypes, setHiddenLabelTypes] = useState<ReadonlySet<string>>(() => new Set());
  const labelKeywords = queueSearch;
  const setLabelKeywords = setQueueSearch;
  const keywordFilterActive = eventKeywords(labelKeywords).length > 0;
  const matchesLabelKeywords = useMemo(() => createEventLabelMatcher(labelKeywords), [labelKeywords]);
  const [showLabelVisibilityFilter, setShowLabelVisibilityFilter] = useState(false);
  const [channelSearch, setChannelSearch] = useState("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [activeCandidate, setActiveCandidate] = useState(0);
  const displayAnnotations = useMemo(() => annotations.filter((item) => !hiddenLabelTypes.has(annotationLabelTypeKey(item))
    && matchesLabelKeywords([annotationLabel(item)?.name ?? item.labelId, annotationLabel(item, labelLibrary)?.name ?? item.labelId])), [annotations, hiddenLabelTypes, labelLibrary, matchesLabelKeywords]);
  const labelTypeOptions = useMemo(() => {
    const options = collectLabelTypes(annotations, candidates, LABELS);
    for (const label of labelLibrary.labels) {
      const key = `dictionary:${label.id}`;
      if (!options.some((option) => option.key === key)) options.push({ key, name: label.name, source: "annotation", count: 0 });
    }
    return options;
  }, [annotations, candidates, labelLibrary]);
  const hiddenLabelTypeCount = useMemo(() => labelTypeOptions.filter((option) => hiddenLabelTypes.has(option.key)).length, [hiddenLabelTypes, labelTypeOptions]);
  const [toast, setToast] = useState("Blank session ready — load a recording");
  const [uploadError, setUploadError] = useState<UploadErrorMessage | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [fileDragActive, setFileDragActive] = useState(false);
  const [verifyingSource, setVerifyingSource] = useState(false);
  const [dragGhost, setDragGhost] = useState<{ labelId: string; time: number } | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [helpTopic, setHelpTopic] = useState<TutorialTopic>("start");
  const [showSettings, setShowSettings] = useState(false);
  const [biasLocks, setBiasLocks] = useState(false);
  const [showChannels, setShowChannels] = useState(false);
  const [showLabelLibrary, setShowLabelLibrary] = useState(false);
  const [showSessionMap, setShowSessionMap] = useState(false);
  const [showSessionContextPicker, setShowSessionContextPicker] = useState(false);
  const [showAnnotationEditor, setShowAnnotationEditor] = useState(false);
  const [pendingLabel, setPendingLabel] = useState<{ name: string; add: (confidence: number) => void } | null>(null);
  const [queueDetailTarget, setQueueDetailTarget] = useState<{ kind: "annotation" | "candidate"; id: string } | null>(null);
  const [showImport, setShowImportOpen] = useState(false);
  const [importPickerKind, setImportPickerKind] = useState<"files" | "directory" | null>(null);
  const [stagedImportFiles, setStagedImportFiles] = useState<File[]>([]);
  const [portableReviewFile, setPortableReviewFile] = useState<File | null>(null);
  const [pendingAnnotationCsv, setPendingAnnotationCsv] = useState<{ name: string; data: ReturnType<typeof parseRecordingLabelsCsv> } | null>(null);
  const [folderPreparing, setFolderPreparing] = useState(false);
  const folderIndexAbortRef = useRef<AbortController | null>(null);
  const setShowImport = useCallback((open: boolean) => {
    setShowImportOpen(open);
    if (!open) {
      setImportPickerKind(null);
      setStagedImportFiles([]);
      setPortableReviewFile(null);
      setPendingAnnotationCsv(null);
    }
  }, []);
  const [stagedDirectoryPlan, setStagedDirectoryPlan] = useState<DirectoryImportPlan | null>(null);
  const [directoryCatalog, setDirectoryCatalog] = useState<DirectoryCatalog | null>(null);
  const [directoryCatalogs, setDirectoryCatalogs] = useState<DirectoryCatalog[]>([]);
  const [reviewerProfileId, setReviewerProfileId] = useState("");
  const [startBlindReview, setStartBlindReview] = useState(false);
  const [reviewAutosaveStatus, setReviewAutosaveStatus] = useState<"saving" | "saved" | "error">("saved");
  const reviewSavePromiseRef = useRef<Promise<void> | null>(null);
  const [reviewViewArrival, setReviewViewArrival] = useState<{ sessionId: string; view: Record<string, unknown> } | null>(null);
  const [showDirectorySessions, setShowDirectorySessions] = useState(false);
  const [directoryStatuses, setDirectoryStatuses] = useState<Record<string, DirectorySessionStatus>>({});
  const [queuedDirectoryOpen, setQueuedDirectoryOpen] = useState<DirectoryOpenRequest | null>(null);
  const [queueAcrossSessions, setQueueAcrossSessions] = useState(false);
  const [directoryEventProgress, setDirectoryEventProgress] = useState<string | null>(null);
  const directoryEventScanRef = useRef<AbortController | null>(null);
  const [directoryEventArrival, setDirectoryEventArrival] = useState<{ sessionId: string; event: DirectoryTimedEvent; incomplete?: number } | null>(null);
  const cancelDirectoryEventSearch = useCallback(() => {
    const controller = directoryEventScanRef.current;
    if (!controller) return;
    directoryEventScanRef.current = null;
    controller.abort();
    setDirectoryEventProgress(null);
  }, []);
  // Cancels the current directory event lookup when the recording or session changes.
  useEffect(() => cancelDirectoryEventSearch, [activeSessionId, cancelDirectoryEventSearch, sessionKey]);
  const directoryHeaders = useMemo(() => directoryTabHeaders(sessionTabs, directoryCatalogs), [sessionTabs, directoryCatalogs]);
  const activeReviewIdentity = directoryCatalogs.find((catalog) => catalog.id === sessionTabs.find((tab) => tab.id === activeSessionId)?.directoryId)?.review;
  // Reads the saved reviewer ID after the page mounts.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try { setReviewerProfileId(localStorage.getItem("neurotrace:reviewer-id") ?? ""); }
      catch { /* reviewer identity can still be entered for this visit */ }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  // Scrolls the active recording tab into view without changing the session order.
  useEffect(() => {
    document.querySelector<HTMLElement>(`[data-session-tab="${activeSessionId}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeSessionId, sessionTabs]);
  const [importChoice, setImportChoice] = useState<ImportChoice | null>(null);
  const [showProjectSave, setShowProjectSave] = useState(false);
  const [projectSaveBusy, setProjectSaveBusy] = useState(false);
  const [projectSaveError, setProjectSaveError] = useState("");
  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<WorkspaceTab>("labels");
  const [infoTab, setInfoTab] = useState<InfoTab>("files");
  const [labelsTab, setLabelsTab] = useState<LabelTab>("events");
  const [toolbarTools, setToolbarTools] = useState<ToolbarToolId[]>([]);
  const [layoutPreferencesReady, setLayoutPreferencesReady] = useState(false);
  // Restores sidebar and toolbar preferences after hydration.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const layout = normalizeWorkspaceLayout(JSON.parse(localStorage.getItem("neurotrace:workspace-layout") || "{}"));
        setSidebarTab(layout.sidebarTab); setInfoTab(layout.infoTab); setLabelsTab(layout.labelsTab); setToolbarTools(layout.toolbarTools);
      } catch { /* Defaults work when local preferences are unavailable. */ }
      setLayoutPreferencesReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  // Persists workspace layout only after reading the stored preferences.
  useEffect(() => {
    if (!layoutPreferencesReady) return;
    try { localStorage.setItem("neurotrace:workspace-layout", JSON.stringify({ sidebarTab, infoTab, labelsTab, toolbarTools })); }
    catch { /* Preference storage does not affect recording review. */ }
  }, [layoutPreferencesReady, sidebarTab, infoTab, labelsTab, toolbarTools]);
  const [bottomTracksOpen, setBottomTracksOpen] = useState(true);
  const [contextTrackHeightOverride, setContextTrackHeightOverride] = useState<number | null>(null);
  const [pendingDat, setPendingDat] = useState<File | null>(null);
  const [pendingLegacyMatFile, setPendingLegacyMatFile] = useState<File | null>(null);
  const [pendingLegacyMeta, setPendingLegacyMeta] = useState<LegacyMatMetadata | null>(null);
  const [pendingImportFiles, setPendingImportFiles] = useState<File[]>([]);
  const [selectedLegacyEventIndices, setSelectedLegacyEventIndices] = useState<Set<number>>(new Set());
  const [datMapping, setDatMapping] = useState<RawDatMapping>({ sampleRate: 0, channelCount: 0, physicalScale: "" });
  const [datChannelNamesText, setDatChannelNamesText] = useState("");
  const [legacyExportHints, setLegacyExportHints] = useState({ patientId: "", matPath: "", dataDirectory: "", datFile: "" });
  const [confirmCommit, setConfirmCommit] = useState<string[]>([]);
  const [commitAdvanceAfter, setCommitAdvanceAfter] = useState(false);
  const [reviewer, setReviewer] = useState("");
  const [sourceHash, setSourceHash] = useState("");
  const [rawSourceHash, setRawSourceHash] = useState("");
  const [olderReviews, setOlderReviews] = useState<BrowserReviewEntry[] | null>(null);
  const [olderReviewKey, setOlderReviewKey] = useState("");
  const [olderReviewError, setOlderReviewError] = useState("");
  const [sourceInterpretation, setSourceInterpretation] = useState<Record<string, unknown> | null>(null);
  const [recoveryStatus, setRecoveryStatus] = useState<"saved" | "error">("saved");
  const [controlBindings, setControlBindings] = useState<ControlBindings>(DEFAULT_CONTROLS);

  const clearWheelPanSettle = useCallback(() => {
    if (wheelPanSettleTimerRef.current !== null) {
      window.clearTimeout(wheelPanSettleTimerRef.current);
      wheelPanSettleTimerRef.current = null;
    }
  }, []);

  const commitViewStart = useCallback((nextStart: number) => {
    if (playbackPendingViewRef.current || displayAbortRef.current?.signal.aborted) {
      setPlaybackRequestRevision((value) => value + 1);
    }
    if (playbackPendingViewRef.current) displayAbortRef.current?.abort();
    playbackPendingViewRef.current = null;
    playbackBufferRangeRef.current = null;
    setPlaybackBuffering(false);
    clearWheelPanSettle();
    viewStartRef.current = nextStart;
    wheelPanTargetRef.current = nextStart;
    setViewStart(nextStart);
    // Centered playback can leave empty space before the recording starts.
    // Restoring that viewport must still request a valid source offset.
    setSignalViewStart(Math.max(0, nextStart));
  }, [clearWheelPanSettle]);

  const activeCandidateItem = candidates[activeCandidate] ?? null;
  const activeCandidateTime = activeCandidateItem?.time ?? null;
  const activeCandidateVisible = activeCandidateItem !== null && !hiddenLabelTypes.has(recordingLabelTypeKey(activeCandidateItem.label))
    && matchesLabelKeywords([activeCandidateItem.label]);
  const activeCandidateAnnotation = activeCandidateItem
    ? [...annotations].reverse().find((item) => item.candidateId === activeCandidateItem.id
      && item.labelId === "ictal"
      && (activeCandidateItem.status !== "reviewed" || item.status === "committed")) ?? null
    : null;
  const candidateDecisionLocked = activeCandidateItem
    ? ["reviewed", "skipped", "conflict"].includes(activeCandidateItem.status)
    : false;
  const pendingLegacyCandidateEvents = useMemo(() => (pendingLegacyMeta?.events ?? [])
    .map((event, sourceIndex) => ({ event, sourceIndex }))
    .filter(({ event }) => isLegacySeizureCandidate(event.label)), [pendingLegacyMeta]);
  const matlabAnatomicalLayout = meta.format === "raw-int16-le"
    || recordingType === "SEEG / iEEG"
    || recordingType === "Simultaneous scalp + iEEG";
  const anatomicalGroupsAvailable = channelGroupingMode === "name" ? meta.channelLabels.length > 0
    : meta.channelLabels.some((label) => matlabDisplayGroup(label) !== null);
  const legacyRawCountDisplay = meta.format === "raw-int16-le"
    && sourceInterpretation?.display_amplitude_mode === "legacy-raw-counts";
  const datPhysicalScaleValid = datMapping.physicalScale === ""
    || (Number.isFinite(datMapping.physicalScale) && datMapping.physicalScale > 0);
  const datChannelNames = useMemo(() => {
    try {
      const labels = parseRawDatChannelNames(datChannelNamesText);
      return { labels, error: labels.length && labels.length !== datMapping.channelCount
        ? `Enter exactly ${datMapping.channelCount} names in binary channel order; ${labels.length} supplied.` : "" };
    } catch (error) {
      return { labels: [], error: error instanceof Error ? error.message : "Invalid channel names." };
    }
  }, [datChannelNamesText, datMapping.channelCount]);
  const datLayout = pendingDat ? describeRawDatLayout(pendingDat.size, datMapping.channelCount, datMapping.sampleRate) : null;
  const channelRowLayout = useMemo(
    () => buildChannelRowLayout(display.labels, anatomicalGroups, channelGroupingMode, channelGroupGap, channelFitRestore !== null),
    [display.labels, anatomicalGroups, channelGroupingMode, channelGroupGap, channelFitRestore],
  );
  const channelGeometry = channelPlotGeometry(channelRowLayout, channelViewportHeight - CHANNEL_RAIL_HEADER_HEIGHT, expandedChannels, waveformVerticalViewport);
  const activeCandidateOnset = activeCandidateAnnotation?.start ?? markOnset;
  const activeCandidateOffset = activeCandidateAnnotation?.end ?? null;
  const selectedAnnotation = annotations.find((item) => item.id === selectedAnnotationId) ?? null;
  const selectedGeometry = selectedAnnotation ? annotationGeometry(selectedAnnotation) : null;
  const selectedCandidateDecisionLocked = Boolean(selectedAnnotation?.candidateId && selectedAnnotation.status === "committed");
  const instanceQueueEntries = useMemo(() => {
    const annotationEntries = annotations
      .filter((item) => item.track === "instance" || item.track === "windowed" || (item.track === "context" && annotationGeometry(item) !== "session"))
      .map((item) => ({
        kind: "annotation" as const,
        id: item.id,
        time: item.start,
        label: annotationLabel(item, labelLibrary)?.name ?? item.labelId,
        originalLabel: annotationLabel(item)?.name ?? item.labelId,
        visibilityKey: annotationLabelTypeKey(item),
        detail: item.recordingLabel ? "Recording label · imported" : item.track === "context" ? "Context event" : item.track === "windowed" ? "Window label" : "Instance label",
        status: item.status,
        confidence: Math.round(clamp(item.confidence, 0, 100)),
        locked: Boolean(item.candidateId && item.status === "committed"),
      }));
    const candidateEntries = candidates
      .map((item) => ({
        kind: "candidate" as const,
        id: item.id,
        time: item.time,
        label: labelLibrary.aliases.find((alias) => alias.key === recordingLabelTypeKey(item.label))?.alias || item.label,
        originalLabel: item.label,
        visibilityKey: recordingLabelTypeKey(item.label),
        detail: "File event",
        status: item.status,
        confidence: item.confidence,
        locked: ["reviewed", "skipped", "conflict"].includes(item.status),
      }));
    return [...annotationEntries, ...candidateEntries].sort((a, b) => a.time - b.time || a.label.localeCompare(b.label));
  }, [annotations, candidates, labelLibrary]);
  const filteredQueueEntries = useMemo(() => {
    return instanceQueueEntries.map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => !hiddenLabelTypes.has(entry.visibilityKey)
        && matchesLabelKeywords([entry.label, entry.originalLabel]));
  }, [hiddenLabelTypes, instanceQueueEntries, matchesLabelKeywords]);
  const activeQueueIndex = useMemo(() => {
    const selectedIndex = selectedAnnotationId
      ? instanceQueueEntries.findIndex((item) => item.kind === "annotation" && item.id === selectedAnnotationId)
      : -1;
    if (selectedIndex >= 0) return selectedIndex;
    const candidate = candidates[activeCandidate];
    const candidateIndex = candidate
      ? instanceQueueEntries.findIndex((item) => item.kind === "candidate" && item.id === candidate.id)
      : -1;
    return candidateIndex >= 0 ? candidateIndex : instanceQueueEntries.length ? 0 : -1;
  }, [activeCandidate, candidates, instanceQueueEntries, selectedAnnotationId]);
  const activeFilteredQueueIndex = filteredQueueEntries.findIndex(({ index }) => index === activeQueueIndex);
  const queueDetailEntry = queueDetailTarget
    ? instanceQueueEntries.find((item) => item.kind === queueDetailTarget.kind && item.id === queueDetailTarget.id) ?? null
    : null;
  const queueDetailAnnotation = queueDetailTarget?.kind === "annotation"
    ? annotations.find((item) => item.id === queueDetailTarget.id) ?? null
    : null;
  const queueDetailCandidate = queueDetailTarget?.kind === "candidate"
    ? candidates.find((item) => item.id === queueDetailTarget.id) ?? null
    : null;
  const queueDetailLabel = queueDetailAnnotation ? annotationLabel(queueDetailAnnotation, labelLibrary) : null;
  const reviewReady = hasRecording && !verifyingSource;

  /** Changes the hidden label types. */
  const changeHiddenLabelTypes = (hidden: Set<string>) => {
    if (hidden.size !== hiddenLabelTypes.size || [...hidden].some(key => !hiddenLabelTypes.has(key))) notifyTutorialAction("label-filter-changed");
    setHiddenLabelTypes(hidden);
    clearLabelFilterSelection();
  };
  /** Changes the label keywords. */
  const changeLabelKeywords = (keywords: string) => {
    if (keywords === labelKeywords) return;
    setLabelKeywords(keywords);
    notifyTutorialAction("label-filter-changed");
    clearLabelFilterSelection();
  };
  /** Clears the label filter selection. */
  const clearLabelFilterSelection = () => {
    setSelectedAnnotationId(null);
    setSelectedAnnotationIds(new Set());
    setAnnotationSelectionBox(null);
    setAnnotationDragPreview(null);
    annotationSelectionRef.current = null;
    setQueueLimit(100);
  };

  const cancelSourceVerification = useCallback(() => {
    const controller = sourceVerificationAbortRef.current;
    if (!controller) return;
    controller.abort(new DOMException("Recording load canceled", "AbortError"));
    setToast("Canceling recording load…");
  }, []);

  // Keeps the latest annotations available to asynchronous imports and review saves.
  useLayoutEffect(() => {
    annotationsRef.current = annotations;
  }, [annotations]);

  // Updates the refs used to read the event queue and active candidate outside render.
  useLayoutEffect(() => {
    candidatesRef.current = candidates;
    activeCandidateIndexRef.current = activeCandidate;
  }, [activeCandidate, candidates]);

  // Updates the active session ref before pending asynchronous work can publish.
  useLayoutEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  // Restores validated keyboard bindings from browser storage.
  useEffect(() => {
    try {
      const savedControls = localStorage.getItem("neurotrace:controls");
      if (savedControls) {
        // Browser-local key bindings are external preferences restored once after hydration.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setControlBindings(normalizeControlBindings(JSON.parse(savedControls)));
      }
    } catch { /* local preferences are optional */ }
  }, []);

  // Restores the browser-local bias lock preference after hydration.
  useEffect(() => {
    try {
      // Restore this browser-local preference after hydration, not from a recording.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setBiasLocks(localStorage.getItem("neurotrace:bias-locks") === "true");
    } catch { /* local preferences are optional */ }
  }, []);

  /** Changes the bias locks. */
  const changeBiasLocks = (enabled: boolean) => {
    setBiasLocks(enabled);
    try {
      localStorage.setItem("neurotrace:bias-locks", String(enabled));
    } catch { /* the toggle still works when browser storage is unavailable */ }
  };

  // Persists the current keyboard bindings if browser storage is available.
  useEffect(() => {
    try {
      localStorage.setItem("neurotrace:controls", JSON.stringify(controlBindings));
    } catch { /* local preferences are optional */ }
  }, [controlBindings]);

  const openDirectoryCatalog = useCallback((id: string) => {
    if (importBusyRef.current || queuedDirectoryOpenRef.current) return;
    const catalog = directoryCatalogs.find((entry) => entry.id === id);
    const workspace = directoryCatalogWorkspacesRef.current.get(id);
    if (!catalog || !workspace) return;
    directoryCatalogIdRef.current = id;
    directorySessionTabsRef.current = workspace.sessions;
    setDirectoryCatalog(catalog);
    setDirectoryStatuses(workspace.statuses);
    setShowImport(false);
    setShowDirectorySessions(true);
  }, [directoryCatalogs, setShowImport]);

  /** Clears the directory catalog. */
  const clearDirectoryCatalog = () => {
    if (importBusyRef.current || queuedDirectoryOpenRef.current) return;
    const id = directoryCatalogIdRef.current;
    if (!id) return;
    directoryCatalogWorkspacesRef.current.delete(id);
    directoryCatalogIdRef.current = null;
    directorySessionTabsRef.current = new Map();
    if (directoryConfirmationRef.current?.catalogId === id) directoryConfirmationRef.current = null;
    setDirectoryCatalogs((current) => current.filter((catalog) => catalog.id !== id));
    setSessionTabs((current) => current.map((tab) => tab.directoryId === id ? { ...tab, directoryId: undefined, directoryRecordingId: undefined } : tab));
    setDirectoryCatalog(null);
    setDirectoryStatuses({});
    setShowDirectorySessions(false);
    setToast("Directory list removed; open sessions and files on disk are unchanged");
  };

  // Closing or replacing an old directory's tab must also update its retained
  // catalog, even when a different directory is currently selected.
  const detachDirectorySession = useCallback((sessionId: string, nextFile?: File) => {
    let removed = false;
    let retained = false;
    for (const [catalogId, workspace] of directoryCatalogWorkspacesRef.current) {
      const removedIds: string[] = [];
      for (const [recordingId, entry] of workspace.sessions) {
        if (entry.sessionId !== sessionId) continue;
        if (nextFile && entry.files.includes(nextFile)) {
          retained = true;
          continue;
        }
        workspace.sessions.delete(recordingId);
        removedIds.push(recordingId);
      }
      if (!removedIds.length) continue;
      removed = true;
      const statuses = { ...workspace.statuses };
      removedIds.forEach((id) => { delete statuses[id]; });
      directoryCatalogWorkspacesRef.current.set(catalogId, { ...workspace, statuses });
      if (directoryCatalogIdRef.current === catalogId) setDirectoryStatuses(statuses);
    }
    if (removed && !retained) {
      setSessionTabs((current) => groupDirectorySessionTabs(current.map((tab) => tab.id === sessionId
        ? { ...tab, directoryId: undefined, directoryRecordingId: undefined } : tab)));
    }
  }, []);

  const storeActiveSession = useCallback(() => {
    const snapshot: SessionWorkspaceSnapshot = {
      hasRecording,
      source: sourceRef.current,
      primaryFile,
      uploadedFileInputs,
      companionBundle,
      customTools,
      labelLibrary,
      meta,
      sessionKey,
      reviewer,
      viewStart,
      timebase,
      gain,
      traceDisplayMode,
      montage,
      filters: { ...filters },
      selectedChannels: [...selectedChannels],
      focusedChannel,
      spectrogramChannels,
      annotations: annotationsRef.current,
      recordingLabelsImported: recordingLabelsImportedRef.current,
      selectedAnnotationId,
      selection,
      cursorTime,
      cursorAmplitude,
      cursorLocked,
      snapMode,
      spectrogramOpen,
      expandedChannels,
      channelGroupGap,
      channelFitRestore,
      anatomicalGroups,
      waveformVerticalViewport,
      channelScrollTop: pendingZoomScrollRef.current ?? waveformScrollRef.current?.scrollTop ?? channelScrollOffsetRef.current,
      spectrogramFrequencyRange,
      candidates: candidatesRef.current,
      activeCandidate,
      sourceHash,
      rawSourceHash,
      sourceInterpretation,
      recoveryStatus,
      undo: undoRef.current,
      redo: redoRef.current,
    };
    if (snapshot.hasRecording && !sourceVerificationRef.current && !reviewViewArrival) {
      const tab = sessionTabs.find((tab) => tab.id === activeSessionId);
      const group = tab?.directoryId ?? snapshot.sessionKey;
      const csvRows = matlabAnnotationRows({
        ...snapshot, sourcePath: snapshot.primaryFile ? relativeFilePath(snapshot.primaryFile) : undefined,
      });
      matlabCsvCacheRef.current.update(snapshot.sessionKey, group, csvRows);
      const folder = tab?.directoryId ? directoryCatalogWorkspacesRef.current.get(tab.directoryId) : undefined;
      const managed = folder?.review;
      const reviewData = {
        version: 2,
        annotations: snapshot.annotations,
        recordingLabelsImported: snapshot.recordingLabelsImported,
        candidates: snapshot.candidates,
        activeCandidate: snapshot.activeCandidate,
        reviewer: managed?.reviewerId ?? snapshot.reviewer,
        matlabExportIdentity: matlabExportIdentityFromInterpretation(snapshot.sourceInterpretation),
        sourceInterpretation: snapshot.sourceInterpretation,
        savedAt: new Date().toISOString(),
      };
      if (managed && tab?.directoryRecordingId) {
        const prior = managed.recordings[tab.directoryRecordingId];
        const completed = snapshot.candidates.some((candidate) => candidate.status === "reviewed" || candidate.status === "skipped")
          || snapshot.annotations.some((item) => item.status === "committed" && item.origin !== "imported");
        managed.recordings[tab.directoryRecordingId] = {
          visitedAt: prior?.visitedAt ?? reviewData.savedAt,
          completedAt: prior?.completedAt ?? (completed ? reviewData.savedAt : undefined),
          review: reviewData, csvRows,
          view: {
            viewStart: snapshot.viewStart, timebase, gain, montage, filters, traceDisplayMode,
            cursor: { time: cursorTime, locked: cursorLocked }, selectedChannels: snapshot.selectedChannels,
            focusedChannel, channelSelectionActive, selectedAnnotationId, selection, snapMode, spectrogramOpen, spectrogramChannels, spectrogramAnchor,
            anatomicalGroups, expandedChannels, channelGroupGap, channelFitRestore: snapshot.channelFitRestore, channelScrollTop: snapshot.channelScrollTop,
            waveformVerticalViewport, spectrogramFrequencyRange,
          },
        };
        managed.position = tab.directoryRecordingId;
        managed.updatedAt = reviewData.savedAt;
        managed.library = labelLibrary;
        managed.customTools = customTools;
        managed.settings = {
          folderName: primaryFile?.webkitRelativePath?.split("/")[0] || meta.name,
          controlBindings, hiddenLabelTypes: [...hiddenLabelTypes], labelKeywords, labelsVisible,
          queueAcrossSessions, enabledEphysLabelIds: [...enabledEphysLabelIds], leftPanelOpen, sidebarTab, infoTab, labelsTab, toolbarTools, bottomTracksOpen,
        };
        setReviewAutosaveStatus("saving");
        const task = persistReviewWorkspace(managed);
        reviewSavePromiseRef.current = task;
        void task.then(
          () => { if (reviewSavePromiseRef.current === task) setReviewAutosaveStatus("saved"); },
          () => { if (reviewSavePromiseRef.current === task) setReviewAutosaveStatus("error"); },
        );
      } else {
        try {
          localStorage.setItem(`neurotrace:draft:${snapshot.sessionKey}`, JSON.stringify(snapshot.annotations));
          localStorage.setItem(`neurotrace:project:${snapshot.sessionKey}`, JSON.stringify(reviewData));
          snapshot.recoveryStatus = "saved";
          const workspace = tab?.directoryId && directoryCatalogWorkspacesRef.current.get(tab.directoryId);
          if (workspace && tab?.directoryRecordingId && snapshot.recordingLabelsImported) {
            workspace.eventRecovery ??= new Map();
            workspace.eventRecovery.set(tab.directoryRecordingId, {
              key: snapshot.sessionKey, duration: snapshot.meta.durationSec, channelCount: snapshot.meta.channelCount,
            });
          }
        } catch {
          snapshot.recoveryStatus = "error";
        }
      }
    }
    sessionSnapshotsRef.current.set(activeSessionId, snapshot);
    setSessionTabs((current) => current.map((tab) => tab.id === activeSessionId
      ? { ...tab, hasRecording: snapshot.hasRecording, recoveryStatus: snapshot.recoveryStatus }
      : tab));
  }, [activeCandidate, activeSessionId, anatomicalGroups, bottomTracksOpen, channelSelectionActive, companionBundle, controlBindings, cursorAmplitude, cursorLocked, cursorTime, customTools, queueAcrossSessions, enabledEphysLabelIds, expandedChannels, channelGroupGap, channelFitRestore, filters, focusedChannel, gain, hasRecording, hiddenLabelTypes, labelKeywords, labelLibrary, labelsVisible, leftPanelOpen, meta, montage, primaryFile, rawSourceHash, recoveryStatus, reviewer, reviewViewArrival, sidebarTab, infoTab, labelsTab, toolbarTools, selectedAnnotationId, selectedChannels, selection, sessionKey, sessionTabs, snapMode, sourceHash, sourceInterpretation, spectrogramAnchor, spectrogramChannels, spectrogramOpen, spectrogramFrequencyRange, timebase, traceDisplayMode, uploadedFileInputs, viewStart, waveformVerticalViewport]);

  // Keeps page-exit saves pointed at the current session snapshot callback.
  useLayoutEffect(() => {
    flushSessionRef.current = storeActiveSession;
  }, [storeActiveSession]);

  // Flushes the review state on page exit or when the document becomes hidden.
  useEffect(() => {
    /** Flushes the active session through its current save callback. */
    const flush = () => flushSessionRef.current();
    window.addEventListener("pagehide", flush);
    /** Handles the visibility. */
    const onVisibility = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // Debounces review draft saves until loading, playback, and view restoration stop.
  useEffect(() => {
    if (!activeReviewIdentity || !hasRecording || verifyingSource || importBusy || reviewViewArrival || playing) return;
    const timer = window.setTimeout(() => flushSessionRef.current(), 650);
    return () => window.clearTimeout(timer);
  }, [activeReviewIdentity, activeCandidate, annotations, anatomicalGroups, bottomTracksOpen, candidates, channelSelectionActive, controlBindings, cursorLocked, cursorTime,
    customTools, queueAcrossSessions, enabledEphysLabelIds, expandedChannels, channelGroupGap, channelFitRestore, filters, focusedChannel, gain, hasRecording, hiddenLabelTypes, importBusy,
    labelKeywords, labelLibrary, labelsVisible, leftPanelOpen, montage, playing, reviewViewArrival, sidebarTab, infoTab, labelsTab, toolbarTools, selectedAnnotationId, selectedChannels,
    selection, sessionKey, snapMode, sourceInterpretation, spectrogramAnchor, spectrogramChannels, spectrogramFrequencyRange, spectrogramOpen, timebase,
    traceDisplayMode, verifyingSource, viewStart, waveformVerticalViewport]);

  // Saves periodic review checkpoints while playback moves through the recording.
  useEffect(() => {
    if (!activeReviewIdentity || !playing) return;
    const timer = window.setInterval(() => flushSessionRef.current(), 5000);
    return () => window.clearInterval(timer);
  }, [activeReviewIdentity, playing]);

  // Aborts pending source verification and waveform work when the workspace unmounts.
  useEffect(() => () => {
    sourceVerificationAbortRef.current?.abort();
    displayAbortRef.current?.abort();
  }, []);

  const applySessionSnapshot = useCallback((snapshot: SessionWorkspaceSnapshot) => {
    if (wheelFrameRef.current !== null) window.cancelAnimationFrame(wheelFrameRef.current);
    if (zoomWheelFrameRef.current !== null) window.cancelAnimationFrame(zoomWheelFrameRef.current);
    if (channelScrollFrameRef.current !== null) window.cancelAnimationFrame(channelScrollFrameRef.current);
    if (cursorFrameRef.current !== null) window.cancelAnimationFrame(cursorFrameRef.current);
    if (dragFrameRef.current !== null) window.cancelAnimationFrame(dragFrameRef.current);
    wheelFrameRef.current = null;
    zoomWheelFrameRef.current = null;
    channelScrollFrameRef.current = null;
    cursorFrameRef.current = null;
    dragFrameRef.current = null;
    wheelDeltaRef.current = 0;
    zoomWheelDeltaRef.current = 0;
    channelScrollOffsetRef.current = 0;
    pointerRef.current = null;
    pendingCursorRef.current = null;
    contextResizeRef.current = null;
    channelGapResizeRef.current = null;
    pendingEdfReviewNavigationRef.current = null;
    sourceRef.current = snapshot.source;
    setActiveRecordingOverview(recordingOverviewCacheRef.current.get(snapshot.source));
    setHasRecording(snapshot.hasRecording);
    setPrimaryFile(snapshot.primaryFile);
    setUploadedFileInputs(snapshot.uploadedFileInputs);
    setCompanionBundle(snapshot.companionBundle);
    setCustomTools(snapshot.customTools ?? []);
    setLabelLibrary(snapshot.labelLibrary ?? emptyLabelLibrary());
    setMeta(snapshot.meta);
    setSessionKey(snapshot.sessionKey);
    setReviewer(snapshot.reviewer);
    commitViewStart(snapshot.viewStart);
    setTimebase(snapshot.timebase);
    setWindowDraftUnit("s");
    setWindowDraftValue(null);
    setGain(normalizeDisplayGain(snapshot.gain));
    setTraceDisplayMode(snapshot.traceDisplayMode ?? "clamped");
    setMontage(snapshot.montage);
    setFilters({ ...snapshot.filters });
    setSelectedChannels(new Set(snapshot.selectedChannels));
    setFocusedChannel(snapshot.focusedChannel);
    setSpectrogramChannels(snapshot.spectrogramChannels ?? []);
    setChannelSelectionActive(false);
    setSpectrogramState(null);
    setSpectrogramAnchor(null);
    // Signal caches are global LRUs keyed by source. Retain them across tabs so
    // reopening a session does not discard its expensive full-session index.
    setDisplay(EMPTY_DISPLAY);
    setAnnotations(snapshot.annotations);
    recordingLabelsImportedRef.current = snapshot.recordingLabelsImported ?? false;
    setQueueLimit(100);
    setSelectedAnnotationId(snapshot.selectedAnnotationId);
    setSelectedAnnotationIds(snapshot.selectedAnnotationId ? new Set([snapshot.selectedAnnotationId]) : new Set());
    setSelection(snapshot.selection);
    setInspectionRange(null);
    setInspectionDragging(false);
    setWaveformVerticalViewport(snapshot.waveformVerticalViewport ?? null);
    pendingZoomScrollRef.current = snapshot.channelScrollTop ?? 0;
    setSpectrogramFrequencyRange(snapshot.spectrogramFrequencyRange ?? { min: 0, max: 150 });
    zoomGestureRef.current = {};
    setCursorTime(snapshot.cursorTime);
    setCursorLocked(snapshot.cursorLocked);
    setSnapMode(snapshot.snapMode);
    setSpectrogramOpen(snapshot.spectrogramOpen);
    setExpandedChannels(snapshot.expandedChannels ?? false);
    setChannelGroupGap(normalizeChannelGroupGap(snapshot.channelGroupGap));
    setChannelFitRestore(snapshot.channelFitRestore ?? null);
    setAnatomicalGroups(snapshot.anatomicalGroups ?? true);
    setCandidates(snapshot.candidates);
    setActiveCandidate(snapshot.activeCandidate);
    setSourceHash(snapshot.sourceHash);
    setRawSourceHash(snapshot.rawSourceHash);
    setSourceInterpretation(snapshot.sourceInterpretation);
    setRecoveryStatus(snapshot.recoveryStatus);
    setPlaying(false);
    setMarkOnset(null);
    setActiveTool("cursor");
    setDragGhost(null);
    setAnnotationDragPreview(null);
    setAnnotationSelectionBox(null);
    annotationSelectionRef.current = null;
    dragAnnotationRef.current = null;
    pendingAnnotationDragRef.current = null;
    setDirectoryEventArrival(null);
    setReviewViewArrival(null);
    setPendingDat(null);
    setPendingLegacyMatFile(null);
    setPendingLegacyMeta(null);
    setPendingImportFiles([]);
    setSelectedLegacyEventIndices(new Set());
    setDatMapping({ sampleRate: 0, channelCount: 0, physicalScale: "" });
    setDatChannelNamesText("");
    setLegacyExportHints({ patientId: "", matPath: "", dataDirectory: "", datFile: "" });
    setShowImport(false);
    setShowProjectSave(false);
    setProjectSaveBusy(false);
    setProjectSaveError("");
    setShowFilters(false);
    setConfirmCommit([]);
    setCommitAdvanceAfter(false);
    setImportChoice(null);
    setStagedDirectoryPlan(null);
    directoryConfirmationRef.current = null;
    pendingProjectImportRef.current = null;
    undoRef.current = snapshot.undo;
    redoRef.current = snapshot.redo;
  }, [commitViewStart, setShowImport]);

  const switchSession = useCallback((id: string, confirmedReview = false) => {
    if (importBusy || queuedDirectoryOpenRef.current || id === activeSessionId) return;
    const tab = sessionTabs.find((item) => item.id === id);
    const catalog = tab?.directoryId && directoryCatalogs.find((item) => item.id === tab.directoryId);
    const managed = catalog ? directoryCatalogWorkspacesRef.current.get(catalog.id)?.review : undefined;
    if (catalog && tab?.directoryRecordingId) {
      if (managed && !canOpenReviewRecording(managed, catalog.plan, tab.directoryRecordingId)) {
        setToast("Blind review blocks opening earlier recordings.");
        return;
      }
      const completedAt = managed?.recordings[tab.directoryRecordingId]?.completedAt;
      if (managed && completedAt && !confirmedReview && !window.confirm(
        `Reviewer ${managed.reviewerId} already reviewed this recording. Open it again?`,
      )) return;
    }
    storeActiveSession();
    const snapshot = sessionSnapshotsRef.current.get(id);
    if (!snapshot) return;
    setActiveSessionId(id);
    applySessionSnapshot(managed ? { ...snapshot, reviewer: managed.reviewerId, labelLibrary: managed.library, customTools: managed.customTools } : snapshot);
    setToast(snapshot.hasRecording ? "Session restored" : "Blank session ready — load a recording");
  }, [activeSessionId, applySessionSnapshot, directoryCatalogs, importBusy, sessionTabs, storeActiveSession]);

  const createBlankSession = useCallback(() => {
    if (importBusy || queuedDirectoryOpenRef.current) return;
    storeActiveSession();
    const id = makeId("session");
    const nextNumber = sessionTabs.length + 1;
    const snapshot = blankSessionSnapshot(demoSource, id);
    sessionSnapshotsRef.current.set(id, snapshot);
    setSessionTabs((current) => [...current, { id, title: `Session ${nextNumber}`, hasRecording: false, recoveryStatus: "saved", contentView: "recording" }]);
    setActiveSessionId(id);
    applySessionSnapshot(snapshot);
    setToast("Blank session ready — load a recording");
  }, [applySessionSnapshot, demoSource, importBusy, sessionTabs.length, storeActiveSession]);

  const closeSession = useCallback((id: string) => {
    if (importBusy || queuedDirectoryOpenRef.current) return;
    if (id === activeSessionId) {
      if (reviewViewArrival) return;
      storeActiveSession();
    }
    const closingSnapshot = sessionSnapshotsRef.current.get(id);
    if (closingSnapshot?.hasRecording && closingSnapshot.recoveryStatus === "error") {
      setToast("This session could not be saved locally — export it before closing the tab");
      return;
    }
    detachDirectorySession(id);
    const closingIndex = sessionTabs.findIndex((tab) => tab.id === id);
    let remaining = sessionTabs.filter((tab) => tab.id !== id);
    sessionSnapshotsRef.current.delete(id);
    /** Reports whether the operation can access. */
    const canAccess = (tab: SessionTab) => {
      const catalog = directoryCatalogs.find((item) => item.id === tab.directoryId);
      const review = catalog && directoryCatalogWorkspacesRef.current.get(catalog.id)?.review;
      if (!catalog || !review || !tab.directoryRecordingId) return true;
      return canOpenReviewRecording(review, catalog.plan, tab.directoryRecordingId) && !review.recordings[tab.directoryRecordingId]?.completedAt;
    };
    if (remaining.length === 0 || (id === activeSessionId && !remaining.some(canAccess))) {
      const replacementId = makeId("session");
      const replacementSnapshot = blankSessionSnapshot(demoSource, replacementId);
      sessionSnapshotsRef.current.set(replacementId, replacementSnapshot);
      remaining = [...remaining, { id: replacementId, title: "Session 1", hasRecording: false, recoveryStatus: "saved", contentView: "recording" }];
    }
    setSessionTabs(remaining);
    if (id !== activeSessionId) {
      setToast("Session tab closed; its local recovery remains available");
      return;
    }
    const target = remaining.slice(closingIndex).find(canAccess) ?? remaining.find(canAccess);
    const snapshot = target ? sessionSnapshotsRef.current.get(target.id) : undefined;
    if (!target || !snapshot) return;
    setActiveSessionId(target.id);
    applySessionSnapshot(snapshot);
    setToast(snapshot.hasRecording ? "Session restored" : "Blank session ready — load a recording");
  }, [activeSessionId, applySessionSnapshot, demoSource, detachDirectorySession, directoryCatalogs, importBusy, reviewViewArrival, sessionTabs, storeActiveSession]);

  const setViewStartSafe = useCallback((next: number | ((value: number) => number)) => {
    const value = typeof next === "function" ? next(viewStartRef.current) : next;
    commitViewStart(clamp(value, 0, Math.max(0, meta.durationSec - timebase)));
  }, [commitViewStart, meta.durationSec, timebase]);

  const previewViewStartSafe = useCallback((next: number | ((value: number) => number)) => {
    playbackBufferRangeRef.current = null;
    if (playbackPendingViewRef.current) {
      playbackPendingViewRef.current = null;
      displayAbortRef.current?.abort();
    }
    const value = typeof next === "function" ? next(viewStartRef.current) : next;
    const bounded = clamp(value, 0, Math.max(0, meta.durationSec - timebase));
    viewStartRef.current = bounded;
    wheelPanTargetRef.current = bounded;
    setViewStart(bounded);
    return bounded;
  }, [meta.durationSec, timebase]);

  const focusedSourceSampleRateCandidate = display.sourceSampleRates[focusedChannel]
    ?? meta.sampleRates[display.primarySourceIndices[focusedChannel] ?? -1]
    ?? primarySampleRate(meta);
  const focusedSourceSampleRate = Number.isFinite(focusedSourceSampleRateCandidate)
    && focusedSourceSampleRateCandidate > 0
      ? focusedSourceSampleRateCandidate
      : 1;
  const minimumRenderableWindow = Math.max(
    MIN_TIME_WINDOW_SECONDS,
    MIN_RENDERABLE_SAMPLE_COUNT / Math.max(Number.EPSILON, focusedSourceSampleRate),
  );

  const readZoomView = useCallback((): ZoomView => ({
    ...zoomViewRef.current,
    viewStart: viewStartRef.current,
    channelScrollTop: pendingZoomScrollRef.current ?? waveformScrollRef.current?.scrollTop ?? channelScrollOffsetRef.current,
  }), []);

  const cancelPendingViewFrames = useCallback(() => {
    // A queued wheel frame must not reapply a zoom after undo or redo restores the view.
    if (zoomWheelFrameRef.current !== null) window.cancelAnimationFrame(zoomWheelFrameRef.current);
    if (wheelFrameRef.current !== null) window.cancelAnimationFrame(wheelFrameRef.current);
    if (channelScrollFrameRef.current !== null) window.cancelAnimationFrame(channelScrollFrameRef.current);
    zoomWheelFrameRef.current = null;
    wheelFrameRef.current = null;
    channelScrollFrameRef.current = null;
    zoomWheelDeltaRef.current = 0;
    wheelDeltaRef.current = 0;
    pointerRef.current = null;
    if (cursorFrameRef.current !== null) window.cancelAnimationFrame(cursorFrameRef.current);
    cursorFrameRef.current = null;
    pendingCursorRef.current = null;
  }, []);

  const applyZoomView = useCallback((view: ZoomView) => {
    view = { ...view, gain: normalizeDisplayGain(view.gain) };
    if (Boolean(view.anatomicalGroups) !== anatomicalGroups) {
      const nextDisplay = view.anatomicalGroups ? orderGroupedDisplayRows(preparedDisplay, channelGroupingMode) : preparedDisplay;
      const nextFocus = remapDisplayFocus(display, nextDisplay, focusedChannel);
      setFocusedChannel(Math.max(0, nextFocus));
      if (nextFocus < 0) setChannelSelectionActive(false);
      setAnatomicalGroups(Boolean(view.anatomicalGroups));
    }
    cancelPendingViewFrames();
    if (view.timebase !== zoomViewRef.current.timebase) setWindowDraftValue(null);
    zoomViewRef.current = view;
    commitViewStart(view.viewStart);
    setTimebase(view.timebase);
    setGain(view.gain);
    setWaveformVerticalViewport(view.verticalViewport);
    setExpandedChannels(view.expandedChannels);
    setChannelGroupGap(view.channelGroupGap ?? null);
    setChannelFitRestore(view.channelFitRestore ?? null);
    pendingZoomScrollRef.current = view.channelScrollTop;
    setSpectrogramFrequencyRange(view.frequencyRange);
    setInspectionRange(null);
    setInspectionDragging(false);
  }, [anatomicalGroups, cancelPendingViewFrames, channelGroupingMode, commitViewStart, display, focusedChannel, preparedDisplay]);

  const changeZoomView = useCallback((patch: Partial<ZoomView>, group?: string, boxAction?: ZoomHistoryEntry["boxAction"]) => {
    if (!hasRecording) return;
    const before = readZoomView();
    const after = { ...before, ...patch };
    after.gain = normalizeDisplayGain(after.gain, before.gain);
    if (recordZoomChange(undoRef.current, redoRef.current, before, after, zoomGestureRef.current, group, undefined, boxAction)) applyZoomView(after);
  }, [applyZoomView, hasRecording, readZoomView]);

  const restorePreviousWaveformZoom = useCallback(() => {
    if (activeTool === "seizure") return;
    const previous = previousWaveformBoxView(undoRef.current);
    if (!previous) return;
    setPlaying(false);
    const { viewStart, timebase, verticalViewport, channelScrollTop, expandedChannels, channelGroupGap, channelFitRestore } = previous;
    changeZoomView({ viewStart, timebase, verticalViewport, channelScrollTop, expandedChannels, channelGroupGap, channelFitRestore }, undefined, "out");
    setToast("Previous waveform zoom restored");
  }, [activeTool, changeZoomView]);

  /** Commits the gain input. */
  const commitGainInput = (input: HTMLInputElement) => {
    // Commit once on blur, leaving partial decimal typing and native text undo alone.
    const next = input.value.trim() ? normalizeDisplayGain(Number(input.value), gain) : gain;
    input.value = String(next);
    changeZoomView({ gain: next });
  };

  const setTimeWindow = useCallback((requested: number, anchorTime?: number, group?: string) => {
    const current = readZoomView();
    const maximumWindow = Math.max(Number.EPSILON, meta.durationSec);
    const next = clamp(requested, Math.min(minimumRenderableWindow, maximumWindow), maximumWindow);
    const anchor = clamp(anchorTime ?? current.viewStart + current.timebase / 2, current.viewStart, current.viewStart + current.timebase);
    const anchorRatio = current.timebase > 0 ? (anchor - current.viewStart) / current.timebase : 0.5;
    changeZoomView({ viewStart: clamp(anchor - anchorRatio * next, 0, Math.max(0, meta.durationSec - next)), timebase: next }, group);
  }, [changeZoomView, meta.durationSec, minimumRenderableWindow, readZoomView]);

  const zoomToTimeRange = useCallback((start: number, end: number, otherAxes: Partial<ZoomView> = {}, boxAction?: ZoomHistoryEntry["boxAction"]) => {
    const rangeStart = clamp(Math.min(start, end), 0, meta.durationSec);
    const rangeEnd = clamp(Math.max(start, end), rangeStart, meta.durationSec);
    const selectedDuration = rangeEnd - rangeStart;
    const maximumWindow = Math.max(Number.EPSILON, meta.durationSec);
    const nextDuration = clamp(
      quantizeWindowZoom(selectedDuration),
      Math.min(minimumRenderableWindow, maximumWindow),
      maximumWindow,
    );
    const center = (rangeStart + rangeEnd) / 2;
    changeZoomView({ ...otherAxes, viewStart: clamp(center - nextDuration / 2, 0, Math.max(0, meta.durationSec - nextDuration)), timebase: nextDuration }, undefined, boxAction);
  }, [changeZoomView, meta.durationSec, minimumRenderableWindow]);

  const zoomTimeWindow = useCallback((direction: "in" | "out", anchorTime?: number) => {
    setTimeWindow(timebase + (direction === "in" ? -WINDOW_ZOOM_STEP_SECONDS : WINDOW_ZOOM_STEP_SECONDS), anchorTime);
    notifyTutorialAction("waveform-zoomed");
  }, [setTimeWindow, timebase]);

  const windowPresentation = windowAmountPresentation(timebase, windowDraftUnit);
  const windowDisplayUnit = windowDraftValue === null ? windowPresentation.unit : windowDraftUnit;
  const windowDraftDisplayValue = windowDraftValue ?? windowPresentation.amount;
  /** Updates the time-window input from the current view duration. */
  const syncWindowDraft = (cycleUnit = false) => {
    if (!hasRecording) return;
    const numericValue = parseWindowAmount(windowDraftDisplayValue);
    if (numericValue === null) {
      setWindowDraftValue(null);
      setToast("Enter a positive window amount up to 999.9");
      return;
    }
    const maximumWindow = Math.max(Number.EPSILON, meta.durationSec);
    const minimumWindow = Math.min(minimumRenderableWindow, maximumWindow);
    // A unit change only rounds the readout; retain the exact current duration.
    // Pending edits still describe an amount in the old unit and must be applied there.
    const nextWindow = cycleUnit && windowDraftValue === null
      ? timebase
      : clamp(numericValue * WINDOW_UNIT_SECONDS[windowDisplayUnit], minimumWindow, maximumWindow);
    let unit = windowDisplayUnit;
    if (cycleUnit) {
      const index = WINDOW_TIME_UNITS.indexOf(windowDisplayUnit);
      const nextUnits = [...WINDOW_TIME_UNITS.slice(index + 1), ...WINDOW_TIME_UNITS.slice(0, index)];
      // Skip units that would round this duration to zero or overflow the field.
      unit = nextUnits.find(candidate => windowAmountPresentation(nextWindow, candidate).unit === candidate) ?? unit;
    }
    if (!cycleUnit || windowDraftValue !== null) setTimeWindow(nextWindow);
    setWindowDraftUnit(unit);
    setWindowDraftValue(null);
    const applied = windowAmountPresentation(nextWindow, unit);
    setToast(`Window ${cycleUnit ? "shown as" : "set to"} ${applied.amount} ${WINDOW_UNIT_LABELS[applied.unit]}`);
    notifyTutorialAction("window-applied");
  };
  /** Changes the displayed time unit while retaining the current duration. */
  const cycleWindowDraftUnit = () => syncWindowDraft(true);

  const commitMutation = useCallback((mutator: (current: Annotation[]) => Annotation[]) => {
    if (sourceVerificationRef.current) {
      setToast("The recording is still opening");
      return;
    }
    const current = annotationsRef.current;
    undoRef.current.push({
      annotations: current,
      candidates: candidatesRef.current,
      activeCandidate: activeCandidateIndexRef.current,
    });
    if (undoRef.current.length > 100) undoRef.current.shift();
    redoRef.current = [];
    const next = mutator(current);
    annotationsRef.current = next;
    setAnnotations(next);
  }, []);

  const undo = useCallback(() => {
    cancelPendingViewFrames();
    zoomGestureRef.current = {};
    const previous = undoRef.current.pop();
    if (!previous) {
      setToast("Nothing to undo");
      return;
    }
    if (previous.kind === "zoom") {
      redoRef.current.push(previous);
      setPlaying(false);
      applyZoomView(previous.before);
      setToast("Zoom undone");
      return;
    }
    redoRef.current.push({
      annotations: annotationsRef.current,
      candidates: candidatesRef.current,
      activeCandidate: activeCandidateIndexRef.current,
    });
    annotationsRef.current = previous.annotations;
    candidatesRef.current = previous.candidates;
    activeCandidateIndexRef.current = previous.activeCandidate;
    setAnnotations(previous.annotations);
    setCandidates(previous.candidates);
    setActiveCandidate(previous.activeCandidate);
    setSelectedAnnotationId(null);
    setSelectedAnnotationIds(new Set());
    setToast("Last annotation change undone");
  }, [applyZoomView, cancelPendingViewFrames]);

  const redo = useCallback(() => {
    cancelPendingViewFrames();
    zoomGestureRef.current = {};
    const next = redoRef.current.pop();
    if (!next) {
      setToast("Nothing to redo");
      return;
    }
    if (next.kind === "zoom") {
      undoRef.current.push(next);
      setPlaying(false);
      applyZoomView(next.after);
      setToast("Zoom restored");
      return;
    }
    undoRef.current.push({
      annotations: annotationsRef.current,
      candidates: candidatesRef.current,
      activeCandidate: activeCandidateIndexRef.current,
    });
    annotationsRef.current = next.annotations;
    candidatesRef.current = next.candidates;
    activeCandidateIndexRef.current = next.activeCandidate;
    setAnnotations(next.annotations);
    setCandidates(next.candidates);
    setActiveCandidate(next.activeCandidate);
    setSelectedAnnotationId(null);
    setSelectedAnnotationIds(new Set());
    setToast("Annotation change restored");
  }, [applyZoomView, cancelPendingViewFrames]);

  const addAnnotation = useCallback((
    label: LabelDefinition,
    time: number,
    explicitEnd?: number,
    intent: PlacementIntent = "native",
    targetRow = focusedChannel,
  ) => {
    if (!hasRecording) {
      setToast("Load a recording before placing labels");
      return;
    }
    if (sourceVerificationRef.current) {
      setToast("The recording is still opening");
      return;
    }
    const samplingRate = sourceRateForDisplayRow(display, meta, targetRow);
    const geometry: Geometry = intent === "instance" || intent === "context-instance"
      ? "point"
      : intent === "windowed" || intent === "context-window"
        ? "interval"
        : label.geometry;
    const track: TrackId = intent === "context-instance" || intent === "context-window"
      ? "context"
      : intent === "instance"
        ? "instance"
        : intent === "windowed"
          ? "windowed"
          : label.track;
    const snapOrigin = sampleSnapOrigin(display, samplingRate);
    let start = clamp(snapTime(Math.min(time, explicitEnd ?? time), snapMode, samplingRate, false, snapOrigin), 0, meta.durationSec);
    let end = geometry === "point" ? start : explicitEnd ?? start + label.defaultDuration;
    end = clamp(snapTime(Math.max(end, start), snapMode, samplingRate, false, snapOrigin), start, meta.durationSec);
    if (geometry === "window") {
      const windowStart = Math.floor(start / 30) * 30;
      end = Math.min(meta.durationSec, windowStart + 30);
      time = windowStart;
    } else if (geometry === "session") {
      start = 0;
      end = meta.durationSec;
      time = 0;
    }
    const sourceIndices = display.sourceIndices[targetRow] ?? [];
    const primarySourceIndex = display.primarySourceIndices[targetRow];
    if (label.id === "spikes" && (primarySourceIndex === undefined || primarySourceIndex < 0 || sourceIndices.length === 0)) {
      setToast("Choose a visible source channel before placing an epileptiform spike");
      return;
    }
    const activeSourceCandidate = candidates[activeCandidate];
    const candidateMatches = label.id === "ictal"
      && geometry !== "session"
      && activeSourceCandidate
      && ["active", "queued"].includes(activeSourceCandidate.status)
      && (activeTool === "seizure"
        || (explicitEnd !== undefined
          ? activeSourceCandidate.time >= start && activeSourceCandidate.time <= end
          : Math.abs(activeSourceCandidate.time - start) <= 1));
    const labelSource = sourceRef.current;
    /** Adds the supplied entry to the current collection. */
    const add = (confidence: number) => {
      if (sourceRef.current !== labelSource || sourceVerificationRef.current) return;
      const now = new Date().toISOString();
      const next = normalizeAnnotationGeometry({
        id: makeId("ann"),
        labelId: label.id,
        start: geometry === "window" || geometry === "session" ? time : start,
        end,
        track,
        geometry,
        channels: label.id === "spikes" ? [...sourceIndices] : [],
        confidence,
        reliability: "gray",
        origin: "manual",
        sourceTimeOffsetSec: display.timingConvention === "matlab-window" && (geometry === "point" || geometry === "interval")
          ? snapOrigin - Math.floor(display.viewStart * samplingRate) / samplingRate : 0,
        timingSampleRateHz: samplingRate,
        reviewer,
        notes: "",
        status: "draft",
        dictionaryLabel: label.dictionaryLabel,
        candidateId: candidateMatches ? activeSourceCandidate.id : undefined,
        channelScope: label.id === "spikes" && primarySourceIndex !== undefined ? {
          displayLabel: display.labels[targetRow] ?? `Display row ${targetRow + 1}`,
          montage,
          primarySourceIndex,
          sourceIndices: [...sourceIndices],
          sourceLabels: sourceIndices.map((index) => meta.channelLabels[index] ?? `Ch ${index + 1}`),
        } : undefined,
        revision: 1,
        createdAt: now,
        updatedAt: now,
      }, meta.durationSec);
      const sleepOverlapCount = label.category === "Sleep stage" && track === "windowed" && geometry !== "point"
        ? annotationsRef.current.filter((item) => {
          const existing = LABEL_BY_ID.get(item.labelId);
          return existing?.category === "Sleep stage"
            && item.track === "windowed"
            && annotationGeometry(item) !== "point"
            && annotationOverlapsWindow(item, next.start, next.end);
        }).length
        : 0;
      commitMutation((current) => {
        const currentWithoutPreviousCandidateDraft = candidateMatches
          ? current.filter((item) => !(item.candidateId === activeSourceCandidate.id && item.labelId === "ictal" && item.status === "draft"))
          : current;
        if (!sleepOverlapCount) return [...currentWithoutPreviousCandidateDraft, next];
        const adjusted = currentWithoutPreviousCandidateDraft.flatMap((item) => {
          const existing = LABEL_BY_ID.get(item.labelId);
          if (existing?.category !== "Sleep stage"
            || item.track !== "windowed"
            || annotationGeometry(item) === "point"
            || !annotationOverlapsWindow(item, next.start, next.end)) return [item];
          const pieces: Annotation[] = [];
          const changedAt = new Date().toISOString();
          if (item.start < next.start) pieces.push(normalizeAnnotationGeometry({
            ...item,
            end: next.start,
            geometry: "interval",
            status: "draft",
            revision: item.revision + 1,
            updatedAt: changedAt,
          }, meta.durationSec));
          if (item.end > next.end) pieces.push(normalizeAnnotationGeometry({
            ...item,
            id: makeId("ann"),
            start: next.end,
            geometry: "interval",
            status: "draft",
            candidateId: undefined,
            revision: item.revision + 1,
            createdAt: changedAt,
            updatedAt: changedAt,
          }, meta.durationSec));
          return pieces;
        });
        return [...adjusted, next];
      });
      setSelectedAnnotationId(next.id);
      if (track === "instance" || track === "windowed") notifyTutorialAction("ephys-label-added");
      setSelectedAnnotationIds(new Set([next.id]));
      setCursorTime(next.start);
      setCursorLocked(true);
      setSelection(null);
      setToast(sleepOverlapCount
        ? `${label.name} applied to the selected window; overlapping sleep stages were trimmed`
        : geometry === "interval" && explicitEnd !== undefined
          ? `${label.name} applied to ${formatClock(next.start, true)}–${formatClock(next.end, true)} — draft`
          : `${label.name} placed at ${formatClock(next.start, true)} — draft`);
    };
    setPendingLabel({ name: label.name, add });
  }, [activeCandidate, activeTool, candidates, commitMutation, display, focusedChannel, hasRecording, meta, montage, reviewer, snapMode]);

  const placePaletteLabel = useCallback((label: LabelDefinition) => {
    if (!hasRecording) {
      setToast("Load a recording before placing labels");
      return;
    }
    if (!cursorLocked && !selection && label.geometry !== "session") {
      setToast("Click the waveform to pin a time, or drag to select a window");
      return;
    }
    const intent: PlacementIntent = label.geometry === "session"
      ? "native"
      : label.category === "Context"
        ? selection
          ? "context-window"
          : "context-instance"
        : selection
          ? "windowed"
          : "instance";
    addAnnotation(label, selection?.start ?? cursorTime, selection?.end, intent);
  }, [addAnnotation, cursorLocked, cursorTime, hasRecording, selection]);

  const reopenCandidateReviews = useCallback((candidateIds: ReadonlySet<string>) => {
    if (!candidateIds.size) return;
    setCandidates((items) => items.map((item, index) => candidateIds.has(item.id) && item.status === "reviewed"
      ? { ...item, status: index === activeCandidate ? "active" : "queued", reviewedAt: undefined }
      : item));
  }, [activeCandidate]);

  const updateAnnotation = useCallback((id: string, patch: Partial<Annotation>, withHistory = true, allowCandidateReopen = false) => {
    const previous = annotationsRef.current.find((item) => item.id === id);
    if (!previous) return false;
    if (previous.candidateId && previous.status === "committed" && !allowCandidateReopen) {
      setToast("This accepted source event is locked — use Revise marks in the source-event review bar first");
      return false;
    }
    const reopenedCandidateIds = new Set<string>();
    if (previous?.candidateId && previous.status === "committed" && patch.status !== "committed") {
      reopenedCandidateIds.add(previous.candidateId);
    }
    /** Updates the matching annotation with a new revision and normalized geometry. */
    const apply = (current: Annotation[]) => current.map((item) => {
      if (item.id !== id) return item;
      const next = {
        ...item,
        ...patch,
        status: patch.status ?? (item.status === "committed" ? "draft" : item.status),
        revision: item.revision + 1,
        updatedAt: new Date().toISOString(),
      };
      return normalizeAnnotationGeometry(next, meta.durationSec);
    });
    if (withHistory) commitMutation(apply);
    else {
      const next = apply(annotationsRef.current);
      annotationsRef.current = next;
      setAnnotations(next);
    }
    reopenCandidateReviews(reopenedCandidateIds);
    return true;
  }, [commitMutation, meta.durationSec, reopenCandidateReviews]);

  const updateQueueConfidence = useCallback((kind: "annotation" | "candidate", id: string, value: number) => {
    const confidence = Math.round(clamp(Number.isFinite(value) ? value : 0, 0, 100));
    if (kind === "annotation") {
      updateAnnotation(id, { confidence });
      return;
    }
    setCandidates((items) => items.map((item) => item.id === id && !["reviewed", "skipped", "conflict"].includes(item.status)
      ? { ...item, confidence }
      : item));
  }, [updateAnnotation]);

  const confirmAnnotationDeletion = useCallback((items: Annotation[]) => {
    const committedCount = items.filter((item) => item.status === "committed").length;
    if (!committedCount) return true;
    return window.confirm(committedCount === 1
      ? "Delete this committed label? Its saved revision will be removed from this session."
      : `Delete ${committedCount} committed labels? Their saved revisions will be removed from this session.`);
  }, []);

  const deleteAnnotation = useCallback((id: string) => {
    const removed = annotationsRef.current.find((item) => item.id === id);
    if (!removed) return false;
    if (removed.candidateId && removed.status === "committed") {
      setToast("Accepted source-event marks are locked — use Revise marks before deleting them");
      return false;
    }
    if (!confirmAnnotationDeletion([removed])) {
      setToast("Deletion canceled — the committed label is unchanged");
      return false;
    }
    commitMutation((current) => current.filter((item) => item.id !== id));
    if (removed?.candidateId) {
      const hasOtherCommittedLink = annotationsRef.current.some((item) => item.id !== id && item.candidateId === removed.candidateId && item.status === "committed");
      if (!hasOtherCommittedLink) {
        setCandidates((items) => items.map((item) => item.id === removed.candidateId && item.status === "reviewed" ? { ...item, status: "queued" } : item));
      }
    }
    setSelectedAnnotationId(null);
    setSelectedAnnotationIds(new Set());
    setToast("Annotation removed — undo is available");
    return true;
  }, [commitMutation, confirmAnnotationDeletion]);

  const deleteSelectedAnnotations = useCallback(() => {
    const ids = new Set(selectedAnnotationIds);
    if (!ids.size) return false;
    const removed = annotationsRef.current.filter((item) => ids.has(item.id));
    if (!removed.length) return false;
    if (removed.some((item) => item.candidateId && item.status === "committed")) {
      setToast("Accepted source-event marks are locked — use Revise marks before deleting them");
      return false;
    }
    if (!confirmAnnotationDeletion(removed)) {
      setToast("Deletion canceled — committed labels are unchanged");
      return false;
    }
    const remaining = annotationsRef.current.filter((item) => !ids.has(item.id));
    commitMutation(() => remaining);
    const candidateIds = new Set(removed.flatMap((item) => item.candidateId ? [item.candidateId] : []));
    if (candidateIds.size) {
      const stillCommitted = new Set(remaining.flatMap((item) => item.status === "committed" && item.candidateId ? [item.candidateId] : []));
      setCandidates((items) => items.map((item) => candidateIds.has(item.id) && !stillCommitted.has(item.id) && item.status === "reviewed"
        ? { ...item, status: "queued" }
        : item));
    }
    setSelectedAnnotationId(null);
    setSelectedAnnotationIds(new Set());
    setToast(`${removed.length} label${removed.length === 1 ? "" : "s"} removed — undo is available`);
    return true;
  }, [commitMutation, confirmAnnotationDeletion, selectedAnnotationIds]);

  const moveSelectedAnnotations = useCallback((direction: -1 | 1, accelerated = false) => {
    const ids = selectedAnnotationIds;
    const movable = annotationsRef.current.filter((item) => ids.has(item.id) && annotationGeometry(item) !== "session");
    if (!movable.length) return;
    if (movable.some((item) => item.candidateId && item.status === "committed")) {
      setToast("Accepted source-event marks are locked — reopen the decision before moving them");
      return;
    }
    const anchor = movable.find((item) => item.id === selectedAnnotationId) ?? movable[0];
    const sampleRate = annotationTimingSampleRate(anchor, display, meta, focusedChannel);
    const baseStep = snapMode === "1s" ? 1 : snapMode === "100ms" ? 0.1 : 1 / Math.max(1, sampleRate);
    const requestedDelta = direction * baseStep * (accelerated ? 10 : 1);
    const earliest = Math.min(...movable.map((item) => item.start));
    const latest = Math.max(...movable.map((item) => item.end));
    const delta = clamp(requestedDelta, -earliest, meta.durationSec - latest);
    if (Math.abs(delta) < 1e-9) {
      setToast("Selected labels are already at the recording boundary");
      return;
    }
    const changedAt = new Date().toISOString();
    const reopenedCandidateIds = new Set(movable.flatMap((item) => item.candidateId && item.status === "committed" ? [item.candidateId] : []));
    commitMutation((current) => current.map((item) => ids.has(item.id) && annotationGeometry(item) !== "session"
      ? normalizeAnnotationGeometry({
        ...item,
        start: item.start + delta,
        end: item.end + delta,
        status: item.status === "committed" ? "draft" : item.status,
        revision: item.revision + 1,
        updatedAt: changedAt,
      }, meta.durationSec)
      : item));
    reopenCandidateReviews(reopenedCandidateIds);
    setToast(`${movable.length} selected label${movable.length === 1 ? "" : "s"} moved ${direction < 0 ? "left" : "right"}`);
  }, [commitMutation, display, focusedChannel, meta, reopenCandidateReviews, selectedAnnotationId, selectedAnnotationIds, snapMode]);

  const advanceFromCandidate = useCallback((candidateId: string) => {
    const currentIndex = candidates.findIndex((item) => item.id === candidateId);
    /** Returns the unresolved result for the current request. */
    const unresolved = (item: Candidate) => item.id !== candidateId && !["reviewed", "skipped", "conflict"].includes(item.status)
      && !hiddenLabelTypes.has(recordingLabelTypeKey(item.label)) && matchesLabelKeywords([item.label]);
    let nextIndex = candidates.findIndex((item, index) => index > currentIndex && unresolved(item));
    if (nextIndex < 0) nextIndex = candidates.findIndex(unresolved);
    if (nextIndex < 0) return null;
    const next = candidates[nextIndex];
    setActiveCandidate(nextIndex);
    setCandidates((items) => items.map((item, index) => {
      if (index === nextIndex && (item.status === "queued" || item.status === "active")) return { ...item, status: "active" };
      if (index !== nextIndex && item.status === "active") return { ...item, status: "queued" };
      return item;
    }));
    setViewStartSafe(next.time - timebase / 2);
    setCursorTime(next.time);
    setCursorLocked(true);
    setSelection(null);
    setMarkOnset(null);
    setActiveTool("cursor");
    setSelectedAnnotationId(null);
    setSelectedAnnotationIds(new Set());
    return next;
  }, [candidates, hiddenLabelTypes, matchesLabelKeywords, setViewStartSafe, timebase]);

  const commitAnnotation = useCallback((targetAnnotation: Annotation | null, force = false, advanceAfter = false) => {
    if (sourceVerificationRef.current) {
      setToast("The recording must finish opening before a revision can be committed");
      return false;
    }
    if (!targetAnnotation) return false;
    const blockers: string[] = [];
    const advisories: string[] = [];
    const geometry = annotationGeometry(targetAnnotation);
    const commitReviewer = (targetAnnotation.candidateId ? reviewer : targetAnnotation.reviewer || reviewer).trim().toUpperCase();
    if (!Number.isFinite(targetAnnotation.start) || !Number.isFinite(targetAnnotation.end)) {
      blockers.push("Start and end times must be valid numbers.");
    } else {
      if (targetAnnotation.start < 0 || targetAnnotation.end > meta.durationSec) blockers.push("The label must stay inside the recording.");
      if (targetAnnotation.end < targetAnnotation.start) blockers.push("Offset must follow onset.");
      if (geometry !== "point" && targetAnnotation.end <= targetAnnotation.start) blockers.push("A timed label must have a duration greater than zero.");
      if (geometry === "point" && targetAnnotation.end !== targetAnnotation.start) blockers.push("A single-moment label must have matching start and end times.");
    }
    if (!commitReviewer) blockers.push("Reviewer initials are required before committing.");
    if (targetAnnotation.labelId === "spikes" && (
      !targetAnnotation.channelScope
      || !Number.isInteger(targetAnnotation.channelScope.primarySourceIndex)
      || targetAnnotation.channelScope.primarySourceIndex < 0
      || targetAnnotation.channelScope.primarySourceIndex >= meta.channelLabels.length
      || !targetAnnotation.channelScope.sourceIndices.length
      || targetAnnotation.channelScope.sourceIndices.some((index) => !Number.isInteger(index) || index < 0 || index >= meta.channelLabels.length)
      || !targetAnnotation.channelScope.sourceIndices.includes(targetAnnotation.channelScope.primarySourceIndex)
    )) blockers.push("Epileptiform spikes require a valid source-channel scope.");
    if (blockers.length) {
      setConfirmCommit([]);
      setCommitAdvanceAfter(false);
      setToast(`Cannot commit: ${blockers[0]}`);
      return false;
    }
    if (targetAnnotation.labelId === "ictal" && targetAnnotation.end - targetAnnotation.start < 3) advisories.push("Ictal duration is under 3 seconds.");
    const duplicate = annotations.some((item) => item.id !== targetAnnotation.id
      && item.status === "committed"
      && item.labelId === "ictal"
      && targetAnnotation.labelId === "ictal"
      && Math.abs(item.start - targetAnnotation.start) < 30);
    if (duplicate) advisories.push("Another ictal onset exists within 30 seconds.");
    if (advisories.length && !force) {
      setConfirmCommit(advisories);
      setCommitAdvanceAfter(advanceAfter);
      setSelectedAnnotationId(targetAnnotation.id);
      setSelectedAnnotationIds(new Set([targetAnnotation.id]));
      return false;
    }
    const committedAt = new Date().toISOString();
    updateAnnotation(targetAnnotation.id, {
      status: "committed",
      reviewer: commitReviewer,
      revisions: [...(targetAnnotation.revisions ?? []), {
        revision: targetAnnotation.revision + 1,
        committedAt,
        labelId: targetAnnotation.labelId,
        start: targetAnnotation.start,
        end: targetAnnotation.end,
        confidence: targetAnnotation.confidence,
        reviewer: commitReviewer,
        notes: targetAnnotation.notes,
        reliability: targetAnnotation.reliability,
        origin: targetAnnotation.origin,
        geometry: annotationGeometry(targetAnnotation),
        track: targetAnnotation.track,
        channels: [...targetAnnotation.channels],
        channelScope: targetAnnotation.channelScope ? {
          ...targetAnnotation.channelScope,
          sourceIndices: [...targetAnnotation.channelScope.sourceIndices],
          sourceLabels: [...targetAnnotation.channelScope.sourceLabels],
        } : undefined,
        sourceHash,
        sourceContentHash: rawSourceHash,
        candidateId: targetAnnotation.candidateId,
        displaySnapshot: {
          montage,
          filters: { ...filters },
          gain,
          snapMode,
          traceDisplayMode,
          selectedSourceChannels: [...selectedChannels].sort((a, b) => a - b),
          timingConvention: filters.enabled ? undefined : "matlab-window",
        },
        sourceSnapshot: {
          format: meta.format,
          durationSec: meta.durationSec,
          sampleRates: [...meta.sampleRates],
          assumptions: [...(meta.assumptions ?? [])],
          warnings: [...meta.warnings],
          interpretation: sourceInterpretation ? { ...sourceInterpretation } : undefined,
        },
      }],
    });
    setConfirmCommit([]);
    setCommitAdvanceAfter(false);
    if (targetAnnotation.candidateId) {
      setCandidates((items) => items.map((item) => item.id === targetAnnotation.candidateId
        ? {
          ...item,
          status: "reviewed",
          reviewedAt: committedAt,
          reviewerInitials: commitReviewer,
          ictalChannels: normalizeChannelList(item.ictalChannels ?? ""),
          badChannels: (item.badChannels ?? "").trim(),
        }
        : item));
    }
    const next = advanceAfter && targetAnnotation.candidateId
      ? advanceFromCandidate(targetAnnotation.candidateId)
      : null;
    setToast(next
      ? `Saved by ${commitReviewer} · next event: ${next.label}`
      : `Revision committed by ${commitReviewer}`);
    if (targetAnnotation.candidateId) notifyTutorialAction("source-review-accepted");
    return true;
  }, [advanceFromCandidate, annotations, filters, gain, meta, montage, rawSourceHash, reviewer, selectedChannels, snapMode, sourceHash, sourceInterpretation, traceDisplayMode, updateAnnotation]);

  const commitSelected = useCallback((force = false, advanceAfter = false) =>
    commitAnnotation(selectedAnnotation, force, advanceAfter), [commitAnnotation, selectedAnnotation]);

  // Saves a debounced browser recovery snapshot for standalone recordings.
  useEffect(() => {
    if (!hasRecording || verifyingSource || activeReviewIdentity) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(`neurotrace:draft:${sessionKey}`, JSON.stringify(annotations));
        localStorage.setItem(`neurotrace:project:${sessionKey}`, JSON.stringify({
          version: 2,
          annotations,
          recordingLabelsImported: recordingLabelsImportedRef.current,
          candidates,
          activeCandidate,
          reviewer,
          matlabExportIdentity: matlabExportIdentityFromInterpretation(sourceInterpretation),
          savedAt: new Date().toISOString(),
        }));
        setRecoveryStatus("saved");
        setSessionTabs((current) => current.map((tab) => tab.id === activeSessionId ? { ...tab, hasRecording: true, recoveryStatus: "saved" } : tab));
      } catch {
        setRecoveryStatus("error");
        setSessionTabs((current) => current.map((tab) => tab.id === activeSessionId ? { ...tab, hasRecording: true, recoveryStatus: "error" } : tab));
        setToast("Local recovery failed — save your annotations before closing this session");
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [activeCandidate, activeReviewIdentity, activeSessionId, annotations, candidates, hasRecording, reviewer, sessionKey, sourceInterpretation, verifyingSource]);

  // Progress must not repeatedly cancel a detailed read. Only coarse views
  // that can use the recording index subscribe to its incremental revisions.
  const overviewPlanForView = useMemo(() => recordingOverviewPlan(meta), [meta]);
  const overviewDisplayPolicy = overviewPlanForView ? recordingOverviewDisplayPolicy({
    recordingDurationSec: meta.durationSec,
    overviewBucketDurationSec: overviewPlanForView.durationSec / overviewPlanForView.bucketCount,
    viewDurationSec: timebase,
    waveformWidthPx: waveformWidth,
    sourceSampleRates: [...selectedChannels].map((index) => meta.sampleRates[index] ?? primarySampleRate(meta)),
    filtersEnabled: filters.enabled,
    montage,
  }) : "none";
  const overviewRefreshRevision = filters.enabled && overviewDisplayPolicy === "final" ? recordingOverviewRevision : 0;
  const [overviewBuildingSession, setOverviewBuildingSession] = useState<{ id: string; key: string } | null>(null);
  const overviewBuilding = overviewBuildingSession?.id === activeSessionId && overviewBuildingSession.key === sessionKey;
  const sessionOverview = useMemo(() => {
    // Index publication and session switching supply immutable state; no disk work here.
    const selected = [...selectedChannels].sort((a, b) => a - b);
    const recommended = new Set(meta.recommendedDisplayChannels ?? []);
    const channelIndex = selected.find((index) => recommended.has(index)) ?? selected[0];
    const entry = activeRecordingOverview ? { ...activeRecordingOverview, window: {
      ...activeRecordingOverview.window,
      channelLabels: activeRecordingOverview.window.channelIndices.map((index) => meta.channelLabels[index]),
    } } : undefined;
    return buildSessionOverview(hasRecording ? entry : undefined, {
      durationSec: meta.durationSec, channelIndex: channelIndex ?? -1, barCount: 110,
      loading: verifyingSource || overviewBuilding,
    });
  }, [activeRecordingOverview, hasRecording, meta, overviewBuilding, selectedChannels, verifyingSource]);

  // Optional work belongs to the active recording, not the import transaction.
  // Switching/closing tabs cancels it; review edits and export stay available.
  // Starts an overview for the active source and cancels it when the source changes.
  useEffect(() => {
    if (!hasRecording || verifyingSource) return;
    const source = sourceRef.current;
    const overviewAbortController = new AbortController();
    overviewBuildSourceRef.current = recordingOverviewCacheRef.current.get(source)?.complete ? null : source;
    /** Reports whether the value is current. */
    const isCurrent = () => !overviewAbortController.signal.aborted && sourceRef.current === source;
    /** Publishes the recording overview. */
    const publishRecordingOverview = (window: EnvelopeWindowData, complete = false) => {
      if (overviewAbortController.signal.aborted) return;
      if (recordingOverviewCacheRef.current.put(source, window, { complete }) && sourceRef.current === source) {
        setActiveRecordingOverview(recordingOverviewCacheRef.current.get(source));
        setRecordingOverviewRevision((revision) => revision + 1);
      }
    };
    if (source instanceof EDFSource) {
      const openingView = zoomViewRef.current;
      // Only annotation ranges are needed. A failed/canceled old attempt can be
      // retried when a tab becomes active again, without scanning EEG samples.
      const loadLabels = () => source.loadAnnotations({ signal: overviewAbortController.signal });
      void loadLabels().catch((error: unknown) => {
        if (isCurrent() && isAbortFailure(error)) return loadLabels();
        throw error;
      }).then(() => {
        if (!isCurrent()) return;
        const detected = recordingLabelAnnotations(detectedRecordingLabels(source), source.meta.durationSec, source.meta.channelLabels);
        const next = mergeRecordingLabels<Annotation>(annotationsRef.current, detected.annotations, recordingLabelsImportedRef.current);
        recordingLabelsImportedRef.current = true;
        annotationsRef.current = next;
        setAnnotations(next);
        const importedCandidates = source.events
          .filter((event) => event.timeSec >= 0 && event.timeSec < source.meta.durationSec && isLegacySeizureCandidate(event.label))
          .map((event, index): Candidate => ({ id: `edf-cand-${index}-${Math.round(event.timeSec * 1000)}`,
            time: event.timeSec, label: event.label, source: "bronze", status: "queued", confidence: 0,
            ictalChannels: "", legacyConfidence: "", reviewerInitials: "" }));
        let queue = reconcileCandidateQueue(importedCandidates, candidatesRef.current, activeCandidateIndexRef.current);
        const csvRows = sourceReviewCsvRowsRef.current.get(source);
        if (csvRows?.length) {
          const resumed = restoreCsvCandidateReviews(queue.candidates, next, csvRows, source.meta);
          queue = resumed;
          annotationsRef.current = resumed.annotations;
          setAnnotations(resumed.annotations);
        }
        candidatesRef.current = queue.candidates;
        setCandidates(queue.candidates);
        setActiveCandidate(queue.activeIndex);
        if (pendingEdfReviewNavigationRef.current === source) {
          pendingEdfReviewNavigationRef.current = null;
          const candidate = queue.candidates[queue.activeIndex];
          // Resume the first review only if the reviewer has not navigated
          // while EDF metadata was loading. Tab restoration keeps its own view.
          if (candidate && zoomViewRef.current === openingView) {
            commitViewStart(clamp(candidate.time - openingView.timebase / 2, 0,
              Math.max(0, source.meta.durationSec - openingView.timebase)));
            setCursorTime(candidate.time);
            setCursorLocked(true);
          }
        }
        setMeta((current) => ({ ...current, warnings: [...new Set([...current.warnings, ...source.meta.warnings, ...detected.warnings])] }));
      }).catch((error: unknown) => {
        if (!isCurrent()) return;
        setMeta((current) => ({ ...current, warnings: [...new Set([...current.warnings,
          `Recording labels could not be read: ${error instanceof Error ? error.message : "Unknown error"}`])] }));
      });
    }
    const timer = window.setTimeout(() => {
      if (recordingOverviewCacheRef.current.get(source)?.complete) return;
      setOverviewBuildingSession({ id: activeSessionId, key: sessionKey });
      void buildBackgroundRecordingOverview(source, overviewAbortController.signal, publishRecordingOverview, performanceDiagnostics)
        .catch((error: unknown) => {
          if (!isCurrent() || isAbortFailure(error)) return;
          setToast("The session overview could not finish. The recording remains open for review.");
        }).finally(() => {
          if (!isCurrent()) return;
          overviewBuildSourceRef.current = null;
          setOverviewBuildingSession(null);
          setRecordingOverviewRevision((revision) => revision + 1);
        });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      overviewAbortController.abort();
      if (overviewBuildSourceRef.current === source) overviewBuildSourceRef.current = null;
    };
  }, [activeSessionId, commitViewStart, hasRecording, sessionKey, verifyingSource]);

  // Reads and prepares the latest requested waveform window and cancels obsolete work.
  useEffect(() => {
    displayAbortRef.current?.abort();
    const abortController = new AbortController();
    displayAbortRef.current = abortController;
    const requestId = ++displayRequestIdRef.current;
    const source = sourceRef.current;
    const selectedIndices = [...selectedChannels].sort((a, b) => a - b);
    // Preserve legacy montage inputs/pairs, but never hide selected auxiliary
    // channels in recorded-reference mode. Sorting happens on complete display rows.
    const indices = matlabAnatomicalLayout && montage !== "referential" && bipolarMontageKind(meta.channelLabels) === "anatomical"
      ? orderAnatomicalChannelIndices(meta.channelLabels, selectedIndices)
      : selectedIndices;
    const channelKey = indices.join(",");
    const visibleDuration = timebase;
    const visibleWidth = waveformWidth;
    /** Prepares the current visible signal window and discards obsolete asynchronous results. */
    const refreshWindow = async () => {
      const playbackRead = playbackBufferRangeRef.current;
      const timebase = playbackRead?.source === source && playbackRead.startSec === signalViewStart
        ? playbackRead.durationSec : visibleDuration;
      const waveformWidth = Math.min(Math.max(visibleWidth, 16_384), Math.ceil(visibleWidth * timebase / visibleDuration));
      if (!hasRecording || !indices.length) {
        playbackPendingViewRef.current = null;
        playbackBufferRangeRef.current = null;
        setPlaying(false);
        displayAppliedRequestIdRef.current = requestId;
        setDisplay({ ...EMPTY_DISPLAY, viewStart: signalViewStart });
        if (hasRecording) displayPreviewReadyRef.current = true;
        setLoadingSignal(false);
        return;
      }
      setLoadingSignal(true);
      try {
        /** Publishes the display. */
        const publishDisplay = (next: DisplayWindow) => {
          const pending = playbackPendingViewRef.current;
          const playbackPage = playbackBufferRangeRef.current === playbackRead && playbackRead?.source === source && playbackRead.startSec === next.viewStart;
          if (playbackPage && (next.processingThroughSec !== undefined || next.refiningOverview || next.indexedThroughSec !== undefined)) {
            return false;
          }
          const centered = retainDisplayOverlap(centerDisplayWindow(next), playbackDisplayRef.current);
          if (playbackPage) centered.playbackBuffer = true;
          // Grouping may change while processing is in flight. Use its current
          // value and clamp focus to visible rows, including progressive views.
          const visibleRows = zoomViewRef.current.anatomicalGroups
            ? channelGroupOrder(centered.labels, source.meta.format === "edf" || source.meta.format === "edf+" ? "name" : "matlab").length
            : centered.labels.length;
          if (visibleRows) setFocusedChannel((current) => clamp(current, 0, visibleRows - 1));
          setDisplay(centered);
          playbackDisplayRef.current = centered;
          if (playbackPage) {
            // The viewport keeps scrolling within the previous complete buffer.
            // A prefetched replacement overlaps that viewport and extends ahead.
            playbackDisplayRef.current = centered;
            if (pending === playbackRead) playbackPendingViewRef.current = null;
            setPlaybackBuffering(false);
          }
          return true;
        };
        // File-backed views share recording-aligned blocks, including custom filters.
        if (!filters.enabled || source.meta.format !== "demo") {
          matlabTileCacheRef.current ??= createMatlabDisplayTileCache();
          recordingDisplayCacheRef.current ??= createRecordingDisplayCache();
          const key = JSON.stringify([displaySettingsKey, signalViewStart, timebase, waveformWidth, indices]);
          let prepared = matlabWindowCacheRef.current.find((entry) => entry.source === source && entry.key === key)?.value;
          if (!prepared) {
            const operation = performanceDiagnostics.beginDecode({ label: "MATLAB FIR and montage", phase: "Processing exact window in bounded chunks" });
            const reader = createMatlabFileReader(source, { signal: abortController.signal });
            try {
              prepared = await buildMatlabDisplayWindow({ source, startSec: signalViewStart, durationSec: timebase,
                pixelWidth: waveformWidth, channelIndices: indices, montage, allChannelLabels: meta.channelLabels,
                recordingAnchored: true, displayFilters: filters,
                bipolarKind: bipolarMontageKind(meta.channelLabels) }, {
                signal: abortController.signal, fallbackToMainThread: false, maxChunkDurationSec: 120, maxChunkBytes: 8 * 1024 * 1024,
                cache: matlabTileCacheRef.current,
                recordingCache: recordingDisplayCacheRef.current,
                /** Handles the partial. */
                onPartial: (partial, through) => {
                  if (abortController.signal.aborted || sourceRef.current !== source || requestId !== displayRequestIdRef.current) return;
                  if (!publishDisplay({ ...partial, settingsKey: displaySettingsKey, traceBaselines: partial.traceBaselines ?? [],
                    timingConvention: "matlab-window", viewStart: signalViewStart, viewDuration: timebase,
                    processingThroughSec: through })) return;
                  displayAppliedRequestIdRef.current = requestId;
                  displayPreviewReadyRef.current = true;
                  setLoadingSignal(false);
                },
                /** Reads the window. */
                readWindow: (start, duration, channels, options) => readMatlabSourceWindow(source, start, duration, channels, options, reader),
              });
              operation.finish({ completedBytes: prepared.byteLength });
            } catch (error) {
              operation[isAbortFailure(error) ? "cancel" : "fail"]();
              throw error;
            } finally {
              reader.dispose();
            }
            if (abortController.signal.aborted || sourceRef.current !== source || requestId !== displayRequestIdRef.current) return;
            matlabWindowCacheRef.current.push({ source, key, value: prepared });
            while (matlabWindowCacheRef.current.length > 4 || matlabWindowCacheRef.current.reduce((sum, entry) => sum + entry.value.byteLength, 0) > 48 * 1024 * 1024) {
              matlabWindowCacheRef.current.shift();
            }
          }
          if (abortController.signal.aborted || sourceRef.current !== source || requestId !== displayRequestIdRef.current) return;
          const nextDisplay: DisplayWindow = { ...prepared, settingsKey: displaySettingsKey,
            traceBaselines: prepared.traceBaselines ?? [],
            timingConvention: "matlab-window", viewStart: signalViewStart, viewDuration: timebase,
            flatlineRegions: mergeNearbyFlatlineRegions(prepared.flatlineRegions, FLATLINE_DISPLAY_MERGE_GAP_SECONDS) };
          displayAppliedRequestIdRef.current = requestId;
          publishDisplay(nextDisplay);
          displayPreviewReadyRef.current = true;
          setLoadingSignal(false);
          return;
        }
        let previewCoverageEndSec = signalViewStart;
        /** Publishes a source-matched overview preview only while its request remains current. */
        const showOverviewPreview = (visible: EnvelopeWindowData, status: Pick<DisplayWindow,
          "indexedThroughSec" | "refiningOverview" | "unreadAfterSec">) => {
          if (abortController.signal.aborted || sourceRef.current !== source || requestId !== displayRequestIdRef.current) return;
          const sourceIndices = indices.map((index) => [index]);
          const labels = indices.map((index) => meta.channelLabels[index] ?? `Ch ${index + 1}`);
          const nextDisplay: DisplayWindow = {
            settingsKey: displaySettingsKey,
            data: visible.data,
            traceBaselines: [],
            envelopes: visible.data.map((_, position) => ({
              minima: visible.minima[position], maxima: visible.maxima[position], gaps: visible.gaps[position],
              variation: visible.variation?.[position], startSec: visible.startSec,
              bucketDurationSec: visible.bucketDurationSec,
            })),
            labels,
            sampleRates: visible.sampleRates,
            sourceSampleRates: indices.map((index) => meta.sampleRates[index] ?? primarySampleRate(meta)),
            startSecs: visible.channelStartSecs,
            units: visible.channelUnits,
            sourceIndices,
            primarySourceIndices: indices,
            warnings: [],
            viewStart: signalViewStart, viewDuration: timebase,
            flatlineRegions: mergeNearbyFlatlineRegions(
              detectEnvelopeSynchronizedFlatlines(visible.minima, visible.maxima, visible.gaps,
                visible.bucketDurationSec, { startSec: visible.startSec, thresholdFraction: .8, minimumDurationSec: .25 }),
              FLATLINE_DISPLAY_MERGE_GAP_SECONDS,
            ),
            ...status,
          };
          if (!publishDisplay(nextDisplay)) return;
          displayAppliedRequestIdRef.current = requestId;
          displayPreviewReadyRef.current = true;
          setLoadingSignal(false);
        };
        const wholeOverview = recordingOverviewCacheRef.current.get(source);
        if (overviewDisplayPolicy !== "none" && wholeOverview) {
          const visible = recordingOverviewDisplayWindow(wholeOverview, signalViewStart, timebase, indices);
          previewCoverageEndSec = wholeOverview.window.durationSec;
          showOverviewPreview(visible, {
            indexedThroughSec: wholeOverview.complete ? undefined : previewCoverageEndSec,
            unreadAfterSec: wholeOverview.complete ? undefined : previewCoverageEndSec,
            refiningOverview: overviewDisplayPolicy === "preview",
          });
          if (overviewDisplayPolicy === "final") return;
        }
        const useEnvelopePath = !filters.enabled
          && montage === "referential"
          && waveformWidth >= MIN_WAVEFORM_WIDTH_FOR_ENVELOPE
          && typeof source.getEnvelopeWindow === "function"
          && indices.some((index) =>
            (meta.sampleRates[index] ?? primarySampleRate(meta)) * timebase > Math.max(2, waveformWidth * 1.5));
        const filterPadSec = filters.enabled
          ? Math.min(12, Math.max(2, filters.highPassHz > 0 ? 3 / filters.highPassHz : 2))
          : 0;
        // Source-resolution rendering has no automatic decimator group delay.
        const groupDelayPadSec = 0;
        const processingPadSec = filterPadSec + groupDelayPadSec;
        const requiredStart = Math.max(0, signalViewStart - processingPadSec);
        const requiredEnd = Math.min(meta.durationSec, signalViewStart + timebase + processingPadSec);
        const byteRate = indices.reduce((sum, index) => sum + Math.max(1, meta.sampleRates[index] ?? primarySampleRate(meta)) * Float32Array.BYTES_PER_ELEMENT, 0);
        const requiredDuration = Math.max(0, requiredEnd - requiredStart);
        const storageByteRate = (meta.byteLength ?? 0) / Math.max(1e-9, meta.durationSec);
        const envelopeReadBudget = sourceVerificationRef.current
          ? INITIAL_PREVIEW_READ_BUDGET_BYTES
          : SOURCE_READ_AHEAD_BUDGET_BYTES;
        if (overviewDisplayPolicy === "final" && overviewBuildSourceRef.current === source) {
          // Only a view fully served by the background index waits for its
          // first prefix. Finer windows read their selected region immediately;
          // they must not wait for unrelated hours of overview construction.
          return;
        }
        const decodedWindowBudget = source instanceof EDFSource || source instanceof RawDatSource
          ? RAW_WINDOW_CACHE_BUDGET_BYTES
          : INITIAL_PREVIEW_READ_BUDGET_BYTES;
        if (!useEnvelopePath) {
          const maximumRawDuration = Math.min(
            decodedWindowBudget / Math.max(1, byteRate),
            envelopeReadBudget / Math.max(1, storageByteRate),
          );
          if (requiredDuration > maximumRawDuration * 1.01) {
            const safeTimebase = Math.max(
              MIN_TIME_WINDOW_SECONDS,
              maximumRawDuration - processingPadSec * 2,
            );
            if (safeTimebase < timebase - 1e-9) {
              setTimebase(safeTimebase);
              setWindowDraftValue(null);
              setToast(`Window narrowed to ${formatWindowAmount(safeTimebase)} s so filtered or derived signal processing stays within its bounded memory and file-read budget`);
              setLoadingSignal(false);
              return;
            }
          }
        }
        const budgetDuration = useEnvelopePath
          ? envelopeReadBudget / Math.max(1, storageByteRate)
          : Math.min(
            decodedWindowBudget / Math.max(1, byteRate),
            envelopeReadBudget / Math.max(1, storageByteRate),
          );
        const desiredDuration = Math.max(requiredDuration, Math.min(budgetDuration, requiredDuration + timebase * 2));
        const extraDuration = Math.max(0, desiredDuration - requiredDuration);
        let cacheStart = Math.max(0, requiredStart - extraDuration / 2);
        let cacheEnd = Math.min(meta.durationSec, requiredEnd + extraDuration / 2);
        if (cacheEnd - cacheStart < desiredDuration) {
          if (cacheStart === 0) cacheEnd = Math.min(meta.durationSec, desiredDuration);
          else if (cacheEnd === meta.durationSec) cacheStart = Math.max(0, meta.durationSec - desiredDuration);
        }

        if (useEnvelopePath && source.getEnvelopeWindow) {
          const overviewColumnCount = waveformOverviewColumnBudget(timebase, waveformWidth);
          const requiredBucketDuration = timebase / overviewColumnCount;
          const visibleEnd = Math.min(meta.durationSec, signalViewStart + timebase);
          const reusableEnvelopeEntries = envelopeWindowCacheRef.current.filter((entry) =>
            entry.source === source
            && entry.startSec <= signalViewStart + 1e-9
            && entry.endSec >= visibleEnd - 1e-9
            && entry.levels[0]?.bucketDurationSec <= requiredBucketDuration * 1.05);
          let envelopeWindow = reusableEnvelopeEntries.find((entry) => entry.channelKey === channelKey)
            ?? reusableEnvelopeEntries.find((entry) => {
              const availableChannels = new Set(entry.levels[0]?.channelIndices ?? []);
              return indices.every((index) => availableChannels.has(index));
            });
          if (envelopeWindow) {
            envelopeWindowCacheRef.current = [
              ...envelopeWindowCacheRef.current.filter((entry) => entry !== envelopeWindow),
              envelopeWindow,
            ];
          } else {
            const cacheDuration = Math.max(1e-9, cacheEnd - cacheStart);
            const minimumCacheBuckets = Math.ceil(
              (cacheDuration / Math.max(1e-9, timebase)) * overviewColumnCount,
            );
            const coversFullSession = cacheStart <= 1e-9
              && cacheEnd >= meta.durationSec - 1e-9;
            const uniformRate = source instanceof RawDatSource || meta.format === "mat-v5"
              ? meta.sampleRate : null;
            const requestedBucketCount = reusableEnvelopeBucketCount(
              indices.length,
              minimumCacheBuckets,
              coversFullSession,
              Boolean(uniformRate),
            );
            const maximumSourceSampleRate = indices.reduce((maximum, index) => {
              const sampleRate = meta.sampleRates[index] ?? primarySampleRate(meta);
              return Number.isFinite(sampleRate) && sampleRate > 0
                ? Math.max(maximum, sampleRate)
                : maximum;
            }, 1);
            const maximumUsefulBucketCount = Math.max(
              1,
              Math.ceil(cacheDuration * maximumSourceSampleRate),
            );
            const bucketCount = Math.min(requestedBucketCount, maximumUsefulBucketCount);
            const readSourceEnvelope = source.getEnvelopeWindow.bind(source);
            /** Reads the overview. */
            const readOverview = async (cacheStart: number, cacheDuration: number, bucketCount: number, buildPyramid = true) => {
              /** Publishes the window preview. */
              const publishWindowPreview = (prefix: EnvelopeWindowData) => {
                if (abortController.signal.aborted || sourceRef.current !== source || requestId !== displayRequestIdRef.current) return;
                const prefixEnd = prefix.startSec + prefix.durationSec;
                // Never replace a complete coarse view with a shorter fine
                // prefix, or replace a retained extension with its far edge.
                if (prefix.startSec > signalViewStart + 1e-9 || prefixEnd <= previewCoverageEndSec
                  || prefixEnd <= signalViewStart) return;
                previewCoverageEndSec = prefixEnd;
                showOverviewPreview(sliceEnvelopeWindow(prefix, signalViewStart, timebase), {
                  refiningOverview: true,
                  unreadAfterSec: prefixEnd < visibleEnd ? prefixEnd : undefined,
                });
              };
              const expectedBytes = source instanceof EDFSource
                ? expectedEDFRecordBytes(source, cacheStart, cacheDuration)
                : source instanceof RawDatSource
                  ? Math.min(meta.byteLength ?? 0, Math.ceil(storageByteRate * cacheDuration))
                  : 0;
              const readOperation = expectedBytes > 0 ? performanceDiagnostics.beginSourceRead({
                label: `${meta.format.toUpperCase()} overview`,
                totalBytes: expectedBytes || null,
                phase: "Reading source records",
              }) : null;
              const decodeOperation = performanceDiagnostics.beginDecode({
                label: "Waveform overview",
                totalBytes: expectedBytes || null,
                phase: "Reducing samples to exact extrema",
              });
              let envelopeData: EnvelopeWindowData;
              let envelopePyramid: EnvelopeWindowData[] | undefined;
              let lastReportedReadBytes = 0;
              try {
                if (source instanceof EDFSource) {
                  const result = await buildEDFEnvelopeWindowOffThread({
                    blob: source.sourceBlob,
                    header: source.header,
                    startSec: cacheStart,
                    durationSec: cacheDuration,
                    bucketCount,
                    channelIndices: indices,
                    pyramidMinimumBucketCount: buildPyramid ? 64 : undefined,
                    overviewIntervalMs: 500,
                  }, {
                    signal: abortController.signal,
                    fallbackToMainThread: false,
                    onOverview: publishWindowPreview,
                    /** Handles the progress. */
                    onProgress: (progress: EDFEnvelopeProgress) => {
                      const transientBytes = Math.max(0, progress.bytesRead - lastReportedReadBytes);
                      lastReportedReadBytes = progress.bytesRead;
                      readOperation?.update({
                        completedBytes: progress.bytesRead,
                        totalBytes: progress.totalBytes,
                        phase: progress.phase === "reading" ? "Reading source records" : "Source read complete",
                        transientAllocatedBytes: transientBytes,
                      });
                      decodeOperation.update({
                        completedBytes: progress.bytesRead,
                        totalBytes: progress.totalBytes,
                        phase: progress.phase === "complete"
                          ? "Overview ready"
                          : `Reducing ${progress.samplesDecoded.toLocaleString()} samples`,
                      });
                    },
                  });
                  envelopeData = result.window;
                  envelopePyramid = result.pyramidLevels;
                  readOperation?.finish({ completedBytes: result.metrics.bytesRead, totalBytes: result.metrics.totalBytes, durationMs: result.metrics.readMs });
                  decodeOperation.finish({ completedBytes: result.metrics.bytesRead, totalBytes: result.metrics.totalBytes, durationMs: result.metrics.decodeMs + result.metrics.integrityMs });
                } else if (source instanceof RawDatSource) {
                  const result = await buildRawDatEnvelopeWindowOffThread({
                    ...source.envelopeWorkerSource,
                    startSec: cacheStart,
                    durationSec: cacheDuration,
                    bucketCount,
                    channelIndices: indices,
                    pyramidMinimumBucketCount: buildPyramid ? 64 : undefined,
                    overviewIntervalMs: 500,
                  }, {
                    signal: abortController.signal,
                    fallbackToMainThread: false,
                    onOverview: publishWindowPreview,
                    /** Handles the progress. */
                    onProgress: (progress) => {
                      const transientBytes = Math.max(0, progress.bytesRead - lastReportedReadBytes);
                      lastReportedReadBytes = progress.bytesRead;
                      readOperation?.update({
                        completedBytes: progress.bytesRead,
                        totalBytes: progress.totalBytes,
                        phase: progress.phase === "reading" ? "Reading DAT frames" : "Source read complete",
                        transientAllocatedBytes: transientBytes,
                      });
                      decodeOperation.update({
                        completedBytes: progress.bytesRead,
                        totalBytes: progress.totalBytes,
                        phase: progress.phase === "complete"
                          ? "Overview ready"
                          : `Reducing ${progress.samplesDecoded.toLocaleString()} samples`,
                      });
                    },
                  });
                  envelopeData = result.window;
                  envelopePyramid = result.pyramidLevels;
                  readOperation?.finish({ completedBytes: result.metrics.bytesRead, totalBytes: result.metrics.totalBytes, durationMs: result.metrics.readMs });
                  decodeOperation.finish({ completedBytes: result.metrics.bytesRead, totalBytes: result.metrics.totalBytes, durationMs: result.metrics.decodeMs + result.metrics.integrityMs });
                } else {
                  envelopeData = await readSourceEnvelope(
                    cacheStart,
                    cacheDuration,
                    bucketCount,
                    indices,
                    { signal: abortController.signal, overviewIntervalMs: 500, onOverview: publishWindowPreview },
                  );
                  readOperation?.finish({
                    completedBytes: expectedBytes,
                    transientAllocatedBytes: expectedBytes,
                  });
                  decodeOperation.finish({ completedBytes: expectedBytes });
                }
              } catch (error) {
                const finish = isAbortFailure(error) ? "cancel" : "fail";
                readOperation?.[finish]();
                decodeOperation[finish]();
                throw error;
              }

              return { window: envelopeData, levels: envelopePyramid };
            };

            // Uniform-sample sources can extend an existing fixed-grid index by
            // reading only newly exposed time. Do not re-bin the retained peaks.
            let extendedEntry: EnvelopeWindowCache | undefined;
            let envelopeData: EnvelopeWindowData;
            let envelopePyramid: EnvelopeWindowData[] | undefined;
            const extensions = uniformRate ? envelopeWindowCacheRef.current.flatMap((entry) => {
              if (entry.source !== source || !entry.levels[0]) return [];
              const available = new Set(entry.levels[0].channelIndices);
              if (!indices.every((index) => available.has(index))) return [];
              const base = projectEnvelopeChannels(entry.levels[0], indices);
              const plan = planEnvelopeExtension({
                base,
                startSec: signalViewStart,
                endSec: visibleEnd,
                requiredBucketDurationSec: requiredBucketDuration,
                sampleRate: uniformRate,
                recordingDurationSec: meta.durationSec,
                maxBaseBytes: ENVELOPE_ENTRY_BUDGET_BYTES / 2,
              });
              return plan ? [{ entry, plan }] : [];
            }).sort((left, right) =>
              left.plan.missing.reduce((sum, request) => sum + request.durationSec, 0)
              - right.plan.missing.reduce((sum, request) => sum + request.durationSec, 0)) : [];
            const extension = extensions[0];
            if (extension) {
              const pieces = [extension.plan.base];
              for (const request of extension.plan.missing) {
                if (abortController.signal.aborted) throw abortController.signal.reason
                  ?? new DOMException("Overview loading canceled", "AbortError");
                const result = await readOverview(request.startSec, request.durationSec, request.bucketCount, false);
                pieces.push(result.window);
              }
              envelopeData = mergeAdjacentEnvelopeWindows(pieces);
              envelopePyramid = [envelopeData];
              extendedEntry = extension.entry;
            } else {
              const maxBucketCount = Math.max(1, Math.floor(ENVELOPE_ENTRY_BUDGET_BYTES / Math.max(1, indices.length * 17 * 2)));
              const aligned = uniformRate ? planAlignedEnvelopeRequest({
                startSec: cacheStart,
                endSec: cacheEnd,
                bucketCount,
                sampleRate: uniformRate,
                recordingDurationSec: meta.durationSec,
                maxBucketCount,
                maximumBucketDurationSec: requiredBucketDuration,
              }) : null;
              const result = await readOverview(
                aligned?.startSec ?? cacheStart,
                aligned?.durationSec ?? cacheDuration,
                aligned?.bucketCount ?? bucketCount,
                !uniformRate,
              );
              envelopeData = result.window;
              envelopePyramid = uniformRate ? [envelopeData] : result.levels;
            }
            if (abortController.signal.aborted || sourceRef.current !== source || requestId !== displayRequestIdRef.current) return;
            envelopeWindow = makeEnvelopeCacheEntry(source, channelKey, envelopeData, envelopePyramid);
            if (envelopeWindow.byteLength <= ENVELOPE_CACHE_BUDGET_BYTES) {
              if (extendedEntry?.channelKey === channelKey) {
                envelopeWindowCacheRef.current = envelopeWindowCacheRef.current.filter((entry) => entry !== extendedEntry);
              }
              envelopeWindowCacheRef.current.push(envelopeWindow);
              let cachedBytes = envelopeWindowCacheRef.current.reduce((sum, entry) => sum + entry.byteLength, 0);
              while (cachedBytes > ENVELOPE_CACHE_BUDGET_BYTES && envelopeWindowCacheRef.current.length) {
                const removed = envelopeWindowCacheRef.current.shift();
                cachedBytes -= removed?.byteLength ?? 0;
              }
            }
          }

          if (!envelopeWindow) throw new Error("Waveform overview was not available after decoding.");
          const envelopeLevel = selectEnvelopePyramidLevel(envelopeWindow.levels, requiredBucketDuration);
          const requestedEnvelopeLevel = envelopeWindow.channelKey === channelKey
            ? envelopeLevel
            : projectEnvelopeChannels(envelopeLevel, indices);
          const visibleEnvelope = sliceEnvelopeWindow(
            requestedEnvelopeLevel,
            signalViewStart,
            timebase,
          );
          const data = visibleEnvelope.data;
          const envelopes = data.map((_, position) => ({
            minima: visibleEnvelope.minima[position],
            maxima: visibleEnvelope.maxima[position],
            gaps: visibleEnvelope.gaps[position],
            variation: visibleEnvelope.variation?.[position],
            startSec: visibleEnvelope.startSec,
            bucketDurationSec: visibleEnvelope.bucketDurationSec,
          }));
          const flatlineRegions = mergeNearbyFlatlineRegions(
            detectEnvelopeSynchronizedFlatlines(
              envelopes.map((entry) => entry.minima),
              envelopes.map((entry) => entry.maxima),
              envelopes.map((entry) => entry.gaps),
              visibleEnvelope.bucketDurationSec,
              { startSec: visibleEnvelope.startSec, thresholdFraction: .8, minimumDurationSec: .25 },
            ),
            FLATLINE_DISPLAY_MERGE_GAP_SECONDS,
          );
          const effectiveRate = 1 / visibleEnvelope.bucketDurationSec;
          const labels = indices.map((index) => meta.channelLabels[index] ?? `Ch ${index + 1}`);
          const sourceIndices = indices.map((index) => [index]);
          displayAppliedRequestIdRef.current = requestId;
          const nextDisplay: DisplayWindow = {
            settingsKey: displaySettingsKey,
            data,
            traceBaselines: [],
            envelopes,
            labels,
            sampleRates: indices.map(() => effectiveRate),
            sourceSampleRates: indices.map((index) => meta.sampleRates[index] ?? primarySampleRate(meta)),
            startSecs: indices.map(() => visibleEnvelope.startSec),
            units: visibleEnvelope.channelUnits,
            sourceIndices,
            primarySourceIndices: indices,
            warnings: [],
            viewStart: signalViewStart, viewDuration: timebase,
            flatlineRegions,
          };
          publishDisplay(nextDisplay);
          displayPreviewReadyRef.current = true;
          setLoadingSignal(false);
          return;
        }

        let rawWindow = rawWindowCacheRef.current.find((entry) =>
          entry.source === source
          && entry.channelKey === channelKey
          && entry.startSec <= requiredStart + 1e-9
          && entry.endSec >= requiredEnd - 1e-9);
        if (rawWindow) {
          rawWindowCacheRef.current = [
            ...rawWindowCacheRef.current.filter((entry) => entry !== rawWindow),
            rawWindow,
          ];
        } else {
          const rawDuration = Math.max(0, cacheEnd - cacheStart);
          const expectedRawBytes = source instanceof EDFSource
            ? expectedEDFRecordBytes(source, cacheStart, rawDuration)
            : source instanceof RawDatSource
              ? Math.min(meta.byteLength ?? 0, Math.ceil(storageByteRate * rawDuration))
              : 0;
          const readOperation = expectedRawBytes > 0 ? performanceDiagnostics.beginSourceRead({
            label: `${meta.format.toUpperCase()} signal window`,
            totalBytes: expectedRawBytes || null,
            phase: "Reading source samples",
          }) : null;
          const decodeOperation = performanceDiagnostics.beginDecode({
            label: "Raw signal window",
            totalBytes: expectedRawBytes || null,
            phase: "Calibrating source samples",
          });
          let windowData;
          let lastReportedReadBytes = 0;
          try {
            if (source instanceof EDFSource) {
              const result = await buildEDFFileWindowOffThread({
                format: "edf",
                blob: source.sourceBlob,
                header: source.header,
                startSec: cacheStart,
                durationSec: rawDuration,
                channelIndices: indices,
              }, {
                signal: abortController.signal,
                fallbackToMainThread: false,
                /** Handles the progress. */
                onProgress: (progress) => {
                  const transientAllocatedBytes = Math.max(0, progress.bytesRead - lastReportedReadBytes);
                  lastReportedReadBytes = progress.bytesRead;
                  readOperation?.update({
                    completedBytes: progress.bytesRead,
                    totalBytes: progress.totalBytes,
                    transientAllocatedBytes,
                    phase: progress.phase === "reading" ? "Reading EDF records in worker" : "Source records decoded",
                  });
                  decodeOperation.update({
                    completedBytes: progress.bytesRead,
                    totalBytes: progress.totalBytes,
                    phase: `Decoded ${progress.samplesDecoded.toLocaleString()} samples in worker`,
                  });
                },
              });
              windowData = result.window;
              readOperation?.finish({
                completedBytes: result.metrics.bytesRead,
                totalBytes: result.metrics.totalBytes,
                durationMs: result.metrics.readMs,
              });
              decodeOperation.finish({
                completedBytes: result.metrics.bytesRead,
                totalBytes: result.metrics.totalBytes,
                durationMs: result.metrics.decodeMs,
              });
            } else if (source instanceof RawDatSource) {
              const result = await buildRawDatFileWindowOffThread({
                format: "raw-dat",
                ...source.envelopeWorkerSource,
                startSec: cacheStart,
                durationSec: rawDuration,
                channelIndices: indices,
              }, {
                signal: abortController.signal,
                fallbackToMainThread: false,
                /** Handles the progress. */
                onProgress: (progress) => {
                  const transientAllocatedBytes = Math.max(0, progress.bytesRead - lastReportedReadBytes);
                  lastReportedReadBytes = progress.bytesRead;
                  readOperation?.update({
                    completedBytes: progress.bytesRead,
                    totalBytes: progress.totalBytes,
                    transientAllocatedBytes,
                    phase: progress.phase === "reading" ? "Reading DAT frames in worker" : "Source frames decoded",
                  });
                  decodeOperation.update({
                    completedBytes: progress.bytesRead,
                    totalBytes: progress.totalBytes,
                    phase: `Decoded ${progress.samplesDecoded.toLocaleString()} samples in worker`,
                  });
                },
              });
              windowData = result.window;
              readOperation?.finish({
                completedBytes: result.metrics.bytesRead,
                totalBytes: result.metrics.totalBytes,
                durationMs: result.metrics.readMs,
              });
              decodeOperation.finish({
                completedBytes: result.metrics.bytesRead,
                totalBytes: result.metrics.totalBytes,
                durationMs: result.metrics.decodeMs,
              });
            } else {
              windowData = await source.getWindow(
                cacheStart,
                rawDuration,
                indices,
                { signal: abortController.signal },
              );
              decodeOperation.finish({ completedBytes: windowData.data.reduce((sum, channel) => sum + channel.byteLength, 0) });
            }
          } catch (error) {
            const finish = isAbortFailure(error) ? "cancel" : "fail";
            readOperation?.[finish]();
            decodeOperation[finish]();
            throw error;
          }
          if (abortController.signal.aborted || sourceRef.current !== source || requestId !== displayRequestIdRef.current) return;
          const byteLength = windowData.data.reduce((sum, channel) => sum + channel.byteLength, 0);
          const flatlineRegions = mergeNearbyFlatlineRegions(
            detectRawSynchronizedFlatlines(windowData.data, windowData.sampleRates, {
              startSec: windowData.startSec,
              channelStartSecs: windowData.channelStartSecs,
              thresholdFraction: .8,
              minimumDurationSec: .25,
            }),
            FLATLINE_DISPLAY_MERGE_GAP_SECONDS,
          );
          rawWindow = {
            source,
            channelKey,
            startSec: windowData.startSec,
            endSec: windowData.startSec + windowData.durationSec,
            data: windowData.data,
            sampleRates: windowData.sampleRates,
            channelStartSecs: windowData.channelStartSecs,
            channelUnits: windowData.channelUnits,
            byteLength,
            flatlineRegions,
          };
          if (byteLength <= RAW_WINDOW_CACHE_BUDGET_BYTES) {
            rawWindowCacheRef.current.push(rawWindow);
            let cachedBytes = rawWindowCacheRef.current.reduce((sum, entry) => sum + entry.byteLength, 0);
            while (cachedBytes > RAW_WINDOW_CACHE_BUDGET_BYTES && rawWindowCacheRef.current.length > 1) {
              const removed = rawWindowCacheRef.current.shift();
              cachedBytes -= removed?.byteLength ?? 0;
            }
            const liveRaw = new Set(rawWindowCacheRef.current);
            processedWindowCacheRef.current = processedWindowCacheRef.current.filter((entry) => liveRaw.has(entry.raw));
          } else {
            rawWindowCacheRef.current = [];
            processedWindowCacheRef.current = [];
          }
        }
        if (sourceRef.current !== source || requestId !== displayRequestIdRef.current) return;

        // Keep file read-ahead in the raw cache, but only filter/decimate the
        // requested viewport plus its settling pad. Processing the full cache
        // made a 100+ channel, 1 kHz DAT first paint hundreds of millions of
        // unnecessary FIR operations.
        const processingRanges = rawWindow.data.map((channel, position) => {
          const sampleRate = rawWindow.sampleRates[position] ?? primarySampleRate(meta);
          const channelStart = rawWindow.channelStartSecs[position] ?? rawWindow.startSec;
          const firstSample = clamp(
            Math.floor((requiredStart - channelStart) * sampleRate + 1e-9),
            0,
            channel.length,
          );
          const lastSample = clamp(
            Math.max(firstSample + 1, Math.ceil((requiredEnd - channelStart) * sampleRate - 1e-9)),
            firstSample,
            channel.length,
          );
          return {
            firstSample,
            lastSample,
            sourceStartSample: Math.round(channelStart * sampleRate) + firstSample,
          };
        });
        const processingData = rawWindow.data.map((channel, position) => {
          const range = processingRanges[position];
          return channel.subarray(range.firstSample, range.lastSample);
        });
        // Horizontal zoom must not change signal bandwidth or peak amplitudes.
        // Keep processing at source resolution; the canvas reduces geometry by
        // retaining original extrema, not by filtering the signal to pixel rate.
        const processingPixelCount = Math.max(1, ...processingData.map((channel) => channel.length));
        const expectedFactors = processingData.map((channel, index) =>
          displayDecimationFactor(rawWindow.sampleRates[index], channel.length, processingPixelCount));
        const processingIsIdentity = !filters.enabled && expectedFactors.every((factor) => factor === 1);
        const sourceStartSampleIndices = processingRanges.map((range) => range.sourceStartSample);
        const settingsKey = JSON.stringify({
          filters: filters.enabled ? filters : { enabled: false },
          factors: expectedFactors,
          sourceStartSampleIndices,
          sampleCounts: processingData.map((channel) => channel.length),
        });
        let processed = processedWindowCacheRef.current.find((entry) => entry.raw === rawWindow && entry.settingsKey === settingsKey);
        if (processed) {
          processedWindowCacheRef.current = [
            ...processedWindowCacheRef.current.filter((entry) => entry !== processed),
            processed,
          ];
        } else {
          const processingBytes = processingData.reduce((sum, channel) => sum + channel.byteLength, 0);
          const processingOperation = performanceDiagnostics.beginDecode({
            label: filters.enabled ? "Signal filtering and display preparation" : "Clinical display preparation",
            totalBytes: processingBytes,
            phase: filters.enabled ? "Filtering signal window in worker" : "Preparing clinical display samples in worker",
          });
          let prepared;
          try {
            prepared = await processDisplaySignalsOffThread({
              data: processingData,
              sampleRates: rawWindow.sampleRates,
              filters,
              pixelCount: processingPixelCount,
              sourceStartSampleIndices,
            }, { signal: abortController.signal, fallbackToMainThread: false });
            processingOperation.finish({
              completedBytes: processingBytes,
              transientAllocatedBytes: processingIsIdentity ? 0 : processingBytes,
            });
          } catch (error) {
            processingOperation[isAbortFailure(error) ? "cancel" : "fail"]();
            throw error;
          }
          if (abortController.signal.aborted || sourceRef.current !== source || requestId !== displayRequestIdRef.current) return;
          const processedData = prepared.data;
          const processedRates = prepared.sampleRates;
          const processedStartSecs = prepared.outputStartSampleIndices.map((sampleIndex, position) =>
            sampleIndex / rawWindow.sampleRates[position]);
          const factors = prepared.factors;
          const byteLength = processedData.reduce((sum, channel) => sum + channel.byteLength, 0);
          processed = {
            raw: rawWindow,
            settingsKey,
            data: processedData,
            sampleRates: processedRates,
            channelStartSecs: processedStartSecs,
            factors,
            byteLength,
          };
          const duplicatesRaw = processingIsIdentity;
          const rawOwnerIsCached = rawWindowCacheRef.current.includes(rawWindow);
          if (rawOwnerIsCached
            && !duplicatesRaw
            && rawWindow.byteLength + byteLength <= RAW_WINDOW_CACHE_BUDGET_BYTES * 2) {
            processedWindowCacheRef.current.push(processed);
            let cachedBytes = processedWindowCacheRef.current.reduce((sum, entry) => sum + entry.byteLength, 0);
            while (cachedBytes > RAW_WINDOW_CACHE_BUDGET_BYTES && processedWindowCacheRef.current.length > 1) {
              const removed = processedWindowCacheRef.current.shift();
              cachedBytes -= removed?.byteLength ?? 0;
            }
          }
        }
        if (sourceRef.current !== source || requestId !== displayRequestIdRef.current) return;

        const croppedStartSecs: number[] = [];
        const cropped = processed.data.map((channel, position) => {
          const sampleRate = processed.sampleRates[position] ?? primarySampleRate(meta);
          const channelStart = processed.channelStartSecs[position] ?? rawWindow.startSec;
          // Keep the sample immediately before the requested left edge. Its
          // true timestamp lets the renderer cover the boundary without
          // stretching N samples across an N-sample-duration viewport.
          const cropStart = clamp(
            Math.floor((signalViewStart - channelStart) * sampleRate + 1e-9),
            0,
            channel.length,
          );
          const requestedEnd = Math.max(
            cropStart + 1,
            Math.ceil((signalViewStart + timebase - channelStart) * sampleRate - 1e-9),
          );
          const requestedSamples = Math.max(1, requestedEnd - cropStart);
          croppedStartSecs.push(channelStart + cropStart / sampleRate);
          if (cropStart + requestedSamples <= channel.length) {
            return channel.subarray(cropStart, cropStart + requestedSamples);
          }
          const output = new Float32Array(requestedSamples);
          output.fill(Number.NaN);
          output.set(channel.subarray(cropStart, channel.length));
          return output;
        });
        const labels = indices.map((index) => meta.channelLabels[index] ?? `Ch ${index + 1}`);
        const montageBytes = cropped.reduce((sum, channel) => sum + channel.byteLength, 0);
        const montageOperation = performanceDiagnostics.beginDecode({
          label: "Montage derivation",
          totalBytes: montageBytes,
          phase: montage === "referential" ? "Mapping recorded references" : "Computing derived channel traces",
        });
        let montageResult;
        try {
          montageResult = buildMontage(
            cropped,
            labels,
            montage,
            new Set(),
            processed.sampleRates,
            croppedStartSecs,
            { allChannelLabels: meta.channelLabels, sourceChannelIndices: indices,
              bipolarKind: bipolarMontageKind(meta.channelLabels), channelUnits: rawWindow.channelUnits },
          );
          montageOperation.finish({ completedBytes: montageBytes });
        } catch (error) {
          montageOperation.fail();
          throw error;
        }
        const sourceIndices = montageResult.sourceIndices.map((contributors) => contributors.map((position) => indices[position]).filter((index) => index !== undefined));
        const primarySourceIndices = montageResult.primarySourceIndices.map((position) => indices[position] ?? -1);
        const sampleRates = montageResult.primarySourceIndices.map((position) => processed.sampleRates[position] ?? primarySampleRate(meta));
        const sourceSampleRates = montageResult.primarySourceIndices.map((position) => rawWindow.sampleRates[position] ?? primarySampleRate(meta));
        const startSecs = montageResult.sampleStartSecs
          ?? montageResult.primarySourceIndices.map((position) => croppedStartSecs[position] ?? signalViewStart);
        const units = montageResult.sourceIndices.map((contributors) => {
          const contributorUnits = [...new Set(contributors.map((position) => rawWindow.channelUnits[position]).filter(Boolean))];
          return contributorUnits.length === 1 ? contributorUnits[0] : contributorUnits.length ? "mixed" : "a.u.";
        });
        displayAppliedRequestIdRef.current = requestId;
        const nextDisplay: DisplayWindow = {
          settingsKey: displaySettingsKey,
          data: montageResult.data,
          traceBaselines: [],
          envelopes: montageResult.data.map(() => null),
          labels: montageResult.labels,
          sampleRates,
          sourceSampleRates,
          startSecs,
          units,
          sourceIndices,
          primarySourceIndices,
          warnings: montageResult.warnings,
          viewStart: signalViewStart, viewDuration: timebase,
          flatlineRegions: rawWindow.flatlineRegions.filter((region) => region.endSec > signalViewStart && region.startSec < signalViewStart + timebase),
        };
        publishDisplay(nextDisplay);
        displayPreviewReadyRef.current = true;
        setLoadingSignal(false);
      } catch (error) {
        if (abortController.signal.aborted) return;
        if (sourceRef.current !== source || requestId !== displayRequestIdRef.current) return;
        displayAppliedRequestIdRef.current = requestId;
        setLoadingSignal(false);
        const message = error instanceof Error ? error.message : "Could not read this signal window";
        if (playbackPendingViewRef.current?.source === source && playbackPendingViewRef.current.startSec === signalViewStart) {
          playbackPendingViewRef.current = null;
          setPlaying(false);
          setPlaybackBuffering(false);
          setToast(message);
          return;
        }
        const retained = playbackDisplayRef.current;
        setDisplay(retained.settingsKey === displaySettingsKey && retained.data.length
          ? { ...retained, processingThroughSec: undefined, unreadAfterSec: undefined,
            warnings: [...new Set([...retained.warnings, message])] }
          : { ...EMPTY_DISPLAY, viewStart: signalViewStart, warnings: [message] });
        setToast(message);
      }
    };
    displayRefreshPendingRef.current = refreshWindow;
    if (!displayRefreshActiveRef.current) {
      displayRefreshActiveRef.current = true;
      /** Processes pending display requests while retaining only the latest queued window. */
      const pumpLatestWindow = async () => {
        while (displayRefreshPendingRef.current) {
          const refresh = displayRefreshPendingRef.current;
          displayRefreshPendingRef.current = null;
          await refresh();
        }
        displayRefreshActiveRef.current = false;
      };
      void pumpLatestWindow();
    }
    return () => abortController.abort();
  }, [displaySettingsKey, overviewDisplayPolicy, filters, hasRecording, matlabAnatomicalLayout, meta, montage, overviewRefreshRevision, playbackRequestRevision, selectedChannels, signalViewStart, timebase, verifyingSource, waveformWidth]);

  const spectrogramInputPlan = useWorkspaceSpectrogram({
    display, focusedChannel, hasRecording, meta, sessionKey, setSpectrogramState, signalViewStart,
    sourceRef, spectrogramAnchor, spectrogramChannels, spectrogramOpen, spectrogramResultsRef, timebase,
  });

  // Advances the cursor using prepared sample coverage and buffers missing windows.
  useEffect(() => {
    if (!hasRecording || !playing) return;
    let previousTick = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const prepared = playbackDisplayRef.current;
      const coverage = prepared.settingsKey === displaySettingsKey ? prepared : undefined;
      const step = nextPlaybackStep(playbackStateRef.current.timeSec, timebase, meta.durationSec, coverage, (now - previousTick) / 1000);
      // Time spent waiting for data never becomes a catch-up jump.
      previousTick = now;
      playbackStateRef.current.timeSec = step.timeSec;
      setCursorTime(step.timeSec);
      setPlaybackBuffering(step.buffering);
      if (step.viewStartSec !== undefined) {
        viewStartRef.current = step.viewStartSec;
        wheelPanTargetRef.current = step.viewStartSec;
        setViewStart(step.viewStartSec);
      }
      if (step.request && !playbackPendingViewRef.current) {
        playbackPendingViewRef.current = { source: sourceRef.current, ...step.request };
        playbackBufferRangeRef.current = playbackPendingViewRef.current;
        setSignalViewStart(step.request.startSec);
        setPlaybackRequestRevision((value) => value + 1);
      }
      if (step.finished) setPlaying(false);
    }, 1000 / 30);
    return () => window.clearInterval(timer);
  }, [displaySettingsKey, hasRecording, meta.durationSec, playing, timebase]);

  // Measures frame cadence only while a recording view is mounted.
  useEffect(() => {
    if (!hasRecording || activeSessionContentView !== "recording") return;
    let frame = 0;
    /** Samples the frame. */
    const sampleFrame = (timestamp: number) => {
      performanceDiagnostics.recordFrame(timestamp);
      frame = window.requestAnimationFrame(sampleFrame);
    };
    frame = window.requestAnimationFrame(sampleFrame);
    return () => window.cancelAnimationFrame(frame);
  }, [activeSessionContentView, hasRecording]);

  useWaveformCanvas({
    activeCandidateTime, activeCandidateVisible, activeSessionContentView, canvasRef, channelRowLayout,
    channelScrollOffsetRef, channelSelectionActive, display, displayAnnotations, displaySettingsKey,
    expandedChannels, focusedChannel, gain, hasRecording, labelLibrary, labelsVisible,
    legacyRawCountDisplay, markOnset, meta, montage, setWaveformWidth, spectrogramChannels, timebase,
    traceDisplayMode, viewStart, waveDrawRef, waveformFrameRef, waveformScrollRef, waveformVerticalViewport,
    waveformWidthRef,
  });

  const updateExpandedChannelViewport = useCallback(() => {
    const container = waveformScrollRef.current;
    if (!container) return;
    if (channelScrollFrameRef.current !== null) return;
    channelScrollFrameRef.current = window.requestAnimationFrame(() => {
      channelScrollFrameRef.current = null;
      channelScrollOffsetRef.current = expandedChannels ? container.scrollTop : 0;
      const nextHeight = Math.max(1, expandedChannels ? container.clientHeight : canvasRef.current?.getBoundingClientRect().height ?? container.clientHeight);
      setChannelViewportHeight((current) => current === nextHeight ? current : nextHeight);
      // The sticky canvas must follow the channel rail, but scrolling does not
      // need a React commit. Paint directly from the live offset instead.
      waveDrawRef.current();
    });
  }, [expandedChannels]);

  // Observes the waveform scroll container and synchronizes its expanded viewport.
  useLayoutEffect(() => {
    const container = waveformScrollRef.current;
    if (!container) return;
    if (!expandedChannels) container.scrollTop = 0;
    /** Synchronizes vertical viewport measurements and redraws the waveform. */
    const update = () => {
      channelScrollOffsetRef.current = expandedChannels ? container.scrollTop : 0;
      const nextHeight = Math.max(1, expandedChannels ? container.clientHeight : canvasRef.current?.getBoundingClientRect().height ?? container.clientHeight);
      setChannelViewportHeight((current) => current === nextHeight ? current : nextHeight);
      waveDrawRef.current();
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => observer.disconnect();
  }, [activeSessionContentView, expandedChannels, hasRecording]);

  const channelRowFromClientY = useCallback((clientY: number, rect: DOMRect) => {
    const localY = clientY - rect.top;
    const geometry = channelPlotGeometry(channelRowLayout, rect.height - CHANNEL_RAIL_HEADER_HEIGHT, expandedChannels, waveformVerticalViewport);
    const scrollTop = expandedChannels ? waveformScrollRef.current?.scrollTop ?? channelScrollOffsetRef.current : 0;
    const plotY = scrollTop + Math.min(rect.height, Math.max(CHANNEL_RAIL_HEADER_HEIGHT, localY)) - CHANNEL_RAIL_HEADER_HEIGHT;
    const unit = geometry.unitForY(plotY);
    const hitRow = channelRowFromFraction(channelRowLayout, unit / channelRowLayout.totalUnits);
    if (hitRow !== null) return hitRow;
    // Every part of the recording canvas is interactive. Blank areas use the
    // nearest channel for sample timing and channel-specific labels.
    let nearestRow: number | null = null;
    let nearestDistance = Infinity;
    channelRowLayout.rowStartUnits.forEach((start, row) => {
      const distance = Math.abs(geometry.yForUnit(start + .5) - plotY);
      if (distance < nearestDistance) {
        nearestRow = row;
        nearestDistance = distance;
      }
    });
    return nearestRow;
  }, [channelRowLayout, expandedChannels, waveformVerticalViewport]);

  const channelRailRowStyle = useCallback((channel: number): React.CSSProperties | null => {
    if ((!waveformVerticalViewport || expandedChannels) && !channelRowLayout.groups.length && !channelRowLayout.fit) {
      return { gridColumn: 1, gridRow: `${channelRowLayout.rowGridLines[channel]} / span 1` };
    }
    const plotHeight = Math.max(1, channelViewportHeight - CHANNEL_RAIL_HEADER_HEIGHT);
    const geometry = channelPlotGeometry(channelRowLayout, plotHeight, expandedChannels, waveformVerticalViewport);
    const top = geometry.yForUnit(channelRowLayout.rowStartUnits[channel]);
    const bottom = top + geometry.rowHeight;
    if (!expandedChannels && (bottom <= 0 || top >= plotHeight)) return null;
    const clippedTop = expandedChannels ? top : clamp(top, 0, plotHeight);
    const clippedBottom = expandedChannels ? bottom : clamp(bottom, 0, plotHeight);
    return {
      position: "absolute",
      top: CHANNEL_RAIL_HEADER_HEIGHT + clippedTop,
      right: 0,
      left: "var(--channel-toggle-width)",
      height: Math.max(1, clippedBottom - clippedTop),
    };
  }, [channelRowLayout, channelViewportHeight, expandedChannels, waveformVerticalViewport]);

  /** Positions a group label at its visible channel block midpoint. */
  const channelGroupLabelStyle = (startRow: number, endRow: number): React.CSSProperties | null => {
    const plotHeight = Math.max(1, channelViewportHeight - CHANNEL_RAIL_HEADER_HEIGHT);
    const geometry = channelPlotGeometry(channelRowLayout, plotHeight, expandedChannels, waveformVerticalViewport);
    const midpoint = (channelRowLayout.rowStartUnits[startRow] + channelRowLayout.rowStartUnits[endRow] + 1) / 2;
    const screenMidpoint = geometry.yForUnit(midpoint);
    if (!expandedChannels && (screenMidpoint < 0 || screenMidpoint > plotHeight)) return null;
    return { position: "absolute", left: "var(--channel-toggle-width)", top: CHANNEL_RAIL_HEADER_HEIGHT + screenMidpoint, transform: "translateY(-50%)" };
  };

  const timeFromPointer = useCallback((event: { clientX: number }, element: HTMLElement, row: number, bypass = false) => {
    const rect = element.getBoundingClientRect();
    const raw = viewStart + clamp((event.clientX - rect.left) / rect.width, 0, 1) * timebase;
    const visibleStart = clamp(viewStart, 0, meta.durationSec);
    const visibleEnd = clamp(viewStart + timebase, visibleStart, meta.durationSec);
    return clamp(
      snapTime(raw, snapMode, sourceRateForDisplayRow(display, meta, row), bypass,
        sampleSnapOrigin(display, sourceRateForDisplayRow(display, meta, row))),
      visibleStart,
      visibleEnd,
    );
  }, [display, meta, snapMode, timebase, viewStart]);

  const inspectionBoxFromPointer = useCallback((
    pointer: WavePointerState,
    row: number,
    time: number,
    clientY: number,
    rect: DOMRect,
  ): InspectionBox => {
    const plotTop = clamp(CHANNEL_RAIL_HEADER_HEIGHT / Math.max(1, rect.height), 0, 1);
    const startFraction = clamp((pointer.startY - rect.top) / Math.max(1, rect.height), plotTop, 1);
    const currentFraction = clamp((clientY - rect.top) / Math.max(1, rect.height), plotTop, 1);
    const minimumHeight = Math.min(12 / Math.max(1, rect.height), Math.max(0, 1 - plotTop));
    let top = Math.min(startFraction, currentFraction);
    let bottom = Math.max(startFraction, currentFraction);
    if (bottom - top < minimumHeight) {
      const center = (top + bottom) / 2;
      top = clamp(center - minimumHeight / 2, plotTop, Math.max(plotTop, 1 - minimumHeight));
      bottom = Math.min(1, top + minimumHeight);
    }
    const startRow = Math.min(pointer.startRow, row);
    const endRow = Math.max(pointer.startRow, row);
    return {
      dragged: pointer.moved,
      start: Math.min(pointer.startTime, time),
      end: Math.max(pointer.startTime, time),
      startRow,
      endRow,
      top,
      bottom,
      channelLabels: display.labels.slice(startRow, endRow + 1),
      sourceIndices: [...new Set(display.sourceIndices.slice(startRow, endRow + 1).flat())],
    };
  }, [display.labels, display.sourceIndices]);

  const waveformZoomForInspectionBox = useCallback((range: InspectionBox, rect: DOMRect): Partial<ZoomView> => {
    const canvasHeight = Math.max(1, rect.height);
    const geometry = channelPlotGeometry(channelRowLayout, canvasHeight - CHANNEL_RAIL_HEADER_HEIGHT, expandedChannels, waveformVerticalViewport);
    const scrollTop = expandedChannels ? waveformScrollRef.current?.scrollTop ?? channelScrollOffsetRef.current : 0;
    /** Converts the coordinate into a fraction of the available range. */
    const fraction = (position: number) => clamp(geometry.unitForY(
      scrollTop + position * canvasHeight - CHANNEL_RAIL_HEADER_HEIGHT) / channelRowLayout.totalUnits, 0, 1);
    const selection = { top: fraction(range.top), bottom: fraction(range.bottom) };
    if (selection.bottom <= selection.top) return {};
    return {
      verticalViewport: selection,
      expandedChannels: false,
      channelScrollTop: 0,
    };
  }, [channelRowLayout, expandedChannels, waveformVerticalViewport]);

  const inspectionMode = boxZoomActive;

  /** Starts the configured waveform selection, inspection, or zoom interaction. */
  const onWavePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    clearChannelSelection();
    if (!displayReadoutReady || !display.data.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const pointerY = clamp(event.clientY, rect.top + CHANNEL_RAIL_HEADER_HEIGHT, rect.bottom);
    const row = channelRowFromClientY(pointerY, rect);
    if (row === null) return;
    if (playing) setPlaying(false);
    const time = timeFromPointer(event, event.currentTarget, row, event.altKey || inspectionMode);
    pointerRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: pointerY,
      startTime: time,
      startRow: row,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setCursorTime(time);
    setSpectrogramAnchor(time);
    setCursorLocked(true);
    setFocusedChannel(row);
    setChannelSelectionActive(true);
    if (inspectionMode) {
      setSelection(null);
      setInspectionDragging(true);
      setInspectionRange(inspectionBoxFromPointer(pointerRef.current, row, time, pointerY, rect));
    } else {
      setInspectionRange(null);
    }
  };

  /** Updates the active waveform gesture using the current pointer position. */
  const onWavePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!pointerRef.current || pointerRef.current.pointerId !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const pointerY = clamp(event.clientY, rect.top + CHANNEL_RAIL_HEADER_HEIGHT, rect.bottom);
    const row = channelRowFromClientY(pointerY, rect);
    if (row === null) return;
    const time = timeFromPointer(event, event.currentTarget, row, event.altKey || inspectionMode);
    if (Math.abs(event.clientX - pointerRef.current.startX) > 3
      || (inspectionMode && Math.abs(pointerY - pointerRef.current.startY) > 3)) {
      pointerRef.current.moved = true;
    }
    pendingCursorRef.current = {
      time,
      row,
      selection: pointerRef.current.moved
        ? { start: Math.min(pointerRef.current.startTime, time), end: Math.max(pointerRef.current.startTime, time) }
        : undefined,
      inspectionBox: inspectionMode && pointerRef.current.moved
        ? inspectionBoxFromPointer(pointerRef.current, row, time, pointerY, rect)
        : undefined,
    };
    if (cursorFrameRef.current !== null) return;
    cursorFrameRef.current = window.requestAnimationFrame(() => {
      const pending = pendingCursorRef.current;
      cursorFrameRef.current = null;
      if (!pending) return;
      setCursorTime(pending.time);
      setFocusedChannel(pending.row);
      setChannelSelectionActive(true);
      if (pending.inspectionBox) setInspectionRange(pending.inspectionBox);
      else if (pending.selection && !inspectionMode) setSelection(pending.selection);
    });
  };

  /** Commits the active waveform gesture and releases pointer capture. */
  const onWavePointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const pointer = pointerRef.current;
    if (!pointer || pointer.pointerId !== event.pointerId) return;
    pointerRef.current = null;
    setInspectionDragging(false);
    if (cursorFrameRef.current !== null) {
      window.cancelAnimationFrame(cursorFrameRef.current);
      cursorFrameRef.current = null;
    }
    pendingCursorRef.current = null;
    const rect = event.currentTarget.getBoundingClientRect();
    const pointerY = clamp(event.clientY, rect.top + CHANNEL_RAIL_HEADER_HEIGHT, rect.bottom);
    const row = channelRowFromClientY(pointerY, rect);
    if (row === null) return;
    const time = timeFromPointer(event, event.currentTarget, row, event.altKey || inspectionMode);
    setCursorTime(time);
    setCursorLocked(true);
    setFocusedChannel(row);
    setChannelSelectionActive(true);
    if (inspectionMode) {
      const range = inspectionBoxFromPointer(pointer, row, time, pointerY, rect);
      setSelection(null);
      setInspectionRange(range);
      const horizontalDrag = Math.abs(event.clientX - pointer.startX) > 3;
      const verticalDrag = Math.abs(pointerY - pointer.startY) > 3;
      if (horizontalDrag || verticalDrag) {
        const verticalZoom = verticalDrag ? waveformZoomForInspectionBox(range, rect) : {};
        if (horizontalDrag && range.end > range.start) zoomToTimeRange(range.start, range.end, verticalZoom, "in");
        else changeZoomView(verticalZoom, undefined, "in");
        notifyTutorialAction("waveform-zoomed");
        setToast(`Box fitted to the waveform view · ${(range.end - range.start).toFixed(2)} s × ${range.channelLabels.length} channel${range.channelLabels.length === 1 ? "" : "s"}`);
      } else {
        setToast(`Inspecting ${formatDisplayChannelLabel(display.labels[row] ?? "waveform")} at ${formatClock(time, true)} — drag a box to zoom`);
      }
    } else if (activeTool === "seizure" && !pointer.moved) {
      if (markOnset === null) {
        setMarkOnset(time);
        setToast(`Onset placed at ${formatClock(time, true)} — click offset`);
      } else if (time <= markOnset) {
        setToast("Offset must be after onset");
      } else {
        addAnnotation(LABEL_BY_ID.get("ictal")!, markOnset, time, "native", row);
        setMarkOnset(null);
        setActiveTool("cursor");
      }
    } else if (pointer.moved && Math.abs(time - pointer.startTime) > 0) {
      setSelection({ start: Math.min(pointer.startTime, time), end: Math.max(pointer.startTime, time) });
      setToast(`Selected ${Math.abs(time - pointer.startTime).toFixed(1)} s — choose a label`);
      notifyTutorialAction("time-selected");
    } else {
      setSelection(null);
      setToast(`Cursor locked at ${formatClock(time, true)} — choose an instance label or press Esc`);
      notifyTutorialAction("time-selected");
    }
  };

  /** Cancels the active waveform gesture and clears transient interaction state. */
  const onWavePointerCancel = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pointerRef.current?.pointerId !== event.pointerId) return;
    pointerRef.current = null;
    pendingCursorRef.current = null;
    setInspectionDragging(false);
    if (cursorFrameRef.current !== null) {
      window.cancelAnimationFrame(cursorFrameRef.current);
      cursorFrameRef.current = null;
    }
  };

  /** Handles the label drop. */
  const onLabelDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const labelId = event.dataTransfer.getData("application/x-neurotrace-label");
    const label = LABEL_BY_ID.get(labelId);
    if (!label) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();
    if (event.clientX < canvasRect.left || event.clientX > canvasRect.right
      || event.clientY < canvasRect.top
      || event.clientY > canvasRect.bottom) {
      setDragGhost(null);
      setToast("Drop labels in the recording area");
      return;
    }
    const row = channelRowFromClientY(event.clientY, canvasRect);
    if (row === null) {
      setDragGhost(null);
      return;
    }
    const time = timeFromPointer(event, canvas, row, event.altKey);
    const intent: PlacementIntent = label.geometry === "session"
      ? "native"
      : label.category === "Context"
        ? selection
          ? "context-window"
          : "context-instance"
        : selection
          ? "windowed"
          : "instance";
    setFocusedChannel(row);
    setChannelSelectionActive(true);
    addAnnotation(label, selection?.start ?? time, selection?.end, intent, row);
    setDragGhost(null);
  };

  /** Handles the label drag over. */
  const onLabelDragOver = (event: DragEvent<HTMLDivElement>) => {
    const labelId = event.dataTransfer.types.includes("application/x-neurotrace-label") ? "drag" : "";
    const canvas = canvasRef.current;
    if (labelId && canvas) {
      const canvasRect = canvas.getBoundingClientRect();
      if (event.clientX < canvasRect.left || event.clientX > canvasRect.right
        || event.clientY < canvasRect.top
        || event.clientY > canvasRect.bottom) {
        setDragGhost(null);
        return;
      }
      event.preventDefault();
      const row = channelRowFromClientY(event.clientY, canvasRect);
      if (row === null) {
        setDragGhost(null);
        return;
      }
      setDragGhost((current) => ({ labelId: current?.labelId ?? "", time: timeFromPointer(event, canvas, row, event.altKey) }));
    }
  };

  // Tracks pointer motion and commits or cancels the annotation drag.
  useEffect(() => {
    /** Applies the preview. */
    const applyPreview = () => {
      const drag = dragAnnotationRef.current;
      const patches = pendingAnnotationDragRef.current;
      dragFrameRef.current = null;
      if (!drag || !patches) return;
      setAnnotationDragPreview({ patches });
    };
    /** Handles the move. */
    const onMove = (event: PointerEvent) => {
      const drag = dragAnnotationRef.current;
      const timeline = timelineRef.current;
      if (!drag || !timeline) return;
      const delta = ((event.clientX - drag.originX) / timeline.getBoundingClientRect().width) * timebase;
      if (drag.mode === "move" && drag.originals.length > 1) {
        const dragSampleRate = annotationTimingSampleRate(drag.original, display, meta, focusedChannel);
        const snappedDelta = snapTime(drag.original.start + delta, snapMode, dragSampleRate, false, drag.original.sourceTimeOffsetSec ?? 0) - drag.original.start;
        const earliest = Math.min(...drag.originals.map((item) => item.start));
        const latest = Math.max(...drag.originals.map((item) => item.end));
        const sharedDelta = clamp(snappedDelta, -earliest, meta.durationSec - latest);
        const patches = Object.fromEntries(drag.originals.map((item) => [item.id, {
          start: item.start + sharedDelta,
          end: item.end + sharedDelta,
          track: item.track,
          geometry: annotationGeometry(item),
        } satisfies AnnotationDragPatch]));
        pendingAnnotationDragRef.current = patches;
        drag.moved = Math.abs(sharedDelta) > 1e-9;
        if (dragFrameRef.current === null) dragFrameRef.current = window.requestAnimationFrame(applyPreview);
        return;
      }
      const label = LABEL_BY_ID.get(drag.original.labelId);
      const originalGeometry = annotationGeometry(drag.original);
      const dragSampleRate = annotationTimingSampleRate(drag.original, display, meta, focusedChannel);
      let geometry = originalGeometry;
      let track = drag.original.track;
      if (drag.mode === "move" && ["instance", "windowed"].includes(drag.original.track)) {
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-track-id]")?.dataset.trackId;
        if (target === "instance" || target === "windowed") {
          track = target;
          geometry = target === "instance" ? "point" : "interval";
        }
      }
      const duration = geometry === "point"
        ? 0
        : drag.original.track === "instance" && track === "windowed"
          ? Math.min(
            meta.durationSec,
            Math.max(1, Math.min(label?.defaultDuration ?? 5, timebase / 4)),
          )
          : drag.original.end - drag.original.start;
      let start = drag.original.start;
      let end = drag.original.end;
      if (drag.mode === "move") {
        start = clamp(snapTime(drag.original.start + delta, snapMode, dragSampleRate, false, drag.original.sourceTimeOffsetSec ?? 0), 0, Math.max(0, meta.durationSec - duration));
        end = geometry === "point" ? start : start + duration;
      } else if (drag.mode === "start") {
        start = clamp(snapTime(drag.original.start + delta, snapMode, dragSampleRate, false, drag.original.sourceTimeOffsetSec ?? 0), 0, end - (geometry === "point" ? 0 : 0.1));
      } else {
        end = clamp(snapTime(drag.original.end + delta, snapMode, dragSampleRate, false, drag.original.sourceTimeOffsetSec ?? 0), start + (geometry === "point" ? 0 : 0.1), meta.durationSec);
      }
      const normalized = normalizeAnnotationGeometry({ ...drag.original, start, end, track, geometry }, meta.durationSec);
      pendingAnnotationDragRef.current = {
        [drag.id]: {
          start: normalized.start,
          end: normalized.end,
          track: normalized.track,
          geometry: normalized.geometry,
        },
      };
      drag.moved = normalized.start !== drag.original.start
        || normalized.end !== drag.original.end
        || normalized.track !== drag.original.track
        || normalized.geometry !== drag.original.geometry;
      if (dragFrameRef.current === null) dragFrameRef.current = window.requestAnimationFrame(applyPreview);
    };
    /** Handles the up. */
    const onUp = () => {
      const drag = dragAnnotationRef.current;
      if (!drag) return;
      if (dragFrameRef.current !== null) {
        window.cancelAnimationFrame(dragFrameRef.current);
        dragFrameRef.current = null;
      }
      const patches = pendingAnnotationDragRef.current;
      if (drag.moved && patches) {
        undoRef.current.push({
          annotations: drag.snapshot,
          candidates: candidatesRef.current,
          activeCandidate: activeCandidateIndexRef.current,
        });
        if (undoRef.current.length > 100) undoRef.current.shift();
        redoRef.current = [];
        const changedAt = new Date().toISOString();
        const reopenedCandidateIds = new Set(drag.originals.flatMap((item) =>
          patches[item.id] && item.candidateId && item.status === "committed" ? [item.candidateId] : []));
        setAnnotations((current) => current.map((item) => {
          const patch = patches[item.id];
          return patch
            ? normalizeAnnotationGeometry({ ...item, ...patch, status: item.status === "committed" ? "draft" : item.status, revision: item.revision + 1, updatedAt: changedAt }, meta.durationSec)
            : item;
        }));
        reopenCandidateReviews(reopenedCandidateIds);
        const primaryPatch = patches[drag.id];
        if (drag.originals.length > 1) {
          setToast(`${drag.originals.length} selected labels moved together`);
        } else if (primaryPatch?.track !== drag.original.track) {
          setToast(primaryPatch.track === "instance"
            ? "Converted to a single-moment instance label"
            : "Converted to a windowed duration label");
        }
      }
      setAnnotationDragPreview(null);
      pendingAnnotationDragRef.current = null;
      dragAnnotationRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (dragFrameRef.current !== null) window.cancelAnimationFrame(dragFrameRef.current);
    };
  }, [display, focusedChannel, meta, reopenCandidateReviews, snapMode, timebase]);

  /** Starts the annotation drag. */
  const startAnnotationDrag = (event: ReactPointerEvent, item: Annotation, mode: "move" | "start" | "end") => {
    event.preventDefault();
    event.stopPropagation();
    setSelectedAnnotationId(item.id);
    notifyTutorialAction("annotation-inspected");
    const moveGroup = mode === "move" && selectedAnnotationIds.has(item.id) && selectedAnnotationIds.size > 1;
    const originals = moveGroup
      ? annotationsRef.current.filter((annotation) => selectedAnnotationIds.has(annotation.id) && annotationGeometry(annotation) !== "session")
      : [{ ...item }];
    if (!moveGroup) setSelectedAnnotationIds(new Set([item.id]));
    if (originals.some((annotation) => annotation.candidateId && annotation.status === "committed")) {
      setToast("Accepted source-event marks are locked — use Revise marks before dragging them");
      return;
    }
    if (annotationGeometry(item) === "session") {
      setToast("Entire-session labels always span the full recording");
      return;
    }
    pendingAnnotationDragRef.current = null;
    setAnnotationDragPreview(null);
    dragAnnotationRef.current = { id: item.id, mode, originX: event.clientX, original: { ...item }, originals, snapshot: annotationsRef.current, moved: false };
  };

  /** Handles the timeline pointer down. */
  const onTimelinePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!labelsVisible) return;
    const target = event.target as HTMLElement;
    if (event.button !== 0 || target.closest("[data-annotation-id], button")) return;
    event.preventDefault();
    annotationSelectionRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      selectedIds: new Set(),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    const timelineRect = event.currentTarget.getBoundingClientRect();
    setSelectedAnnotationId(null);
    setSelectedAnnotationIds(new Set());
    setAnnotationSelectionBox({ left: event.clientX - timelineRect.left, top: event.clientY - timelineRect.top, width: 0, height: 0 });
  };

  /** Handles the timeline pointer move. */
  const onTimelinePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const selectionDrag = annotationSelectionRef.current;
    const timeline = timelineRef.current;
    if (!selectionDrag || !timeline || selectionDrag.pointerId !== event.pointerId) return;
    const timelineRect = timeline.getBoundingClientRect();
    const leftClient = Math.min(selectionDrag.startClientX, event.clientX);
    const rightClient = Math.max(selectionDrag.startClientX, event.clientX);
    const topClient = Math.min(selectionDrag.startClientY, event.clientY);
    const bottomClient = Math.max(selectionDrag.startClientY, event.clientY);
    const box = {
      left: clamp(leftClient - timelineRect.left, 0, timelineRect.width),
      top: clamp(topClient - timelineRect.top, 0, timelineRect.height),
      width: Math.max(0, Math.min(rightClient, timelineRect.right) - Math.max(leftClient, timelineRect.left)),
      height: Math.max(0, Math.min(bottomClient, timelineRect.bottom) - Math.max(topClient, timelineRect.top)),
    };
    setAnnotationSelectionBox(box);
    if (box.width < 3 && box.height < 3) return;
    const nextIds = new Set<string>();
    timeline.querySelectorAll<HTMLElement>("[data-annotation-id]").forEach((element) => {
      const rect = element.getBoundingClientRect();
      const intersects = rect.right >= leftClient
        && rect.left <= rightClient
        && rect.bottom >= topClient
        && rect.top <= bottomClient;
      if (intersects && element.dataset.annotationId) nextIds.add(element.dataset.annotationId);
    });
    selectionDrag.selectedIds = nextIds;
    setSelectedAnnotationIds(nextIds);
    setSelectedAnnotationId(nextIds.values().next().value ?? null);
  };

  /** Handles the timeline pointer up. */
  const onTimelinePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const selectionDrag = annotationSelectionRef.current;
    if (!selectionDrag || selectionDrag.pointerId !== event.pointerId) return;
    annotationSelectionRef.current = null;
    setAnnotationSelectionBox(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const selectedCount = selectionDrag.selectedIds.size;
    setToast(selectedCount
      ? `${selectedCount} label${selectedCount === 1 ? "" : "s"} selected — drag, use arrows, or press Delete`
      : "No labels inside selection box");
  };

  // Updates group spacing during a pointer drag and releases the active pointer on completion.
  useEffect(() => {
    /** Handles the move. */
    const onMove = (event: PointerEvent) => {
      const gap = channelGapResizeRef.current;
      if (gap) {
        setChannelGroupGap(normalizeChannelGroupGap(gap.startGap + event.clientY - gap.startY));
        return;
      }
      const resize = contextResizeRef.current;
      if (!resize) return;
      setContextTrackHeightOverride(clamp(resize.startHeight - (event.clientY - resize.startY), 44, 420));
    };
    /** Handles the up. */
    const onUp = () => {
      channelGapResizeRef.current = null;
      contextResizeRef.current = null;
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

  const jumpTo = useCallback((time: number) => {
    const start = clamp(time - timebase / 2, 0, Math.max(0, meta.durationSec - timebase));
    commitViewStart(start);
    setCursorTime(time);
  }, [commitViewStart, meta.durationSec, timebase]);

  const onViewerWheel = useCallback((event: WheelEvent) => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const viewerRect = viewer.getBoundingClientRect();
    const waveformShell = event.target instanceof Element ? event.target.closest(".waveform-wrap") : null;
    const canvasShell = event.target instanceof Element ? event.target.closest(".canvas-shell") : null;
    const spectrogramShell = event.target instanceof Element ? event.target.closest(".spectrogram-canvas-shell") : null;
    const rect = (canvasShell ?? spectrogramShell)?.getBoundingClientRect() ?? viewerRect;
    if (spectrogramShell && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      zoomWheelDeltaRef.current += event.deltaY;
      zoomWheelAnchorRef.current = viewStart
        + clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0, 1) * timebase;
      if (zoomWheelFrameRef.current === null) {
        zoomWheelFrameRef.current = window.requestAnimationFrame(() => {
          const boundedDelta = clamp(zoomWheelDeltaRef.current, -120, 120);
          zoomWheelDeltaRef.current = 0;
          zoomWheelFrameRef.current = null;
          const direction = boundedDelta < 0 ? -1 : 1;
          setTimeWindow(zoomViewRef.current.timebase + direction * WINDOW_ZOOM_STEP_SECONDS, zoomWheelAnchorRef.current, "wheel");
          notifyTutorialAction("waveform-zoomed");
        });
      }
      return;
    }
    const overExpandedChannels = expandedChannels
      && event.target instanceof Element
      && Boolean(event.target.closest(".waveform-wrap.channel-scroll-mode"));
    if (overExpandedChannels && Math.abs(event.deltaY) > Math.abs(event.deltaX) && !event.shiftKey) {
      return;
    }
    const verticalWaveformGesture = waveformVerticalViewport
      && waveformShell
      && Math.abs(event.deltaY) > Math.abs(event.deltaX)
      && !event.shiftKey;
    if (verticalWaveformGesture) {
      event.preventDefault();
      const waveformRect = waveformShell.getBoundingClientRect();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? waveformRect.height : 1;
      const plotHeight = Math.max(1, waveformRect.height - CHANNEL_RAIL_HEADER_HEIGHT);
      setWaveformVerticalViewport((current) => current
        ? panVerticalViewport(current, event.deltaY * unit / plotHeight)
        : current);
      return;
    }
    event.preventDefault();
    const rawDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.width : 1;
    wheelDeltaRef.current += rawDelta * unit;
    wheelWidthRef.current = Math.max(1, rect.width);
    if (wheelFrameRef.current !== null) return;
    wheelFrameRef.current = window.requestAnimationFrame(() => {
      const seconds = (wheelDeltaRef.current / wheelWidthRef.current) * timebase;
      wheelDeltaRef.current = 0;
      wheelFrameRef.current = null;
      previewViewStartSafe((current) => current + seconds);
      if (seconds !== 0) notifyTutorialAction(spectrogramShell ? "spectrogram-panned" : "waveform-panned");
      clearWheelPanSettle();
      wheelPanSettleTimerRef.current = window.setTimeout(() => {
        wheelPanSettleTimerRef.current = null;
        setSignalViewStart(wheelPanTargetRef.current);
      }, WHEEL_PAN_SETTLE_MS);
    });
  }, [clearWheelPanSettle, expandedChannels, previewViewStartSafe, setTimeWindow, timebase, viewStart, waveformVerticalViewport]);

  // Keeps the wheel listener pointed at the current viewport handler.
  useLayoutEffect(() => {
    viewerWheelRef.current = onViewerWheel;
  }, [onViewerWheel]);

  // Attaches wheel navigation while the recording view is mounted.
  useEffect(() => {
    if (!hasRecording) return;
    const viewer = viewerRef.current;
    if (!viewer) return;
    /** Handles the wheel. */
    const handleWheel = (event: WheelEvent) => viewerWheelRef.current(event);
    viewer.addEventListener("wheel", handleWheel, { passive: false, capture: true });
    return () => viewer.removeEventListener("wheel", handleWheel, { capture: true });
  }, [activeSessionContentView, hasRecording]);

  // Cancels pending wheel frames and settle timers when the workspace unmounts.
  useEffect(() => () => {
    if (wheelFrameRef.current !== null) window.cancelAnimationFrame(wheelFrameRef.current);
    clearWheelPanSettle();
    if (zoomWheelFrameRef.current !== null) window.cancelAnimationFrame(zoomWheelFrameRef.current);
    if (channelScrollFrameRef.current !== null) window.cancelAnimationFrame(channelScrollFrameRef.current);
    if (cursorFrameRef.current !== null) window.cancelAnimationFrame(cursorFrameRef.current);
  }, [clearWheelPanSettle]);

  const selectCandidate = useCallback((index: number) => {
    if (!candidates[index]) return;
    setActiveCandidate(index);
    setCandidates((items) => items.map((item, itemIndex) => {
      if (itemIndex === index && (item.status === "queued" || item.status === "active")) return { ...item, status: "active" };
      if (itemIndex !== index && item.status === "active") return { ...item, status: "queued" };
      return item;
    }));
    jumpTo(candidates[index].time);
  }, [candidates, jumpTo]);

  const jumpToDirectoryEvent = useCallback((event: DirectoryTimedEvent, incomplete = 0) => {
    const duration = sourceRef.current.meta.durationSec;
    if (!Number.isFinite(event.timeSec) || event.timeSec < 0 || event.timeSec >= duration) {
      setToast("This event falls outside the recording.");
      return;
    }
    /** Checks whether the supplied values satisfy the matching rule. */
    const matches = (label: string, time: number) => label === event.label && Math.abs(time - event.timeSec) < 1e-6;
    const index = candidatesRef.current.findIndex((candidate) => matches(candidate.label, candidate.time));
    if (index >= 0) {
      setActiveCandidate(index);
      setCandidates((current) => current.map((candidate, candidateIndex) => {
        if (candidateIndex === index && candidate.status === "queued") return { ...candidate, status: "active" };
        if (candidateIndex !== index && candidate.status === "active") return { ...candidate, status: "queued" };
        return candidate;
      }));
    }
    const label = annotationsRef.current.find((item) => matches(annotationLabel(item)?.name ?? item.labelId, item.start));
    setSelectedAnnotationId(label?.id ?? null);
    setSelectedAnnotationIds(new Set(label ? [label.id] : []));
    setPlaying(false);
    setSelection(null);
    setInspectionRange(null);
    setMarkOnset(null);
    setActiveTool("cursor");
    pendingEdfReviewNavigationRef.current = null;
    const window = zoomViewRef.current.timebase;
    commitViewStart(clamp(event.timeSec - window / 2, 0, Math.max(0, duration - window)));
    setCursorTime(event.timeSec);
    setCursorLocked(true);
    setToast(`${event.label} · ${formatClock(event.timeSec, true)}${incomplete ? " · Some recordings could not be fully checked" : ""}`);
  }, [commitViewStart]);

  // Jumps to a queued directory event when its target session is ready.
  useEffect(() => {
    if (!directoryEventArrival || directoryEventArrival.sessionId !== activeSessionId
      || !hasRecording || verifyingSource || importBusy) return;
    const source = sourceRef.current;
    let canceled = false;
    /** Waits for source annotations before selecting the pending directory event. */
    const arrive = async () => {
      if (source instanceof EDFSource) await source.loadAnnotations().catch(() => undefined);
      if (canceled || source !== sourceRef.current) return;
      jumpToDirectoryEvent(directoryEventArrival.event, directoryEventArrival.incomplete);
      setDirectoryEventArrival(null);
    };
    // Let the incoming tab publish its restored view and candidates first.
    const frame = window.requestAnimationFrame(() => void arrive());
    return () => { canceled = true; window.cancelAnimationFrame(frame); };
  }, [activeSessionId, directoryEventArrival, hasRecording, importBusy, jumpToDirectoryEvent, verifyingSource]);

  const updateActiveCandidateReview = useCallback((patch: Partial<Pick<Candidate, "ictalChannels" | "badChannels" | "legacyConfidence" | "confidence">>) => {
    if (!activeCandidateItem || ["reviewed", "skipped", "conflict"].includes(activeCandidateItem.status)) return;
    setCandidates((items) => items.map((item) => item.id === activeCandidateItem.id ? { ...item, ...patch } : item));
  }, [activeCandidateItem]);

  const beginActiveCandidateMarking = useCallback(() => {
    if (!activeCandidateItem) return;
    if (!reviewer.trim()) {
      setToast("Enter reviewer initials before marking this source event");
      return;
    }
    if (["reviewed", "skipped", "conflict"].includes(activeCandidateItem.status)
      && !window.confirm("Reopen this completed source-event decision for revision? The next acceptance will record a new reviewer timestamp.")) {
      setToast("Revision canceled — the completed source-event decision is unchanged");
      return;
    }
    if (activeCandidateAnnotation?.status === "committed") {
      updateAnnotation(activeCandidateAnnotation.id, { status: "draft" }, true, true);
      setSelectedAnnotationId(activeCandidateAnnotation.id);
      setSelectedAnnotationIds(new Set([activeCandidateAnnotation.id]));
      setShowAnnotationEditor(true);
      setToast("Decision reopened — edit the accepted interval, then save a new revision");
      return;
    }
    if (activeCandidateAnnotation) {
      commitMutation((items) => items.filter((item) => item.id !== activeCandidateAnnotation.id));
    }
    setCandidates((items) => items.map((item, index) => {
      if (index === activeCandidate) return { ...item, status: "active", reviewedAt: undefined };
      return item.status === "active" ? { ...item, status: "queued" } : item;
    }));
    jumpTo(activeCandidateItem.time);
    setSelection(null);
    setSelectedAnnotationId(null);
    setSelectedAnnotationIds(new Set());
    setMarkOnset(null);
    setActiveTool("seizure");
    setToast(`Source event ${activeCandidate + 1}/${candidates.length}: click seizure onset, then offset`);
  }, [activeCandidate, activeCandidateAnnotation, activeCandidateItem, candidates.length, commitMutation, jumpTo, reviewer, updateAnnotation]);

  const skipActiveCandidate = useCallback(() => {
    if (!activeCandidateItem) return;
    if (!reviewer.trim()) {
      setToast("Enter reviewer initials before skipping this source event");
      return;
    }
    commitMutation((items) => activeCandidateAnnotation?.status === "draft"
      ? items.filter((item) => item.id !== activeCandidateAnnotation.id)
      : items);
    const reviewedAt = new Date().toISOString();
    setCandidates((items) => items.map((item) =>
      item.id === activeCandidateItem.id ? {
        ...item,
        status: "skipped",
        reviewedAt,
        reviewerInitials: reviewer.trim().toUpperCase(),
      } : item));
    setMarkOnset(null);
    setActiveTool("cursor");
    setSelection(null);
    setSelectedAnnotationId(null);
    setSelectedAnnotationIds(new Set());
    const next = advanceFromCandidate(activeCandidateItem.id);
    setToast(next ? `Skipped · next event: ${next.label}` : "Skipped · no unresolved source events remain");
  }, [activeCandidateAnnotation, activeCandidateItem, advanceFromCandidate, commitMutation, reviewer]);

  const acceptActiveCandidate = useCallback(() => {
    if (!activeCandidateItem) return;
    if (!reviewer.trim()) {
      setToast("Enter reviewer initials before accepting this source event");
      return;
    }
    if (!activeCandidateAnnotation) {
      setToast("Mark onset and offset before accepting this source event");
      return;
    }
    setSelectedAnnotationId(activeCandidateAnnotation.id);
    setSelectedAnnotationIds(new Set([activeCandidateAnnotation.id]));
    if (activeCandidateAnnotation.status === "committed") {
      const latestRevision = activeCandidateAnnotation.revisions?.[activeCandidateAnnotation.revisions.length - 1];
      setCandidates((items) => items.map((item) => item.id === activeCandidateItem.id ? {
        ...item,
        status: "reviewed",
        reviewedAt: item.reviewedAt ?? latestRevision?.committedAt ?? activeCandidateAnnotation.updatedAt,
        reviewerInitials: item.reviewerInitials || latestRevision?.reviewer || activeCandidateAnnotation.reviewer,
      } : item));
      const next = advanceFromCandidate(activeCandidateItem.id);
      setToast(next ? `Accepted · next event: ${next.label}` : "Accepted · no unresolved source events remain");
      notifyTutorialAction("source-review-accepted");
      return;
    }
    commitAnnotation(activeCandidateAnnotation, false, true);
  }, [activeCandidateAnnotation, activeCandidateItem, advanceFromCandidate, commitAnnotation, reviewer]);

  const selectInstanceQueueEntry = useCallback((index: number) => {
    const entry = instanceQueueEntries[index];
    if (!entry) return;
    const filteredIndex = filteredQueueEntries.findIndex((item) => item.index === index);
    setQueueLimit((limit) => Math.max(limit, filteredIndex + 1));
    if (entry.kind === "candidate") {
      const candidateIndex = candidates.findIndex((item) => item.id === entry.id);
      if (candidateIndex >= 0) selectCandidate(candidateIndex);
      setSelectedAnnotationId(null);
      setSelectedAnnotationIds(new Set());
      setToast(`File event: ${entry.label}`);
      return;
    }
    const annotation = annotations.find((item) => item.id === entry.id);
    if (!annotation) return;
    setSelectedAnnotationId(annotation.id);
    setSelectedAnnotationIds(new Set([annotation.id]));
    setCursorTime(annotation.start);
    setCursorLocked(true);
    jumpTo(annotation.start);
    setToast(`${entry.detail}: ${entry.label}`);
  }, [annotations, candidates, filteredQueueEntries, instanceQueueEntries, jumpTo, selectCandidate]);

  const loadSource = useCallback(async (
    source: SignalSource,
    file: File,
    interpretation?: Record<string, unknown>,
    importContext?: SourceImportContext,
    keepSeparateSession = false,
  ) => {
    const targetSessionId = activeSessionId;
    const reviewTab = sessionTabs.find((tab) => tab.id === targetSessionId);
    const reviewFolder = reviewTab?.directoryId ? directoryCatalogWorkspacesRef.current.get(reviewTab.directoryId) : undefined;
    const managedReview = reviewTab?.directoryRecordingId && reviewFolder?.sessions.get(reviewTab.directoryRecordingId)?.files.includes(file)
      ? reviewFolder.review : undefined;
    const savedReview = managedReview && reviewTab?.directoryRecordingId ? managedReview.recordings[reviewTab.directoryRecordingId] : undefined;
    if (importContext?.csvReviewRows?.length) sourceReviewCsvRowsRef.current.set(source, importContext.csvReviewRows);
    if (keepSeparateSession) {
      // Separate recovery state as well as tabs for identical bytes at distinct
      // session paths. This key is stable when the same directory is reselected.
      interpretation = { ...interpretation, directory_session_path: relativeFilePath(file),
        ...(managedReview ? { review_instance: managedReview.instanceId } : {}) };
    }
    const nextMeta = sourceMeta(source);
    const projectReviewPreview = pendingProjectImportRef.current?.review;
    storeActiveSession();
    cancelPendingViewFrames();
    const previousSnapshot = sessionSnapshotsRef.current.get(targetSessionId);
    sourceVerificationAbortRef.current?.abort(new DOMException("Recording load superseded", "AbortError"));
    const verificationAbortController = new AbortController();
    sourceVerificationAbortRef.current = verificationAbortController;
    /** Ensures the verification active. */
    const ensureVerificationActive = () => {
      if (!verificationAbortController.signal.aborted) return;
      throw verificationAbortController.signal.reason
        ?? new DOMException("Recording load canceled", "AbortError");
    };
    const recommendedChannels = (Array.isArray(nextMeta.recommendedDisplayChannels)
      ? nextMeta.recommendedDisplayChannels
      : nextMeta.channelLabels.slice(0, 18).map((_, index) => index))
      .filter((index) => Number.isInteger(index) && index >= 0 && index < nextMeta.channelLabels.length);

    // Install the source and restore local drafts before allowing edits. This
    // short setup does not read the full recording or wait for its overview.
    sourceVerificationRef.current = true;
    displayPreviewReadyRef.current = false;
    setVerifyingSource(true);
    sourceRef.current = source;
    setActiveRecordingOverview(recordingOverviewCacheRef.current.get(source));
    setHasRecording(true);
    setPrimaryFile(importContext?.primaryFile ?? file);
    setUploadedFileInputs(importContext?.uploadedFileInputs ?? [file]);
    setCompanionBundle(importContext?.companionBundle ?? emptyBidsCompanionBundle());
    setMeta(nextMeta);
    setSessionKey(`opening:${nextMeta.id}`);
    setRawSourceHash("");
    setSourceHash("");
    setSourceInterpretation(interpretation ?? null);
    setSelectedChannels(new Set(recommendedChannels));
    setChannelSelectionActive(false);
    setSpectrogramState(null);
    setSpectrogramAnchor(null);
    setSpectrogramChannels([]);
    // Do not clear cross-session LRUs here; entries are source-keyed and their
    // global byte ceilings evict the least-recently used recording as needed.
    setDisplay(EMPTY_DISPLAY);
    commitViewStart(0);
    setGain(1);
    setMontage("referential");
    setAnatomicalGroups(true);
    setFilters({ ...DEFAULT_FILTERS });
    setCursorTime(0);
    setCursorLocked(false);
    setSelection(null);
    setInspectionRange(null);
    setInspectionDragging(false);
    setWaveformVerticalViewport(null);
    setMarkOnset(null);
    setActiveTool("cursor");
    setAnnotationDragPreview(null);
    setTimebase(Math.min(20, Math.max(5, nextMeta.durationSec)));
    setWindowDraftUnit("s");
    setWindowDraftValue(null);
    setExpandedChannels(recommendedChannels.length > 10);
    setChannelGroupGap(null);
    setChannelFitRestore(null);
    setCandidates([]);
    setActiveCandidate(0);
    setSelectedAnnotationId(null);
    setSelectedAnnotationIds(new Set());
    setReviewer("");
    /** Publishes the label preview. */
    const publishLabelPreview = () => {
      if (verificationAbortController.signal.aborted || sourceRef.current !== source
        || activeSessionIdRef.current !== targetSessionId || !sourceVerificationRef.current) return;
      const preview = previewSourceAnnotations(source, importContext?.importedAnnotations ?? [], projectReviewPreview);
      nextMeta.warnings = [...new Set([...nextMeta.warnings, ...source.meta.warnings, ...preview.warnings])];
      annotationsRef.current = preview.annotations;
      setAnnotations(preview.annotations);
      setMeta({ ...nextMeta, warnings: [...nextMeta.warnings] });
    };
    publishLabelPreview();
    recordingLabelsImportedRef.current = false;
    setQueueLimit(100);
    undoRef.current = [];
    redoRef.current = [];
    zoomGestureRef.current = {};
    pendingZoomScrollRef.current = 0;
    setSpectrogramFrequencyRange({ min: 0, max: 150 });
    setShowImport(false);

    setToast("Opening recording…");
    try {
    // Local file metadata and the chosen interpretation identify browser drafts.
    // No recording bytes are hashed, and the overview is not part of this load.
    const interpretationHash = localRecordingIdentity(file, {
      ...sourceIdentityInterpretation(interpretation), signal_source: nextMeta.id,
    }, importContext?.companionMatFile);
    ensureVerificationActive();
    const nextKey = interpretationHash;
    // Directory entries represent distinct session paths, even if their sample
    // bytes are identical. Do not merge another entry's companions or labels.
    // Embedded projects must finish loading into this tab before their saved
    // review is applied; a duplicate-tab redirect would interrupt that restore.
    const duplicateEntry = !keepSeparateSession && !pendingProjectImportRef.current && [...sessionSnapshotsRef.current.entries()].find(([id, snapshot]) =>
      id !== targetSessionId && snapshot.hasRecording && snapshot.sourceHash === interpretationHash);
    if (duplicateEntry) {
      const [duplicateId, duplicateSnapshot] = duplicateEntry;
      if (importContext) {
        const mergedInputs = mergeSelectedFiles(duplicateSnapshot.uploadedFileInputs, importContext.uploadedFileInputs);
        const mergedBundle = await analyzeBidsCompanions(mergedInputs, {
          recordingFile: duplicateSnapshot.primaryFile ?? file,
          channelCount: duplicateSnapshot.source.meta.channelCount,
          channelLabels: duplicateSnapshot.source.meta.channelLabels,
        });
        applyCompanionBundleToMeta(duplicateSnapshot.source.meta, mergedBundle);
        const imported = bidsEventAnnotations(
          mergedBundle,
          duplicateSnapshot.source.meta.durationSec,
          duplicateSnapshot.source.meta.channelLabels,
        );
        const existingIds = new Set(duplicateSnapshot.annotations.map((annotation) => annotation.id));
        duplicateSnapshot.primaryFile = duplicateSnapshot.primaryFile ?? file;
        duplicateSnapshot.uploadedFileInputs = mergedInputs;
        duplicateSnapshot.companionBundle = mergedBundle;
        duplicateSnapshot.meta = {
          ...duplicateSnapshot.source.meta,
          channelLabels: [...duplicateSnapshot.source.meta.channelLabels],
          warnings: [...duplicateSnapshot.source.meta.warnings],
          details: { ...(duplicateSnapshot.source.meta.details ?? {}) },
        };
        duplicateSnapshot.annotations = [
          ...duplicateSnapshot.annotations,
          ...imported.filter((annotation) => !existingIds.has(annotation.id)),
        ];
      }
      if (sourceVerificationAbortRef.current === verificationAbortController) {
        sourceVerificationAbortRef.current = null;
      }
      sourceVerificationRef.current = false;
      setVerifyingSource(false);
      setActiveSessionId(duplicateId);
      applySessionSnapshot(duplicateSnapshot);
      setToast("That recording is already open — switched to its existing session");
      return false;
    }
    let restored: Annotation[] = [];
    let restoredCandidates: Candidate[] = [];
    let restoredActiveCandidate = 0;
    let restoredReviewer: string | null = null;
    let restoredMatlabExportIdentity: MatlabExportIdentity | null = null;
    let recordingLabelsImported = false;
    let recoveryWarning: string | null = null;
    const draftKey = `neurotrace:draft:${nextKey}`;
    /** Restores the draft. */
    const restoreDraft = () => {
      const cached = localStorage.getItem(draftKey);
      if (cached) {
        restored = parseRecoveryDraft(cached, nextMeta.durationSec, nextMeta.channelLabels.length);
        return true;
      }
      return false;
    };
    /** Keeps unreadable recovery text available instead of overwriting it. */
    const preserveUnreadableRecovery = (kind: "project" | "draft", raw: string) => {
      try {
        localStorage.setItem(`neurotrace:unreadable-${kind}:${nextKey}:${Date.now()}`, raw);
        return true;
      } catch {
        return false;
      }
    };
    let projectJson: string | null = null;
    let recoveryReadable = true;
    try {
      projectJson = managedReview ? savedReview ? JSON.stringify(savedReview.review) : null : localStorage.getItem(`neurotrace:project:${nextKey}`);
    } catch {
      recoveryReadable = false;
      recoveryWarning = "Local recovery is unavailable in this browser. This recording opened without recovered labels.";
    }
    if (!recoveryReadable) {
      // The recording can still open; the status message tells the reviewer that recovery was skipped.
    } else if (projectJson) {
      try {
        const project = parseRecoveryProject(projectJson, nextMeta.durationSec, nextMeta.channelLabels.length);
        restored = project.annotations;
        restoredCandidates = project.candidates;
        restoredActiveCandidate = project.activeCandidate;
        restoredReviewer = project.reviewer;
        restoredMatlabExportIdentity = project.matlabExportIdentity;
        recordingLabelsImported = project.recordingLabelsImported;
      } catch {
        if (managedReview) throw new Error("Saved annotations could not be validated for this recording.");
        const preserved = preserveUnreadableRecovery("project", projectJson);
        try {
          const usedDraft = restoreDraft();
          recoveryWarning = usedDraft
            ? `The saved project could not be verified${preserved ? " and was preserved" : ""}; valid draft labels were recovered instead.`
            : `The saved project could not be verified${preserved ? " and was preserved" : ""}; this recording opened without recovered labels.`;
        } catch {
          const cached = localStorage.getItem(draftKey);
          if (cached) preserveUnreadableRecovery("draft", cached);
          recoveryWarning = `Saved project and draft labels could not be verified${preserved ? "; the project was preserved for support" : ""}. This recording opened without recovered labels.`;
        }
      }
    } else if (!managedReview) {
      try {
        restoreDraft();
      } catch {
        const cached = localStorage.getItem(draftKey);
        const preserved = cached ? preserveUnreadableRecovery("draft", cached) : false;
        recoveryWarning = `Saved draft labels could not be verified${preserved ? " and were preserved for support" : ""}. This recording opened without recovered labels.`;
      }
    }
    const detectedLabels = recordingLabelAnnotations(detectedRecordingLabels(source), nextMeta.durationSec, nextMeta.channelLabels);
    restored = mergeRecordingLabels<Annotation>(restored, detectedLabels.annotations, recordingLabelsImported);
    nextMeta.warnings = [...new Set([...nextMeta.warnings, ...detectedLabels.warnings])];
    if (importContext) {
      const restoredIds = new Set(restored.map((annotation) => annotation.id));
      restored = [
        ...restored,
        ...importContext.importedAnnotations.filter((annotation) => !restoredIds.has(annotation.id)),
      ];
    }
    if (activeSessionIdRef.current !== targetSessionId) {
      throw new Error("The active session changed while the recording was opening. Load it again in the intended tab.");
    }
    pendingEdfReviewNavigationRef.current = source instanceof EDFSource && !pendingProjectImportRef.current && !savedReview ? source : null;
    sourceVerificationRef.current = false;
    if (sourceVerificationAbortRef.current === verificationAbortController) {
      sourceVerificationAbortRef.current = null;
    }
    setVerifyingSource(false);
    detachDirectorySession(targetSessionId, file);
    setSessionTabs((current) => current.map((tab) => tab.id === targetSessionId
      ? { ...tab, title: nextMeta.name, hasRecording: true, recoveryStatus: "saved" }
      : tab));
    setSessionKey(nextKey);
    setRawSourceHash("");
    setSourceHash(interpretationHash);
    const csvRow = importContext?.csvReviewRows?.[0];
    if (csvRow) interpretation = { ...interpretation, companion_mat_path: String(csvRow.mat_path) || null,
      data_dir_hint: String(csvRow.data_dir), dat_file_base: String(csvRow.dat_file) };
    const csvIdentity = csvRow ? { patientId: typeof interpretation?.patient_id_hint === "string" ? interpretation.patient_id_hint : "",
      matPath: String(csvRow.mat_path), dataDirectory: String(csvRow.data_dir), datFile: String(csvRow.dat_file) } : null;
    setSourceInterpretation(applyMatlabExportIdentity(interpretation, restoredMatlabExportIdentity ?? csvIdentity) ?? null);
    setCandidates(restoredCandidates);
    setActiveCandidate(restoredActiveCandidate);
    setReviewer(managedReview?.reviewerId ?? (restoredReviewer || normalizeReviewerId(reviewerProfileId)));
    if (managedReview) {
      setLabelLibrary(managedReview.library);
      setCustomTools(managedReview.customTools);
    }
    recordingLabelsImportedRef.current = source instanceof EDFSource ? recordingLabelsImported : true;
    annotationsRef.current = restored;
    setAnnotations(restored);
    setMeta({ ...nextMeta, warnings: [...nextMeta.warnings] });
    setToast(recoveryWarning ?? (restored.length
      ? `${detectedLabels.annotations.length} recording labels detected · ${restored.length} total labels ready · existing reviews preserved`
      : `${nextMeta.format} recording ready — ${nextMeta.channelLabels.length} channels${nextMeta.warnings.length ? ` · ${nextMeta.warnings.length} source warning${nextMeta.warnings.length === 1 ? "" : "s"}` : ""}`));
    return { restoredCandidates, restoredActiveCandidate };
    } catch (error) {
      if (sourceVerificationAbortRef.current === verificationAbortController) {
        sourceVerificationAbortRef.current = null;
      }
      sourceVerificationRef.current = false;
      setVerifyingSource(false);
      if (previousSnapshot && activeSessionIdRef.current === targetSessionId) applySessionSnapshot(previousSnapshot);
      throw error;
    }
  }, [activeSessionId, applySessionSnapshot, cancelPendingViewFrames, commitViewStart, detachDirectorySession, reviewerProfileId, sessionTabs, setShowImport, storeActiveSession]);

  /** Opens the older reviews. */
  const openOlderReviews = () => {
    setOlderReviewKey("");
    setOlderReviewError("");
    try { setOlderReviews(listOlderBrowserReviews(localStorage)); }
    catch { setOlderReviews([]); setOlderReviewError("Browser recovery storage is unavailable."); }
    setShowSettings(false);
  };

  /** Restores the older review. */
  const restoreOlderReview = () => {
    if (!reviewReady || activeReviewIdentity || !olderReviews?.some((entry) => entry.key === olderReviewKey)) return;
    try {
      const raw = localStorage.getItem(olderReviewKey);
      if (!raw) throw new Error("This saved review is no longer available.");
      const project = parseRecoveryProject(raw, meta.durationSec, meta.channelLabels.length);
      // Keep both the selected old entry and the current review, even if the
      // reviewer picked the wrong source. Nothing is silently overwritten.
      localStorage.setItem(`neurotrace:review-backup:${sessionKey}:${Date.now()}`, JSON.stringify({
        version: 2, recordingName: meta.name, annotations: annotationsRef.current,
        candidates: candidatesRef.current, activeCandidate: activeCandidateIndexRef.current, reviewer,
        recordingLabelsImported: recordingLabelsImportedRef.current,
        matlabExportIdentity: matlabExportIdentityFromInterpretation(sourceInterpretation), savedAt: new Date().toISOString(),
      }));
      const detected = recordingLabelAnnotations(detectedRecordingLabels(sourceRef.current), meta.durationSec, meta.channelLabels);
      const next = mergeRecordingLabels<Annotation>(project.annotations, detected.annotations, project.recordingLabelsImported);
      commitMutation(() => next);
      candidatesRef.current = project.candidates;
      activeCandidateIndexRef.current = project.activeCandidate;
      setCandidates(project.candidates);
      setActiveCandidate(project.activeCandidate);
      setReviewer(project.reviewer ?? "");
      recordingLabelsImportedRef.current = project.recordingLabelsImported;
      setSourceInterpretation(applyMatlabExportIdentity(sourceInterpretation ?? undefined, project.matlabExportIdentity) ?? null);
      setOlderReviews(null);
      setToast("Saved review restored. The previous review was kept as a browser backup.");
      notifyTutorialAction("older-review-restored");
    } catch (error) {
      setOlderReviewError(error instanceof Error ? error.message : "This review could not be restored.");
    }
  };

  const applyImportedProjectState = useCallback((project: ImportedNeurotraceProject) => {
    const durationSec = sourceRef.current.meta.durationSec;
    const channelCount = sourceRef.current.meta.channelLabels.length;
    const review = project.review && typeof project.review === "object" && !Array.isArray(project.review)
      ? project.review as Record<string, unknown>
      : null;
    if (review) {
      const rawAnnotations = Array.isArray(review.annotations) ? review.annotations : [];
      if (rawAnnotations.some((annotation) => !hasValidRecoveryBounds(annotation, durationSec))) {
        throw new Error("The NeuroTrace project contains labels outside the recording bounds.");
      }
      const restoredAnnotations = migrateAnnotationList(rawAnnotations, durationSec, channelCount);
      if (restoredAnnotations.length !== rawAnnotations.length) {
        throw new Error("The NeuroTrace project contains invalid labels.");
      }
      const rawCandidates = Array.isArray(review.candidates) ? review.candidates : [];
      const restoredCandidates = migrateCandidateList(rawCandidates, durationSec);
      if (restoredCandidates.length !== rawCandidates.length) {
        throw new Error("The NeuroTrace project contains invalid source events.");
      }
      const restoredActiveCandidate = Number(review.activeCandidate ?? 0);
      const detected = recordingLabelAnnotations(detectedRecordingLabels(sourceRef.current), durationSec, sourceRef.current.meta.channelLabels);
      const mergedAnnotations = mergeRecordingLabels<Annotation>(restoredAnnotations, detected.annotations, review.recordingLabelsImported === true);
      recordingLabelsImportedRef.current = true;
      annotationsRef.current = mergedAnnotations;
      setAnnotations(mergedAnnotations);
      setCandidates(restoredCandidates);
      setActiveCandidate(Number.isInteger(restoredActiveCandidate) && restoredActiveCandidate >= 0
        && restoredActiveCandidate < Math.max(1, restoredCandidates.length)
        ? restoredActiveCandidate
        : 0);
      setReviewer(typeof review.reviewer === "string" ? review.reviewer : "");
    }

    const workspace = project.workspace && typeof project.workspace === "object" && !Array.isArray(project.workspace)
      ? project.workspace as Record<string, unknown>
      : null;
    if (workspace) {
      pendingEdfReviewNavigationRef.current = null;
      const restoredTimebase = typeof workspace.timebase === "number" && Number.isFinite(workspace.timebase)
        ? clamp(workspace.timebase, MIN_TIME_WINDOW_SECONDS, Math.max(MIN_TIME_WINDOW_SECONDS, durationSec))
        : Math.min(20, Math.max(5, durationSec));
      setTimebase(restoredTimebase);
      setWindowDraftUnit("s");
      setWindowDraftValue(null);
      commitViewStart(clamp(
        typeof workspace.viewStart === "number" && Number.isFinite(workspace.viewStart) ? workspace.viewStart : 0,
        0,
        Math.max(0, durationSec - restoredTimebase),
      ));
      if (typeof workspace.gain === "number" && Number.isFinite(workspace.gain) && workspace.gain > 0) setGain(normalizeDisplayGain(workspace.gain));
      if (workspace.traceDisplayMode === "clamped" || workspace.traceDisplayMode === "overlap") {
        setTraceDisplayMode(workspace.traceDisplayMode);
      }
      if (["referential", "average", "bipolar"].includes(String(workspace.montage))) {
        setMontage(workspace.montage as MontageMode);
      }
      if (workspace.filters && typeof workspace.filters === "object" && !Array.isArray(workspace.filters)) {
        const savedFilters = workspace.filters as Partial<DisplayFilterSettings>;
        if ([savedFilters.highPassHz, savedFilters.lowPassHz, savedFilters.notchHz].every((value) => typeof value === "number" && Number.isFinite(value))) {
          setFilters({
            highPassHz: savedFilters.highPassHz!,
            lowPassHz: savedFilters.lowPassHz!,
            notchHz: savedFilters.notchHz!,
            enabled: savedFilters.enabled === true,
          });
        }
      }
      if (Array.isArray(workspace.selectedChannels)) {
        setSelectedChannels(new Set(workspace.selectedChannels.filter((value): value is number =>
          Number.isInteger(value) && Number(value) >= 0 && Number(value) < channelCount)));
      }
      if (Number.isInteger(workspace.focusedChannel)) {
        setFocusedChannel(clamp(Number(workspace.focusedChannel), 0, Math.max(0, channelCount - 1)));
      }
      if (workspace.cursor && typeof workspace.cursor === "object" && !Array.isArray(workspace.cursor)) {
        const cursor = workspace.cursor as Record<string, unknown>;
        if (typeof cursor.time === "number" && Number.isFinite(cursor.time)) setCursorTime(clamp(cursor.time, 0, durationSec));
        setCursorLocked(cursor.locked === true);
      }
      if (["none", "1s", "100ms", "sample"].includes(String(workspace.snapMode))) {
        setSnapMode(workspace.snapMode as SnapMode);
      }
      if (typeof workspace.spectrogramOpen === "boolean") setSpectrogramOpen(workspace.spectrogramOpen);
      if (typeof workspace.expandedChannels === "boolean") setExpandedChannels(workspace.expandedChannels);
      if (typeof workspace.anatomicalGroups === "boolean") setAnatomicalGroups(workspace.anatomicalGroups);
      if (workspace.controlBindings && typeof workspace.controlBindings === "object" && !Array.isArray(workspace.controlBindings)) {
        setControlBindings(normalizeControlBindings(workspace.controlBindings));
      }
    }
  }, [commitViewStart]);

  /** Opens the mapped dat. */
  const openMappedDat = async ({
    pendingDat, pendingLegacyMatFile, pendingLegacyMeta, datMapping, channelLabels, pendingImportFiles,
    legacyExportHints, selectedLegacyEventIndices, keepSeparateSession, csvReviewRows,
  }: {
    pendingDat: File;
    pendingLegacyMatFile: File | null;
    pendingLegacyMeta: LegacyMatMetadata | null;
    datMapping: { sampleRate: number; channelCount: number; physicalScale: number | "" };
    channelLabels: string[];
    pendingImportFiles: File[];
    legacyExportHints: MatlabExportIdentity;
    selectedLegacyEventIndices: ReadonlySet<number>;
    keepSeparateSession: boolean;
    csvReviewRows?: MatlabAnnotationRow[];
  }) => {
    const companionPath = portablePathParts(pendingLegacyMatFile?.webkitRelativePath || pendingLegacyMatFile?.name || "");
    const datPath = portablePathParts(pendingDat.webkitRelativePath || pendingDat.name);
    const verifiedPhysicalScale = datMapping.physicalScale === "" ? undefined : datMapping.physicalScale;
    const source = await RawDatSource.create(pendingDat, {
      sampleRate: datMapping.sampleRate,
      channelCount: datMapping.channelCount,
      physicalScale: verifiedPhysicalScale,
      channelLabels: channelLabels.length ? channelLabels : undefined,
      recordingLabels: pendingLegacyMeta?.recordingLabels,
      channelUnits: verifiedPhysicalScale === undefined ? "ADC count" : "µV",
      warnings: [
        ...(pendingLegacyMeta?.warnings ?? []),
        verifiedPhysicalScale === undefined
          ? "No physical calibration was supplied; display sensitivity follows the MATLAB reviewer's 15,000-count row spacing."
          : "Physical scale is reviewer-confirmed mapping metadata; the headerless DAT does not encode calibration.",
      ],
      assumptions: [
        `confirmed sample rate ${datMapping.sampleRate} Hz`,
        `confirmed channel count ${datMapping.channelCount}`,
        verifiedPhysicalScale === undefined
          ? "unscaled signed int16 ADC counts"
          : `confirmed physical scale ${verifiedPhysicalScale} µV/count`,
      ],
    });
    const interpretation = {
      kind: "raw-int16-le",
      companion_mat_sha256: null,
      companion_mat_name: pendingLegacyMatFile?.name ?? null,
      companion_mat_path: legacyExportHints.matPath.trim() || companionPath.path || null,
      dat_file_name: pendingDat.name,
      dat_file_base: legacyExportHints.datFile.trim() || datPath.fileName.replace(/\.dat$/i, ""),
      data_dir_hint: legacyExportHints.dataDirectory.trim() || datPath.directory || companionPath.directory || null,
      patient_id_hint: legacyExportHints.patientId.trim() || datPath.topDirectory || companionPath.topDirectory || null,
      sample_rate_hz: datMapping.sampleRate,
      channel_count: datMapping.channelCount,
      // Preserve existing recovery keys unless names were manually supplied or changed.
      ...((channelLabels.length || pendingLegacyMeta?.channelLabels.length) && JSON.stringify(source.meta.channelLabels) !== JSON.stringify(pendingLegacyMeta?.channelLabels)
        ? { channel_labels: [...source.meta.channelLabels] } : {}),
      physical_scale_uv_per_count: verifiedPhysicalScale ?? null,
      display_amplitude_mode: verifiedPhysicalScale === undefined ? "legacy-raw-counts" : "calibrated-microvolts",
      layout: "sample-major channel-interleaved signed int16 little-endian",
    };
    const importContext = await prepareSourceImportContext(
      source,
      pendingDat,
      pendingImportFiles.length
        ? pendingImportFiles
        : [pendingLegacyMatFile, pendingDat].filter((file): file is File => file !== null),
    );
    importContext.companionMatFile = pendingLegacyMatFile ?? undefined;
    importContext.csvReviewRows = csvReviewRows;
    const opened = await loadSource(source, pendingDat, interpretation, importContext, keepSeparateSession);
    if (!opened) return false;
    if (pendingLegacyMeta?.events.length && datMapping.channelCount >= 100) {
      const importedCandidates = pendingLegacyMeta.events
        .map((event, sourceIndex) => ({ event, sourceIndex }))
        .filter(({ event }) => isLegacySeizureCandidate(event.label))
        .filter(({ event }) => event.timeSec >= 0 && event.timeSec < source.meta.durationSec)
        .map((entry, candidateIndex) => ({ ...entry, candidateIndex }))
        .filter(({ sourceIndex }) => selectedLegacyEventIndices.has(sourceIndex))
        .map(({ event, candidateIndex }): Candidate => ({
          id: `cand-${candidateIndex}-${Math.round(event.timeSec * 1000)}`,
          time: event.timeSec,
          label: event.label,
          source: "bronze",
          status: "queued",
          confidence: 0,
          ictalChannels: "",
          legacyConfidence: "",
          reviewerInitials: "",
        }));
      let queue = reconcileCandidateQueue(importedCandidates, opened.restoredCandidates, opened.restoredActiveCandidate);
      if (csvReviewRows?.length) {
        const resumed = restoreCsvCandidateReviews(queue.candidates, annotationsRef.current, csvReviewRows, source.meta);
        queue = resumed;
        annotationsRef.current = resumed.annotations;
        setAnnotations(resumed.annotations);
      }
      if (queue.candidates.length) {
        const resumeCandidate = queue.candidates[queue.activeIndex];
        setCandidates(queue.candidates);
        setActiveCandidate(queue.activeIndex);
        commitViewStart(clamp(resumeCandidate.time - 10, 0, Math.max(0, source.meta.durationSec - 20)));
        setCursorTime(resumeCandidate.time);
        setCursorLocked(true);
        setToast(importedCandidates.length
          ? `Ready to review ${importedCandidates.length} selected seizure-source event${importedCandidates.length === 1 ? "" : "s"}`
          : `No new source events selected · preserved ${queue.candidates.length} prior decision record${queue.candidates.length === 1 ? "" : "s"}`);
      } else {
        setCandidates([]);
        setActiveCandidate(0);
        setToast("Recording opened, but no selected seizure-keyword events remain to review");
      }
    } else if (pendingLegacyMeta && datMapping.channelCount < 100) {
      setCandidates([]);
      setActiveCandidate(0);
      setToast(`${source.recordingLabels.length} recording labels detected · the separate MATLAB seizure review requires 100 channels`);
    }
    if (pendingProjectImportRef.current) {
      const project = pendingProjectImportRef.current;
      applyImportedProjectState(project);
      pendingProjectImportRef.current = null;
      setToast(`Opened ${project.manifest.title} from a NeuroTrace project`);
    }
    setPendingDat(null);
    setPendingLegacyMatFile(null);
    setPendingLegacyMeta(null);
    setPendingImportFiles([]);
    setSelectedLegacyEventIndices(new Set());
    setLegacyExportHints({ patientId: "", matPath: "", dataDirectory: "", datFile: "" });
    return true;
  };

  /** Classifies local selections, opens compatible sources, and attaches supported companion metadata. */
  const importFiles = async (files: File[], expectedFormat?: DirectoryImportFormat, keepSeparateSession = false, csvReviewRows?: MatlabAnnotationRow[], editDatMapping = false): Promise<DirectorySessionStatus | undefined> => {
    if (!files.length || importBusyRef.current) return;
    const selectionError = validateUploadSelection(files);
    setUploadError(selectionError);
    if (selectionError) {
      setShowImport(true);
      setToast(selectionError.title);
      return { state: "error", message: selectionError.message };
    }
    if (expectedFormat === "neurotrace") {
      setUploadError({ title: "Open a JSON or CSV review", message: "Use a workspace JSON or annotation CSV with the original recordings.", files: [] });
      return { state: "error", message: "Use JSON or CSV review files." };
    }
    importBusyRef.current = true;
    setImportBusy(true);
    try {
      const incomingPrimary = choosePrimaryRecording(files);
      if (!incomingPrimary) {
        const mergedFiles = mergeSelectedFiles(uploadedFileInputs, files);
        const bundle = await analyzeBidsCompanions(mergedFiles, {
          recordingFile: primaryFile,
          channelCount: hasRecording ? sourceRef.current.meta.channelCount : undefined,
          channelLabels: hasRecording ? sourceRef.current.meta.channelLabels : undefined,
        });
        setUploadedFileInputs(mergedFiles);
        setCompanionBundle(bundle);
        if (hasRecording && primaryFile) {
          applyCompanionBundleToMeta(sourceRef.current.meta, bundle);
          setMeta({
            ...sourceRef.current.meta,
            channelLabels: [...sourceRef.current.meta.channelLabels],
            warnings: [...sourceRef.current.meta.warnings],
            details: { ...(sourceRef.current.meta.details ?? {}) },
          });
          const imported = bidsEventAnnotations(bundle, sourceRef.current.meta.durationSec, sourceRef.current.meta.channelLabels);
          setAnnotations((current) => {
            const existingIds = new Set(current.map((annotation) => annotation.id));
            const next = [...current, ...imported.filter((annotation) => !existingIds.has(annotation.id))];
            annotationsRef.current = next;
            return next;
          });
          setToast(`${files.length} file${files.length === 1 ? "" : "s"} added · ${bundle.files.filter((file) => file.status === "applied").length} companions applied · ${bundle.events.length} BIDS events found`);
        } else {
          setToast(`${files.length} file${files.length === 1 ? "" : "s"} catalogued · add a supported EDF, MAT, or DAT recording to attach the metadata`);
          setSidebarTab("info"); setInfoTab("files");
          setLeftPanelOpen(true);
        }
        setShowImport(false);
        return;
      }

      // Keep a pending MAT/DAT available when its companion is added in a later
      // selection, without borrowing files from another already-open recording.
      const continuingFiles = expectedFormat ? [] : pendingFilesForSelection(pendingImportFiles, [incomingPrimary]);
      const stagedFiles = expectedFormat || hasRecording ? continuingFiles : mergeSelectedFiles(uploadedFileInputs, continuingFiles);
      const allFiles = mergeSelectedFiles(stagedFiles, files);
      const extension = recordingExtension(incomingPrimary);
      const tab = sessionTabs.find((item) => item.id === activeSessionId);
      const stored = tab?.directoryId && tab.directoryRecordingId
        ? directoryCatalogWorkspacesRef.current.get(tab.directoryId)?.review?.recordings[tab.directoryRecordingId] : undefined;
      const savedLayout = stored?.review.sourceInterpretation as Record<string, unknown> | null | undefined;
      const savedRawLayout = savedLayout?.kind === "raw-int16-le" && Number.isFinite(savedLayout.sample_rate_hz) && Number(savedLayout.sample_rate_hz) > 0
        && Number.isInteger(savedLayout.channel_count) && Number(savedLayout.channel_count) > 0 ? savedLayout : undefined;
      if (expectedFormat && ((expectedFormat === "edf") !== (extension === "edf") || (expectedFormat === "mat" && extension !== "mat"))) {
        throw new MatDatImportError("Directory format mismatch", "This recording does not match the selected directory format. Select a directory containing only one recording format.");
      }
      setPendingDat(null);
      setPendingLegacyMatFile(null);
      setPendingLegacyMeta(null);
      setPendingImportFiles(allFiles);
      if (extension === "edf") {
        const source = await EDFSource.create(incomingPrimary, { parseAnnotations: false });
        const importContext = await prepareSourceImportContext(source, incomingPrimary, allFiles);
        importContext.csvReviewRows = csvReviewRows;
        const opened = await loadSource(source, incomingPrimary, undefined, importContext, Boolean(expectedFormat) || keepSeparateSession);
        if (!opened) return;
        setPendingImportFiles([]);
        // EDF+ labels load independently after the recording opens.
      } else {
        const resolved = await resolveMatDatImport(
          incomingPrimary,
          allFiles,
          (mat) => measureLocalFileDecode(mat, "MAT format detection", () => inspectMatRecording(mat)),
        );
        // Counts and format only: do not send patient metadata or file paths to logs.
        console.info("[NeuroTrace import]", resolved.diagnostics);
        if (expectedFormat && ((expectedFormat === "mat" && resolved.kind !== "standalone-mat")
          || (expectedFormat === "mat-dat" && resolved.kind !== "legacy-dat" && !(resolved.kind === "raw-dat" && savedRawLayout)))) {
          // Filename discovery cannot distinguish a signal MAT from metadata.
          // Reject a content mismatch before installing any source or mapping.
          if (resolved.kind === "standalone-mat") resolved.source.dispose?.();
          throw new MatDatImportError("Directory format mismatch", expectedFormat === "mat"
            ? "This MAT is legacy metadata, not a standalone recording. Use a MAT + DAT directory with a matching pair for every session."
            : "This pair is not a readable legacy MAT + DAT session. Every MAT must contain session metadata for its matching DAT; standalone signal MAT files belong in a MAT-only directory.");
        }
        if (resolved.kind === "standalone-mat") {
          const importContext = await prepareSourceImportContext(resolved.source, resolved.file, allFiles);
          importContext.csvReviewRows = csvReviewRows;
          const opened = await loadSource(resolved.source, resolved.file, undefined, importContext, Boolean(expectedFormat) || keepSeparateSession);
          if (opened) {
            setPendingImportFiles([]);
            if (csvReviewRows?.length) {
              const importedCandidates = detectedRecordingLabels(resolved.source).filter(label => isLegacySeizureCandidate(label.label))
                .map((label, index): Candidate => ({ id: `mat-cand-${index}-${Math.round(label.timeSec * 1000)}`, time: label.timeSec,
                  label: label.label, source: "bronze", status: "queued", confidence: 0 }));
              const queue = reconcileCandidateQueue(importedCandidates, opened.restoredCandidates, opened.restoredActiveCandidate);
              const resumed = restoreCsvCandidateReviews(queue.candidates, annotationsRef.current, csvReviewRows, resolved.source.meta);
              annotationsRef.current = resumed.annotations; setAnnotations(resumed.annotations);
              setCandidates(resumed.candidates); setActiveCandidate(resumed.activeIndex);
              const next = resumed.candidates[resumed.activeIndex];
              if (next) { commitViewStart(clamp(next.time - 10, 0, Math.max(0, resolved.source.meta.durationSec - 20))); setCursorTime(next.time); setCursorLocked(true); }
            }
          }
          return opened ? { state: "loaded" } : { state: "error", message: "The recording could not be opened." };
        }
        const dat = resolved.file;
        const mat = resolved.kind === "legacy-dat" ? resolved.mat : null;
        const legacyMetadata = resolved.kind === "legacy-dat" ? resolved.metadata : null;
        const companionPath = portablePathParts(mat?.webkitRelativePath || mat?.name || "");
        const datPath = portablePathParts(dat.webkitRelativePath || dat.name);
        const exportHints = {
          patientId: datPath.topDirectory || companionPath.topDirectory,
          matPath: companionPath.path,
          dataDirectory: datPath.directory || companionPath.directory,
          datFile: datPath.fileName.replace(/\.dat$/i, ""),
        };
        const selected = new Set(legacyMetadata?.events.flatMap((event, index) =>
          isLegacySeizureCandidate(event.label) ? [index] : []) ?? []);
        const mapping = {
          sampleRate: legacyMetadata?.sampleRate ?? (Number(savedRawLayout?.sample_rate_hz) || 0),
          channelCount: legacyMetadata?.channelCount ?? (Number(savedRawLayout?.channel_count) || 0),
          physicalScale: typeof savedRawLayout?.physical_scale_uv_per_count === "number" ? savedRawLayout.physical_scale_uv_per_count : "" as const,
        };
        const channelLabels = legacyMetadata?.channelLabels.map((label, index) => label || `CH${String(index + 1).padStart(3, "0")}`)
          ?? (Array.isArray(savedRawLayout?.channel_labels) ? savedRawLayout.channel_labels.filter((label): label is string => typeof label === "string") : []);
        if (!editDatMapping && ((resolved.kind === "legacy-dat" && !resolved.metadataIssue) || savedRawLayout) && dat.size >= mapping.channelCount * 2
          && dat.size % (mapping.channelCount * 2) === 0) {
          const opened = await openMappedDat({
            pendingDat: dat, pendingLegacyMatFile: mat, pendingLegacyMeta: legacyMetadata, datMapping: mapping,
            channelLabels, pendingImportFiles: allFiles, legacyExportHints: exportHints, selectedLegacyEventIndices: selected,
            keepSeparateSession: Boolean(expectedFormat) || keepSeparateSession, csvReviewRows,
          });
          return opened ? { state: "loaded" } : { state: "error", message: "The recording could not be opened." };
        }
        setLegacyExportHints(exportHints);
        setSelectedLegacyEventIndices(selected);
        setDatMapping(mapping);
        if (resolved.kind === "legacy-dat" && resolved.metadataIssue) {
          setUploadError({ title: "Legacy MAT metadata needs correction", message: resolved.metadataIssue, files: [resolved.mat.name] });
        } else if (resolved.kind === "raw-dat" && resolved.metadataError) {
          setUploadError({ title: "Companion MAT could not be read", message: resolved.metadataError, files: [] });
        }
        setPendingDat(dat);
        setPendingLegacyMatFile(mat ?? null);
        setPendingLegacyMeta(legacyMetadata);
        setDatChannelNamesText(channelLabels.join("\n"));
        setPendingImportFiles(allFiles);
        setShowImport(true);
        if (legacyMetadata) {
          const reviewableEvents = legacyMetadata.events.filter((event) => isLegacySeizureCandidate(event.label)).length;
          setToast(`Legacy MAT + DAT mapped — ${reviewableEvents} seizure-keyword event${reviewableEvents === 1 ? "" : "s"} ready for review`);
        }
        else if (!mat) setToast("Raw DAT detected — confirm channel mapping");
        return { state: "confirmation" };
      }
      return { state: "loaded" };
    } catch (error) {
      const uploadFailure = uploadErrorFrom(error, files);
      setUploadError(uploadFailure);
      setToast(uploadFailure.title);
      setShowImport(true);
      return { state: "error", message: uploadFailure.message };
    } finally {
      importBusyRef.current = false;
      setImportBusy(false);
    }
  };

  const completeDirectoryReplacement = useCallback((sessionId: string | undefined) => {
    if (!sessionId) return;
    // The outgoing review was saved before navigation. Keep it open until the
    // incoming file is opened (including any MAT/DAT mapping confirmation).
    detachDirectorySession(sessionId);
    sessionSnapshotsRef.current.delete(sessionId);
    setSessionTabs((current) => current.filter((tab) => tab.id !== sessionId));
  }, [detachDirectorySession]);

  // Reapplies a saved review view after the destination recording opens.
  useEffect(() => {
    if (!reviewViewArrival || reviewViewArrival.sessionId !== activeSessionId || importBusy || !hasRecording) return;
    const frame = window.requestAnimationFrame(() => {
      const view = reviewViewArrival.view;
      /** Accepts finite numeric state or returns the supplied fallback. */
      const number = (value: unknown, fallback: number) => typeof value === "number" && Number.isFinite(value) ? value : fallback;
      /** Retains unique channel indices within the current recording. */
      const indices = (value: unknown) => Array.isArray(value) ? [...new Set(value.filter((item): item is number =>
        Number.isInteger(item) && item >= 0 && item < meta.channelCount))] : undefined;
      const duration = meta.durationSec;
      const windowSize = clamp(number(view.timebase, 20), Math.min(MIN_TIME_WINDOW_SECONDS, duration), duration);
      setTimebase(windowSize);
      commitViewStart(clamp(number(view.viewStart, 0), -windowSize / 2, Math.max(0, duration - windowSize / 2)));
      setGain(normalizeDisplayGain(number(view.gain, 1)));
      if (view.montage === "average" || view.montage === "referential" || view.montage === "bipolar") setMontage(view.montage);
      setTraceDisplayMode(view.traceDisplayMode === "overlap" ? "overlap" : "clamped");
      if (view.filters && typeof view.filters === "object") {
        const filter = view.filters as Partial<DisplayFilterSettings>;
        setFilters({
          enabled: filter.enabled === true,
          highPassHz: Math.max(0, number(filter.highPassHz, DEFAULT_FILTERS.highPassHz)),
          lowPassHz: Math.max(1, number(filter.lowPassHz, DEFAULT_FILTERS.lowPassHz)),
          notchHz: filter.notchHz === 50 || filter.notchHz === 60 ? filter.notchHz : 0,
        });
      }
      const channels = indices(view.selectedChannels);
      if (channels) setSelectedChannels(new Set(channels));
      setFocusedChannel(clamp(Math.floor(number(view.focusedChannel, 0)), 0, Math.max(0, meta.channelCount - 1)));
      setChannelSelectionActive(view.channelSelectionActive === true);
      if (view.cursor && typeof view.cursor === "object") {
        const cursor = view.cursor as { time?: unknown; locked?: unknown };
        setCursorTime(clamp(number(cursor.time, 0), 0, duration));
        setCursorLocked(cursor.locked === true);
      }
      const selection = view.selection as { start?: unknown; end?: unknown } | null | undefined;
      const start = number(selection?.start, -1), end = number(selection?.end, -1);
      setSelection(start >= 0 && end > start && end <= duration ? { start, end } : null);
      const selected = typeof view.selectedAnnotationId === "string"
        && annotationsRef.current.some((item) => item.id === view.selectedAnnotationId) ? view.selectedAnnotationId : null;
      setSelectedAnnotationId(selected);
      setSelectedAnnotationIds(new Set(selected ? [selected] : []));
      if (view.snapMode === "none" || view.snapMode === "1s" || view.snapMode === "100ms" || view.snapMode === "sample") setSnapMode(view.snapMode);
      setExpandedChannels(view.expandedChannels === true);
      setChannelGroupGap(normalizeChannelGroupGap(view.channelGroupGap));
      setChannelFitRestore(normalizeChannelFitRestore(view.channelFitRestore));
      setAnatomicalGroups(view.anatomicalGroups !== false);
      const vertical = view.waveformVerticalViewport as { top?: unknown; bottom?: unknown } | null | undefined;
      const top = number(vertical?.top, -1), bottom = number(vertical?.bottom, -1);
      setWaveformVerticalViewport(top >= 0 && bottom > top && bottom <= 1 ? { top, bottom } : null);
      pendingZoomScrollRef.current = Math.max(0, number(view.channelScrollTop, 0));
      setSpectrogramOpen(view.spectrogramOpen === true);
      setSpectrogramChannels(indices(view.spectrogramChannels) ?? []);
      const anchor = number(view.spectrogramAnchor, -1);
      setSpectrogramAnchor(anchor >= 0 && anchor <= duration ? anchor : null);
      const frequency = view.spectrogramFrequencyRange as { min?: unknown; max?: unknown } | null | undefined;
      const min = number(frequency?.min, 0), max = number(frequency?.max, 150);
      if (min >= 0 && max > min) setSpectrogramFrequencyRange({ min, max });
      setPlaying(false);
      setReviewViewArrival(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeSessionId, commitViewStart, hasRecording, importBusy, meta.channelCount, meta.durationSec, reviewViewArrival]);

  const updateDirectoryStatus = useCallback((request: DirectoryOpenRequest, status: DirectorySessionStatus) => {
    if (!directoryCatalogWorkspacesRef.current.has(request.catalogId)) return;
    if (status.state === "loaded") {
      completeDirectoryReplacement(request.replaceSessionId);
      if (request.event && request.sessionId === activeSessionIdRef.current) {
        pendingEdfReviewNavigationRef.current = null;
        setDirectoryEventArrival({ sessionId: request.sessionId, event: request.event, incomplete: request.incompleteEventChecks });
      }
      const managed = directoryCatalogWorkspacesRef.current.get(request.catalogId)?.review;
      if (managed) {
        const pass = directoryCatalogs.find(({ id }) => id === request.catalogId);
        const index = (pass?.plan.unfilteredRecordings ?? pass?.plan.recordings)?.findIndex(({ id }) => id === request.recordingId) ?? -1;
        managed.furthestIndex = Math.max(managed.furthestIndex, index);
        const existing = managed.recordings[request.recordingId];
        if (existing && !request.event && request.sessionId === activeSessionIdRef.current) {
          setReviewViewArrival({ sessionId: request.sessionId, view: existing.view });
        }
      }
    }
    const workspace = directoryCatalogWorkspacesRef.current.get(request.catalogId);
    if (!workspace) return;
    const statuses = { ...workspace.statuses, [request.recordingId]: status };
    directoryCatalogWorkspacesRef.current.set(request.catalogId, { ...workspace, statuses });
    if (directoryCatalogIdRef.current === request.catalogId) setDirectoryStatuses(statuses);
  }, [completeDirectoryReplacement, directoryCatalogs]);

  // Starts the queued directory import only after its destination session becomes active.
  useEffect(() => {
    const request = queuedDirectoryOpen;
    if (!request || request.sessionId !== activeSessionId || queuedDirectoryOpenRef.current !== request) return;
    queuedDirectoryOpenRef.current = null;
    setQueuedDirectoryOpen(null);
    if (directoryCatalogIdRef.current !== request.catalogId) return;
    updateDirectoryStatus(request, { state: "opening" });
    void directoryImportRunnerRef.current(request.files, request.format, false, request.csvReviewRows).then((status) => {
      const result = status ?? { state: "error" as const, message: "Opening was interrupted. Try again." };
      updateDirectoryStatus(request, result);
      directoryConfirmationRef.current = result.state === "confirmation" ? request : null;
    }).catch((error: unknown) => {
      updateDirectoryStatus(request, { state: "error", message: error instanceof Error ? error.message : "Could not open recording." });
      directoryConfirmationRef.current = null;
    });
  }, [activeSessionId, queuedDirectoryOpen, updateDirectoryStatus]);

  /** Opens the directory recording. */
  const openDirectoryRecording = (recording: DirectoryRecording, options?: { catalog: DirectoryCatalog; replaceSessionId?: string; event?: DirectoryTimedEvent; incompleteEventChecks?: number; continuing?: boolean }) => {
    const catalog = options?.catalog ?? directoryCatalog;
    if (!catalog || importBusyRef.current || queuedDirectoryOpenRef.current) return;
    const workspace = directoryCatalogWorkspacesRef.current.get(catalog.id);
    if (!workspace) return;
    if (workspace.review) {
      if (!canOpenReviewRecording(workspace.review, catalog.plan, recording.id)) {
        setToast("Blind review blocks opening earlier recordings.");
        return;
      }
      const completedAt = workspace.review.recordings[recording.id]?.completedAt;
      if (completedAt && !options?.continuing && !window.confirm(
        `Reviewer ${workspace.review.reviewerId} already reviewed this recording on ${new Date(completedAt).toLocaleString()}. Open it again?`,
      )) return;
    }
    if (options?.replaceSessionId) {
      // Do not discard an unsaved review or another folder's viewed session.
      if (options.replaceSessionId !== activeSessionId || !hasRecording
        || sessionTabs.find((tab) => tab.id === activeSessionId)?.directoryId !== catalog.id) return;
      storeActiveSession();
      if (sessionSnapshotsRef.current.get(activeSessionId)?.recoveryStatus === "error") {
        setToast("This session could not be saved locally — export it before changing files");
        return;
      }
    }
    directoryCatalogIdRef.current = catalog.id;
    directorySessionTabsRef.current = workspace.sessions;
    setDirectoryCatalog(catalog);
    setDirectoryStatuses(workspace.statuses);
    const existing = workspace.sessions.get(recording.id);
    const existingTab = existing && sessionTabs.find((tab) => tab.id === existing.sessionId);
    const snapshot = existing && sessionSnapshotsRef.current.get(existing.sessionId);
    const existingPrimary = existing?.sessionId === activeSessionId ? primaryFile : snapshot?.primaryFile;
    const existingLoaded = existing?.sessionId === activeSessionId ? hasRecording : snapshot?.hasRecording;
    if (existingTab && existingLoaded && existingPrimary && existing.files.includes(existingPrimary)) {
      const csvRows = workspace.review ? undefined : directoryReviewCache(catalog.plan).byRecording.get(recording.id);
      if (csvRows?.length) {
        storeActiveSession();
        const saved = sessionSnapshotsRef.current.get(existingTab.id)!;
        const resumed = restoreCsvCandidateReviews(saved.candidates, saved.annotations, csvRows, saved.meta);
        const next = resumed.candidates[resumed.activeIndex];
        sourceReviewCsvRowsRef.current.set(saved.source, csvRows);
        const existingDirectory = String(saved.sourceInterpretation?.data_dir_hint ?? "");
        const sourceInterpretation = /^[a-z]:[/\\]|^\//i.test(existingDirectory) ? saved.sourceInterpretation
          : { ...saved.sourceInterpretation, companion_mat_path: String(csvRows[0].mat_path) || null,
            data_dir_hint: String(csvRows[0].data_dir), dat_file_base: String(csvRows[0].dat_file) };
        const updated = { ...saved, annotations: resumed.annotations, candidates: resumed.candidates, activeCandidate: resumed.activeIndex,
          sourceInterpretation,
          ...(next ? { cursorTime: next.time, cursorLocked: true, viewStart: clamp(next.time - saved.timebase / 2, 0, Math.max(0, saved.meta.durationSec - saved.timebase)) } : {}) };
        sessionSnapshotsRef.current.set(existingTab.id, updated);
        setActiveSessionId(existingTab.id);
        applySessionSnapshot(updated);
      } else switchSession(existingTab.id, Boolean(workspace.review));
      if (existingTab.id !== options?.replaceSessionId) completeDirectoryReplacement(options?.replaceSessionId);
      if (options?.event) {
        setSessionTabs((current) => current.map((tab) => tab.id === existingTab.id ? { ...tab, contentView: "recording" } : tab));
        setDirectoryEventArrival({ sessionId: existingTab.id, event: options.event, incomplete: options.incompleteEventChecks });
      }
      setShowDirectorySessions(false);
      return;
    }
    storeActiveSession();
    // Reuse an empty target on retry, but never replace an unrelated recording.
    const sessionId = existingTab && !existingLoaded ? existingTab.id
      : !hasRecording ? activeSessionId : makeId("session");
    const blank = blankSessionSnapshot(demoSource, sessionId);
    sessionSnapshotsRef.current.set(sessionId, blank);
    detachDirectorySession(sessionId);
    setSessionTabs((current) => {
      const target = {
        id: sessionId, title: recording.label, hasRecording: false,
        recoveryStatus: "saved" as const, contentView: "recording" as const,
        directoryId: catalog.id, directoryRecordingId: recording.id,
      };
      if (current.some((tab) => tab.id === sessionId)) {
        return groupDirectorySessionTabs(current.map((tab) => tab.id === sessionId ? target : tab));
      }
      const replacementIndex = current.findIndex((tab) => tab.id === options?.replaceSessionId);
      const next = [...current];
      next.splice(replacementIndex < 0 ? next.length : replacementIndex, 0, target);
      return groupDirectorySessionTabs(next);
    });
    setActiveSessionId(sessionId);
    applySessionSnapshot(blank);
    directorySessionTabsRef.current.set(recording.id, { sessionId, files: recording.files });
    const request: DirectoryOpenRequest = {
      catalogId: catalog.id, recordingId: recording.id, sessionId,
      csvReviewRows: workspace.review ? undefined : directoryReviewCache(catalog.plan).byRecording.get(recording.id),
      format: catalog.plan.format,
      files: directoryRecordingFiles(catalog.plan, recording),
      replaceSessionId: options?.replaceSessionId,
      event: options?.event,
      incompleteEventChecks: options?.incompleteEventChecks,
    };
    queuedDirectoryOpenRef.current = request;
    setQueuedDirectoryOpen(request);
    setShowDirectorySessions(false);
  };

  /** Navigates the directory recording. */
  const navigateDirectoryRecording = (catalogId: string, direction: -1 | 1) => {
    if ((biasLocks && direction === -1) || importBusyRef.current || queuedDirectoryOpenRef.current || pendingDat) return;
    const catalog = directoryCatalogs.find((entry) => entry.id === catalogId);
    const activeTab = sessionTabs.find((tab) => tab.id === activeSessionId);
    if (catalog?.review?.blind && direction === -1) return;
    const next = catalog && adjacentDirectoryRecording(catalog, activeTab, direction);
    if (!catalog || !next) return;
    openDirectoryRecording(next, { catalog, replaceSessionId: activeSessionId });
  };

  /** Navigates the directory event. */
  const navigateDirectoryEvent = async () => {
    if (directoryEventScanRef.current || directoryEventArrival || importBusyRef.current || queuedDirectoryOpenRef.current || pendingDat || !hasRecording) return;
    const tab = sessionTabs.find((item) => item.id === activeSessionId);
    const catalog = directoryCatalogs.find((item) => item.id === tab?.directoryId);
    const workspace = catalog && directoryCatalogWorkspacesRef.current.get(catalog.id);
    if (!catalog || !tab?.directoryRecordingId || !workspace) return;
    const source = sourceRef.current;
    const after = cursorLocked ? cursorTime : viewStartRef.current - 1e-9;
    const query = queueSearch;
    /** Checks whether the source event type is enabled by label visibility. */
    const eventVisible = (event: DirectoryTimedEvent) => !hiddenLabelTypes.has(recordingLabelTypeKey(event.label));
    const controller = new AbortController();
    directoryEventScanRef.current = controller;
    setDirectoryEventProgress("Checking this recording…");
    /** Checks whether the request still belongs to the active operation. */
    const current = () => !controller.signal.aborted && sourceRef.current === source
      && activeSessionIdRef.current === tab.id && directoryCatalogWorkspacesRef.current.has(catalog.id)
      && !importBusyRef.current && !queuedDirectoryOpenRef.current;
    try {
      let sourceEvents: readonly DirectoryTimedEvent[] = [];
      if (source instanceof EDFSource && !recordingLabelsImportedRef.current) {
        sourceEvents = await source.loadAnnotations();
      }
      if (!current()) return;
      const next = nextTimedEvent([
        ...timedNavigationEvents(annotationsRef.current, candidatesRef.current, source.meta.durationSec),
        ...sourceEvents.filter(({ timeSec }) => timeSec < source.meta.durationSec),
      ].filter(eventVisible), query, after);
      if (next) { jumpToDirectoryEvent(next); return; }
      const { target, incomplete } = await findNextDirectoryEvent(catalog.plan, tab.directoryRecordingId, query,
        controller.signal, (recording) => {
          const entry = workspace.sessions.get(recording.id);
          const saved = entry && sessionSnapshotsRef.current.get(entry.sessionId);
          if (saved?.hasRecording && saved.recordingLabelsImported) {
            return timedNavigationEvents(saved.annotations, saved.candidates, saved.meta.durationSec).filter(eventVisible);
          }
          const recovery = workspace.eventRecovery?.get(recording.id);
          if (!recovery) return undefined;
          try {
            const raw = localStorage.getItem(`neurotrace:project:${recovery.key}`);
            if (!raw) return undefined;
            const review = parseRecoveryProject(raw, recovery.duration, recovery.channelCount);
            return timedNavigationEvents(review.annotations, review.candidates, recovery.duration).filter(eventVisible);
          } catch { return undefined; }
        }, (path) => setDirectoryEventProgress(`Checking ${path}…`),
        [...hiddenLabelTypes].filter((key) => key.startsWith("recording:")).map((key) => key.slice("recording:".length)));
      if (!current()) return;
      if (target) openDirectoryRecording(target.recording, {
        catalog, replaceSessionId: tab.id, event: target.event, incompleteEventChecks: incomplete,
      });
      else setToast(incomplete ? "No confirmed matching events. Some recordings could not be fully checked."
        : "No more matching events in this folder.");
    } catch (error) {
      if (current()) setToast(error instanceof Error ? error.message : "Could not find the next event.");
    } finally {
      if (directoryEventScanRef.current === controller) {
        directoryEventScanRef.current = null;
        setDirectoryEventProgress(null);
      }
    }
  };

  /** Handles the uploaded files. */
  const handleUploadedFiles = async (files: File[], keepSeparateSession = false, editDatMapping = false): Promise<DirectorySessionStatus | undefined> => {
    if (!files.length || importBusyRef.current) return;
    if (activeReviewIdentity && files.some((file) => SUPPORTED_RECORDING_EXTENSIONS.has(recordingExtension(file)))) {
      setUploadError({ title: "Open recording from the folder list", message: "Use the folder’s navigation or add a blank session to open a separate recording.", files: [] });
      return;
    }
    directoryConfirmationRef.current = null;
    const projectFile = files.find((file) => recordingExtension(file) === "neurotrace");
    if (projectFile) {
      setUploadError({ title: "Open a JSON or CSV review", message: "Use a workspace JSON or annotation CSV with the original recordings.", files: [] });
      return;
    }
    if (files.some((file) => SUPPORTED_RECORDING_EXTENSIONS.has(recordingExtension(file)))) pendingProjectImportRef.current = null;
    // Hold the same guard during asynchronous companion/custom-tool reads as
    // during waveform opening. The source importer takes over synchronously.
    importBusyRef.current = true;
    setImportBusy(true);
    let customImport: Awaited<ReturnType<typeof importCustomToolFiles>>;
    try {
      customImport = await importCustomToolFiles(files);
    } finally {
      importBusyRef.current = false;
      setImportBusy(false);
    }
    if (customImport.assets.length) {
      setCustomTools((current) => mergeCustomToolAssets(current, customImport.assets));
    }
    let result: DirectorySessionStatus | undefined;
    if (customImport.remainingFiles.length) {
      result = await importFiles(customImport.remainingFiles, undefined, keepSeparateSession, undefined, editDatMapping);
      if (customImport.assets.length) {
        setToast((current) => `${current} · ${customImport.assets.length} custom tool${customImport.assets.length === 1 ? "" : "s"} imported`);
      }
    } else if (customImport.assets.length) {
      setShowImport(false);
      setToast(`${customImport.assets.length} custom tool${customImport.assets.length === 1 ? "" : "s"} imported as safe, inactive definitions`);
    }
    if (customImport.errors.length) {
      setUploadError({
        title: "Some custom tools could not be imported",
        message: "Custom definitions must be valid, text-based files no larger than 4 MB each. Nothing imported here is executed as code.",
        files: customImport.errors.map(({ fileName, message }) => `${fileName}: ${message}`),
      });
      setShowImport(true);
    }
    return result;
  };

  /** Handles the selected recording files. */
  const handleSelectedRecordingFiles = async (files: File[], fromDirectory = false, selectedFormat: DirectoryImportFormat | null = null, confirmSelection = false) => {
    if (importBusyRef.current || (!files.length && !fromDirectory)) return;
    setStagedDirectoryPlan(null);
    setStagedImportFiles([]);
    directoryConfirmationRef.current = null;
    setUploadError(null);
    setFolderPreparing(true);
    try {
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => window.setTimeout(resolve, 0)));
      const reviewJson = !fromDirectory ? files.find((file) => /_workspace\.json$/i.test(file.name)
        || (files.length === 1 && /\.json$/i.test(file.name))) : undefined;
      const reviewCsv = !fromDirectory ? files.find((file) => /\.csv$/i.test(file.name)) : undefined;
      let importedCsv = pendingAnnotationCsv;
      if (reviewJson) {
        const workspace = await readReviewWorkspace(reviewJson);
        setPortableReviewFile(reviewJson);
        setReviewerProfileId(workspace.reviewerId);
      }
      if (reviewCsv) {
        if (!reviewJson) setPortableReviewFile(null);
        if (reviewCsv.size > 64 * 1024 * 1024) throw new Error("The annotation CSV exceeds 64 MiB.");
        const data = parseRecordingLabelsCsv(await reviewCsv.text());
        importedCsv = { name: reviewCsv.name, data };
        setPendingAnnotationCsv(importedCsv);
        if (data.reviewer) setReviewerProfileId(normalizeReviewerId(data.reviewer));
      }
      const recordingFiles = files.filter((file) => file !== reviewJson && file !== reviewCsv);
      if (!recordingFiles.length) { setShowImport(true); return; }
      const stagedFiles = pendingDat && !pendingLegacyMatFile
        ? pendingImportFiles.filter((file) => !/\.mat$/i.test(file.name))
        : stagedImportFiles;
      const filesWithCompanion = fromDirectory || selectedFormat === "mat" ? recordingFiles : completeStagedMatDatSelection(stagedFiles, recordingFiles);
      if (confirmSelection && selectedFormat !== "mat" && pendingDat && !pendingLegacyMatFile && filesWithCompanion === recordingFiles
        && recordingFiles.every((file) => /\.mat$/i.test(file.name))) {
        const expected = pendingDat.name.replace(/\.dat$/i, ".mat");
        throw new DirectoryImportError("MISSING_PAIR", `Choose ${expected} to match ${pendingDat.name}, or confirm the raw DAT layout below.`, recordingFiles.map((file) => file.name));
      }
      let selection = classifyRecordingSelection(filesWithCompanion, fromDirectory, selectedFormat);
      if (selection.kind === "files" && selectedFormat !== "mat-dat" && (reviewJson || portableReviewFile || importedCsv) && selection.files.some((file) => SUPPORTED_RECORDING_EXTENSIONS.has(recordingExtension(file)))) {
        const primary = choosePrimaryRecording(selection.files)!;
        const extension = recordingExtension(primary);
        const format = extension === "edf" ? "edf" : selection.files.some((file) => /\.dat$/i.test(file.name)) ? "mat-dat" : "mat";
        const plan = format === "mat-dat" && !selection.files.some((file) => /\.mat$/i.test(file.name))
          ? { format, recordings: [{ id: `directory:${relativeFilePath(primary).toLowerCase()}`, relativePath: relativeFilePath(primary),
            label: primary.name, primary, files: [primary] }], supportingFiles: [] } as DirectoryImportPlan
          : planDirectoryImport(selection.files, format);
        selection = { kind: "directory", plan };
      }
      if (selection.kind === "directory") {
        setPendingDat(null);
        setShowImport(true);
        folderIndexAbortRef.current?.abort();
        const controller = new AbortController();
        folderIndexAbortRef.current = controller;
        const plan = selection.plan.format === "mat"
          ? await checkStandaloneMatPlan(selection.plan, controller.signal)
          : selection.plan;
        if (controller.signal.aborted) return;
        setStagedDirectoryPlan(plan);
        if (plan.recordings.length) void scanDirectoryEvents(plan, controller.signal, () => {}, false, true).catch(() => {});
      } else if (confirmSelection && (selectedFormat === "mat-dat" || !isUnmappedDatSelection(selection.files))) {
        setPendingDat(null);
        setStagedImportFiles(selection.files);
        setShowImport(true);
      } else {
        await handleUploadedFiles(selection.files);
      }
    } catch (error) {
      setUploadError({
        title: "Selection cannot be loaded",
        message: error instanceof Error ? error.message : "Choose recording files or a folder containing recordings.",
        files: error instanceof DirectoryImportError ? error.paths.slice(0, 8) : [],
      });
      setShowImport(true);
    } finally { setFolderPreparing(false); }
  };

  /** Prepares detected files for confirmation in the recording loader. */
  const stageDetectedImport = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    const fromDirectory = Boolean(event.target.webkitdirectory);
    event.target.value = "";
    if (!files.length) return;
    const selectedFormat = fromDirectory || importChoice === "mat" || importChoice === "mat-dat" ? importChoice : null;
    void handleSelectedRecordingFiles(files, fromDirectory, selectedFormat, true);
  };

  /** Handles the dropped recording files. */
  const handleDroppedRecordingFiles = async (transfer: DataTransfer, allowDirectories = false) => {
    if (importBusyRef.current) return;
    const selectedFormat = allowDirectories ? importChoice : null;
    importBusyRef.current = true;
    setImportBusy(true);
    let selection: { files: File[]; directory: boolean } | null = null;
    try {
      // The collector snapshots DataTransfer entries synchronously, while the drop is readable.
      selection = await collectDroppedRecordingFiles(transfer, { allowDirectories });
    } catch (error) {
      setStagedDirectoryPlan(null);
      setUploadError({
        title: "Dropped files could not be read",
        message: error instanceof Error ? error.message : "Drop files or a folder into Load recordings.",
        files: [],
      });
      setShowImport(true);
    } finally {
      importBusyRef.current = false;
      setImportBusy(false);
    }
    if (selection) await handleSelectedRecordingFiles(selection.files, selection.directory, selectedFormat, selectedFormat === "mat-dat");
  };

  /** Chooses the import type. */
  const chooseImportType = (choice: ImportChoice) => {
    if (importBusyRef.current) return;
    setImportChoice((current) => current === choice ? null : choice);
    setImportPickerKind(null);
    const switchingMatMode = (choice === "mat" && stagedDirectoryPlan?.format === "mat-dat")
      || (choice === "mat-dat" && stagedDirectoryPlan?.format === "mat")
      || (choice !== "edf" && stagedImportFiles.some((file) => /\.(mat|dat)$/i.test(file.name)));
    if (switchingMatMode) {
      folderIndexAbortRef.current?.abort();
      setStagedDirectoryPlan(null);
      setStagedImportFiles([]);
      setUploadError(null);
    }
  };

  /** Opens the import picker. */
  const openImportPicker = (kind: "files" | "directory") => {
    if (importBusyRef.current) return;
    const input = kind === "directory" ? guidedDirectoryInputRef.current : guidedFilesInputRef.current;
    if (!input) return;
    setImportPickerKind(kind);
    // Configure and open within this click, retaining the browser's user activation.
    // Do not clear an existing collection until replacement files are actually selected.
    // Keep companions and recordings with generic file types selectable in OS pickers.
    // A chosen format filters directory contents after the browser grants access.
    input.accept = "";
    input.multiple = true;
    input.value = "";
    input.click();
  };

  const guidedImportReady = Boolean(stagedDirectoryPlan?.recordings.length);
  const stagedPairMissingCompanion = importChoice === "mat-dat" && stagedImportFiles.some((file) => /\.(mat|dat)$/i.test(file.name));

  // Wait for the selected tab's render before calling its import closure.
  // Calling immediately after setActiveSessionId would load into the old tab.
  // Refreshes the callback used to import a queued directory recording.
  useLayoutEffect(() => {
    directoryImportRunnerRef.current = importFiles;
  });

  useTutorialMilestones({
    scope: activeSessionId, stateKey: sessionKey, recording: hasRecording ? meta.id : null,
    importOpen: showImport, importFormat: importChoice, filesReady: guidedImportReady || Boolean(pendingDat) || stagedImportFiles.length > 0,
    directoryFilesReady: guidedImportReady && importPickerKind !== "files",
    directoryListOpen: showDirectorySessions && Boolean(directoryCatalog), settingsOpen: showSettings, biasLocks,
    channelsOpen: showChannels, montage, gain, clamp: traceDisplayMode,
    groups: anatomicalGroups, playing, labelFilterOpen: showLabelVisibilityFilter, olderReviewOpen: olderReviews !== null,
    filtersOpen: showFilters, boxZoom: boxZoomActive, spectrogramOpen,
    labelsPanelOpen: leftPanelOpen && sidebarTab === "labels" && labelsTab === "create",
    labelPickerOpen: showEphysLabelPicker, sessionLabelPickerOpen: showSessionContextPicker,
    labelsVisible, saveOpen: showProjectSave,
  });

  /** Opens the reviewer folder. */
  const openReviewerFolder = (plan: DirectoryImportPlan, review: ReviewWorkspace, continuing: boolean) => {
    const recording = continuing && review.position ? plan.recordings.find(({ id }) => id === review.position) : plan.recordings[0];
    if (!recording || !canOpenReviewRecording(review, plan, recording.id)) {
      setUploadError({ title: "Saved recording is outside this selection", message: "Remove the folder filter to continue this review.", files: [] });
      return;
    }
    const alreadyOpen = directoryCatalogs.find((catalog) => catalog.review?.instanceId === review.instanceId);
    if (alreadyOpen) {
      openDirectoryRecording(recording, { catalog: alreadyOpen, continuing });
      setShowImport(false);
      return;
    }
    // A reviewer change closes the other reviewer's tabs after the outgoing
    // workspace has been saved by the import action.
    const otherReviewerIds = new Set(directoryCatalogs.filter((catalog) =>
      catalog.review && catalog.review.reviewerId !== review.reviewerId).map((catalog) => catalog.id));
    const id = makeId("directory");
    const catalog = { id, plan, review: { reviewerId: review.reviewerId, reviewSessionId: review.reviewSessionId,
      instanceId: review.instanceId, blind: review.blind } };
    const workspace: DirectoryCatalogWorkspace = { sessions: new Map(), statuses: {}, review };
    directoryCatalogWorkspacesRef.current.set(id, workspace);
    setDirectoryCatalogs((current) => [...current, catalog]);
    setPortableReviewFile(null);
    setStagedDirectoryPlan(null);
    setShowImport(false);
    setUploadError(null);
    openDirectoryRecording(recording, { catalog, continuing });
    if (otherReviewerIds.size) {
      for (const tab of sessionTabs) {
        if (tab.directoryId && otherReviewerIds.has(tab.directoryId)) sessionSnapshotsRef.current.delete(tab.id);
      }
      for (const otherId of otherReviewerIds) directoryCatalogWorkspacesRef.current.delete(otherId);
      setSessionTabs((current) => current.filter((tab) => !tab.directoryId || !otherReviewerIds.has(tab.directoryId)));
      setDirectoryCatalogs((current) => current.filter((item) => !otherReviewerIds.has(item.id)));
    }
    const settings = review.settings;
    if (settings.controlBindings) setControlBindings(normalizeControlBindings(settings.controlBindings));
    /** Retains string entries from restored list state. */
    const textList = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
    setHiddenLabelTypes(new Set(textList(settings.hiddenLabelTypes)));
    setLabelKeywords(typeof settings.labelKeywords === "string" ? settings.labelKeywords : "");
    setLabelsVisible(settings.labelsVisible !== false);
    if (Array.isArray(settings.enabledEphysLabelIds)) setEnabledEphysLabelIds(new Set(textList(settings.enabledEphysLabelIds)));
    if (typeof settings.leftPanelOpen === "boolean") setLeftPanelOpen(settings.leftPanelOpen);
    if ("sidebarTab" in settings || "infoTab" in settings || "labelsTab" in settings || "toolbarTools" in settings || "rightPanelView" in settings) {
      const layout = normalizeWorkspaceLayout(settings);
      setSidebarTab(layout.sidebarTab); setInfoTab(layout.infoTab);
      setLabelsTab(layout.labelsTab);
      setToolbarTools(layout.toolbarTools);
    }
    if (typeof settings.bottomTracksOpen === "boolean") setBottomTracksOpen(settings.bottomTracksOpen);
    setQueueAcrossSessions(settings.queueAcrossSessions === true);
    setLabelLibrary(review.library);
    setCustomTools(review.customTools);
    try { localStorage.setItem("neurotrace:reviewer-id", review.reviewerId); } catch { /* optional preference */ }
  };

  /** Opens the confirmed file or folder selection with the chosen review settings. */
  const submitGuidedImport = async (plan = stagedDirectoryPlan) => {
    if (!guidedImportReady || !plan?.recordings.length || importBusyRef.current || queuedDirectoryOpenRef.current) return;
    if (plan.format !== "neurotrace" && (reviewerProfileId.trim() || portableReviewFile || pendingAnnotationCsv)) {
      const reviewerId = normalizeReviewerId(reviewerProfileId);
      if (!reviewerId) {
        setUploadError({ title: "Review workspace needs a reviewer ID and recordings",
          message: "Use letters, numbers, or hyphens in your reviewer ID and select the original EDF or MATLAB recordings.", files: [] });
        return;
      }
      importBusyRef.current = true;
      setImportBusy(true);
      setUploadError(null);
      try {
        if (activeReviewIdentity) {
          flushSessionRef.current();
          await reviewSavePromiseRef.current?.catch(() => {});
        }
        const folderKey = await reviewFolderKey(plan);
        const workspaceFiles = plan.supportingFiles.filter((file) => isReviewWorkspaceFile(file)
          && file.name.toUpperCase().startsWith(`REVIEWER-${reviewerId}_REVIEW-`));
        const local = await listReviewWorkspaces(folderKey, reviewerId).catch(() => []);
        if (pendingAnnotationCsv && !portableReviewFile) {
          const signature = normalizeReviewerId(pendingAnnotationCsv.data.reviewer);
          if (signature && signature !== reviewerId) throw new Error("The CSV belongs to a different reviewer ID.");
          const pass = Math.max(pendingAnnotationCsv.data.reviewSessionId, ...local.map((review) => review.reviewSessionId + 1));
          const restored = await reviewWorkspaceFromCsv(pendingAnnotationCsv.data, plan, reviewerId, pass);
          importBusyRef.current = false;
          setImportBusy(false);
          openReviewerFolder(plan, restored, false);
          return;
        }
        const candidates = [...local];
        for (const file of workspaceFiles) {
          const workspace = await readReviewWorkspace(file).catch(() => null);
          if (workspace?.reviewerId === reviewerId && workspace.folderKey === folderKey) candidates.push(workspace);
        }
        let selected: ReviewWorkspace | undefined;
        if (portableReviewFile) {
          selected = await readReviewWorkspace(portableReviewFile);
          if (selected.reviewerId !== reviewerId) throw new Error("This workspace belongs to a different reviewer.");
          selected = await reconnectReviewWorkspace(selected, plan);
          candidates.push(selected);
        }
        const nextId = Math.max(0, ...candidates.map((workspace) => workspace.reviewSessionId)) + 1;
        const previous = candidates.filter((workspace) => workspace.position && (!selected || workspace.instanceId === selected.instanceId))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? selected;
        importBusyRef.current = false;
        setImportBusy(false);
        if (previous?.position) openReviewerFolder(plan, previous, true);
        else openReviewerFolder(plan, newReviewWorkspace(folderKey, reviewerId, nextId, startBlindReview), false);
      } catch (error) {
        setUploadError({ title: "Review workspace could not be opened", message: error instanceof Error ? error.message : "Could not read this workspace.", files: [] });
      } finally {
        importBusyRef.current = false;
        setImportBusy(false);
      }
      return;
    }
    const reviewFiles = plan.format === "neurotrace" ? [] : plan.supportingFiles.filter((file) => isReviewCsv(file));
    if (reviewFiles.length) {
      importBusyRef.current = true;
      setImportBusy(true);
      try {
        await loadDirectoryReviewCsvs(plan, reviewFiles);
      } finally {
        importBusyRef.current = false;
        setImportBusy(false);
      }
    }
    const id = makeId("directory");
    const catalog = { id, plan };
    const workspace: DirectoryCatalogWorkspace = { sessions: new Map(), statuses: {} };
    directoryCatalogWorkspacesRef.current.set(id, workspace);
    directoryCatalogIdRef.current = id;
    directorySessionTabsRef.current = workspace.sessions;
    directoryConfirmationRef.current = null;
    setDirectoryStatuses(workspace.statuses);
    setDirectoryCatalogs((current) => [...current, catalog]);
    setDirectoryCatalog(catalog);
    setQueueSearch("");
    setStagedDirectoryPlan(null);
    setShowImport(false);
    openDirectoryRecording(plan.recordings[0], { catalog });
  };

  /** Opens a DAT recording after the user confirms its channel and timing mapping. */
  const confirmDatImport = async () => {
    if (!pendingDat || importBusyRef.current) return;
    const directoryRequest = directoryConfirmationRef.current;
    if (datChannelNames.error) {
      setUploadError({ title: "DAT channel names need correction", message: datChannelNames.error, files: [pendingDat.name] });
      return;
    }
    if (!Number.isFinite(datMapping.sampleRate) || !(datMapping.sampleRate > 0)
      || !Number.isInteger(datMapping.channelCount) || !(datMapping.channelCount > 0)
      || !datPhysicalScaleValid) {
      const mappingError = {
        title: "DAT mapping is incomplete",
        message: "Enter a positive sample rate and whole-number channel count. If a µV/count scale is supplied, it must also be positive.",
        files: [pendingDat.name],
      };
      setUploadError(mappingError);
      setToast(mappingError.title);
      return;
    }
    const bytesPerFrame = datMapping.channelCount * 2;
    if (pendingDat.size < bytesPerFrame) {
      const incompleteDatError = {
        title: "Incomplete or damaged DAT file",
        message: `This file is too short to contain one complete ${datMapping.channelCount}-channel sample frame. Check the channel count or copy the DAT file again.`,
        files: [pendingDat.name],
      };
      setUploadError(incompleteDatError);
      setToast(incompleteDatError.title);
      return;
    }
    setUploadError(null);
    importBusyRef.current = true;
    setImportBusy(true);
    try {
      const opened = await openMappedDat({ pendingDat, pendingLegacyMatFile, pendingLegacyMeta, datMapping,
        channelLabels: datChannelNames.labels, pendingImportFiles, legacyExportHints, selectedLegacyEventIndices,
        keepSeparateSession: Boolean(directoryRequest), csvReviewRows: directoryRequest?.csvReviewRows });
      if (opened && directoryRequest) updateDirectoryStatus(directoryRequest, { state: "loaded" });
      if (opened) directoryConfirmationRef.current = null;
    } catch (error) {
      pendingProjectImportRef.current = null;
      const uploadFailure = uploadErrorFrom(error, [pendingLegacyMatFile, pendingDat].filter((file): file is File => file !== null));
      if (directoryRequest) updateDirectoryStatus(directoryRequest, { state: "error", message: uploadFailure.message });
      setUploadError(uploadFailure);
      setToast(uploadFailure.title);
      setShowImport(true);
    } finally {
      importBusyRef.current = false;
      setImportBusy(false);
    }
  };

  const csvDirectoryId = sessionTabs.find((tab) => tab.id === activeSessionId)?.directoryId;
  /** Completes the export labels. */
  const completeExportLabels = async (source: EDFSource, readLabels: () => Annotation[]) => {
    try { await source.loadAnnotations(); }
    catch (error) {
      if (!isAbortFailure(error)) throw error;
      // A background read may have been canceled when this tab was selected.
      await source.loadAnnotations();
    }
    const { annotations: detected } = recordingLabelAnnotations(detectedRecordingLabels(source),
      source.meta.durationSec, source.meta.channelLabels);
    return mergeRecordingLabels<Annotation>(readLabels(), detected);
  };
  /** Resolves the label text written to the annotation CSV. */
  const csvLabelName = (item: Annotation) => annotationLabel(item)?.name ?? item.labelId;
  /** Saves reviewer annotations and workspace state after validating the reviewer signature. */
  const saveReviewerWorkspace = async (signature: string) => {
    if (projectSaveBusy || !hasRecording || sourceVerificationRef.current || importBusyRef.current || reviewViewArrival || !primaryFile) return;
    const reviewerId = normalizeReviewerId(signature);
    if (!reviewerId) {
      setProjectSaveError("Enter a reviewing signature using letters, numbers, or hyphens.");
      return;
    }
    const folder = csvDirectoryId ? directoryCatalogWorkspacesRef.current.get(csvDirectoryId) : undefined;
    if (folder?.review && folder.review.reviewerId !== reviewerId) {
      setProjectSaveError(`Sign this review as ${folder.review.reviewerId}.`);
      return;
    }
    setProjectSaveBusy(true);
    setProjectSaveError("");
    try {
      flushSessionRef.current();
      const catalog = directoryCatalogs.find((item) => item.id === csvDirectoryId);
      const format = /^edf/.test(meta.format) ? "edf" : /\.dat$/i.test(primaryFile.name) ? "mat-dat" : "mat";
      const path = relativeFilePath(primaryFile);
      const sourceFiles = uploadedFileInputs.filter((file) => SUPPORTED_RECORDING_EXTENSIONS.has(recordingExtension(file)));
      const plan: DirectoryImportPlan = catalog?.plan ?? {
        format, recordings: [{ id: `directory:${path.toLowerCase()}`, relativePath: path, label: primaryFile.name,
          primary: primaryFile, files: sourceFiles.length ? sourceFiles : [primaryFile] }], supportingFiles: [],
      };
      const review = folder?.review ? structuredClone(folder.review)
        : newReviewWorkspace(await reviewFolderKey(plan), reviewerId, 1, false);
      const activeId = sessionTabs.find((tab) => tab.id === activeSessionId)?.directoryRecordingId ?? plan.recordings[0].id;
      if (!folder?.review) {
        const snapshot = sessionSnapshotsRef.current.get(activeSessionId)!;
        review.position = activeId;
        review.recordings[activeId] = {
          visitedAt: review.updatedAt, csvRows: [],
          review: { version: 2, annotations: annotationsRef.current, candidates: candidatesRef.current, activeCandidate,
            reviewer: reviewerId, recordingLabelsImported: recordingLabelsImportedRef.current,
            matlabExportIdentity: matlabExportIdentityFromInterpretation(sourceInterpretation), sourceInterpretation, savedAt: review.updatedAt },
          view: { viewStart: snapshot.viewStart, timebase, gain, montage, filters, traceDisplayMode, cursor: { time: cursorTime, locked: cursorLocked },
            selectedChannels: [...selectedChannels], focusedChannel, channelSelectionActive, selectedAnnotationId, selection, snapMode,
            spectrogramOpen, spectrogramChannels, spectrogramAnchor, anatomicalGroups, expandedChannels, channelGroupGap, channelFitRestore: snapshot.channelFitRestore,
            channelScrollTop: snapshot.channelScrollTop, waveformVerticalViewport, spectrogramFrequencyRange },
        };
        review.settings = { controlBindings, hiddenLabelTypes: [...hiddenLabelTypes], labelKeywords, labelsVisible,
          queueAcrossSessions, enabledEphysLabelIds: [...enabledEphysLabelIds], leftPanelOpen, sidebarTab, infoTab, labelsTab, toolbarTools, bottomTracksOpen };
        review.library = labelLibrary;
        review.customTools = customTools;
      }
      const recordings = plan.unfilteredRecordings ?? plan.recordings;
      if (folder && !folder.review) {
        for (const entry of recordings) {
          if (entry.id === activeId) continue;
          const session = folder.sessions.get(entry.id);
          const snapshot = session && sessionSnapshotsRef.current.get(session.sessionId);
          if (snapshot?.hasRecording) {
            review.recordings[entry.id] = {
              visitedAt: review.updatedAt, csvRows: [],
              review: { version: 2, annotations: snapshot.annotations, candidates: snapshot.candidates,
                activeCandidate: snapshot.activeCandidate, reviewer: reviewerId,
                sourceInterpretation: snapshot.sourceInterpretation, recordingLabelsImported: snapshot.recordingLabelsImported },
              view: { viewStart: snapshot.viewStart, timebase: snapshot.timebase, gain: snapshot.gain,
                montage: snapshot.montage, filters: snapshot.filters, traceDisplayMode: snapshot.traceDisplayMode,
                cursor: { time: snapshot.cursorTime, locked: snapshot.cursorLocked }, selectedChannels: snapshot.selectedChannels,
                focusedChannel: snapshot.focusedChannel, spectrogramChannels: snapshot.spectrogramChannels,
                anatomicalGroups: snapshot.anatomicalGroups, expandedChannels: snapshot.expandedChannels, channelGroupGap: snapshot.channelGroupGap, channelFitRestore: snapshot.channelFitRestore,
                channelScrollTop: snapshot.channelScrollTop, waveformVerticalViewport: snapshot.waveformVerticalViewport },
            };
          } else {
            const recovery = folder.eventRecovery?.get(entry.id);
            const raw = recovery && localStorage.getItem(`neurotrace:project:${recovery.key}`);
            if (raw) review.recordings[entry.id] = { visitedAt: review.updatedAt, csvRows: [], view: {}, review: JSON.parse(raw) };
          }
        }
      }
      const missingLabels: string[] = [];
      const labels: CsvRecording<Annotation>[] = [];
      const references = [];
      for (const entry of recordings) {
        const item = review.recordings[entry.id];
        let annotations = item?.review.annotations as Annotation[] | undefined ?? [];
        const interpretation = entry.id === activeId ? sourceInterpretation
          : item?.review.sourceInterpretation as Record<string, unknown> | null | undefined;
        if (item && plan.format === "edf" && item.review.recordingLabelsImported !== true) {
          try {
            const activeSource = sourceRef.current;
            const source = entry.id === activeId && activeSource instanceof EDFSource
              ? activeSource : await EDFSource.create(entry.primary, { parseAnnotations: false });
            annotations = await completeExportLabels(source, () => entry.id === activeId && sourceRef.current === source
              ? annotationsRef.current : annotations);
            item.review.annotations = annotations;
            item.review.recordingLabelsImported = true;
          } catch { missingLabels.push(entry.relativePath); }
        }
        annotations = annotations.map((annotation) => !annotation.reviewer && (annotation.origin === "manual"
          || (annotation.origin === "imported" && annotation.candidateId && !annotation.recordingLabel))
          ? { ...annotation, reviewer: reviewerId } : annotation);
        if (item) item.review.annotations = annotations;
        const files = entry.files.map((file) => ({ name: file.name, path: recordingSourcePath(file, interpretation), size: file.size }));
        references.push({ recording: entry.relativePath, files, format: plan.format });
        labels.push({ recording: entry.relativePath, annotations, reviewer: reviewerId, format: plan.format,
          sourcePath: recordingSourcePath(entry.primary, interpretation), files, reviewSessionId: review.reviewSessionId,
          candidates: item?.review.candidates as unknown[] | undefined, interpretation,
          recordingLabelsImported: item?.review.recordingLabelsImported === true });
      }
      review.settings.recordingReferences = references;
      review.updatedAt = new Date().toISOString();
      const names = reviewWorkspaceNames(review);
      const csv = serializeRecordingLabels(labels, csvLabelName, true);
      downloadBlob(names.annotations, new Blob([csv], { type: "text/csv;charset=utf-8" }));
      downloadBlob(names.workspace, new Blob([JSON.stringify(review)], { type: "application/json" }));
      if (folder?.review) folder.savedToDiskAt = folder.review.updatedAt;
      setReviewer(reviewerId);
      setReviewerProfileId(reviewerId);
      setShowProjectSave(false);
      setToast(missingLabels.length ? `Downloaded CSV and JSON. Some labels could not be read in ${missingLabels.slice(0, 3).join(", ")}.`
        : "Downloaded annotation CSV and workspace JSON.");
      notifyTutorialAction("annotations-saved");
    } catch (error) {
      setProjectSaveError(error instanceof Error ? error.message : "Could not prepare the review files.");
    } finally { setProjectSaveBusy(false); }
  };

  /** Closes the reviewer folder. */
  const closeReviewerFolder = async (catalogId = directoryCatalog?.id) => {
    if (!catalogId || importBusyRef.current || queuedDirectoryOpenRef.current || reviewViewArrival) return;
    const id = catalogId;
    const workspace = directoryCatalogWorkspacesRef.current.get(id);
    if (!workspace) return;
    const managed = workspace.review;
    const closing = sessionTabs.filter((tab) => tab.directoryId === id);
    const activeClosing = closing.some((tab) => tab.id === activeSessionId);
    if (activeClosing) flushSessionRef.current();
    importBusyRef.current = true;
    setImportBusy(true);
    let savedLocally = true;
    try {
      if (managed) await persistReviewWorkspace(managed);
      else if (closing.some(tab => sessionSnapshotsRef.current.get(tab.id)?.recoveryStatus === "error")) {
        setToast("Save this folder before closing; local recovery is unavailable");
        return;
      }
    } catch {
      savedLocally = false;
      if (workspace?.savedToDiskAt !== managed?.updatedAt && !window.confirm(
        "Browser autosave failed. Close this folder anyway? Save downloads a portable copy.",
      )) return;
    } finally {
      importBusyRef.current = false;
      setImportBusy(false);
    }
    for (const tab of closing) sessionSnapshotsRef.current.delete(tab.id);
    const remaining = sessionTabs.filter((tab) => tab.directoryId !== id);
    if (activeClosing) {
      const next = remaining.find((tab) => {
        const catalog = directoryCatalogs.find((item) => item.id === tab.directoryId);
        const review = catalog && directoryCatalogWorkspacesRef.current.get(catalog.id)?.review;
        return !catalog || !review || (tab.directoryRecordingId && canOpenReviewRecording(review, catalog.plan, tab.directoryRecordingId)
          && !review.recordings[tab.directoryRecordingId]?.completedAt);
      });
      const nextId = next?.id ?? makeId("session");
      const snapshot = sessionSnapshotsRef.current.get(nextId) ?? blankSessionSnapshot(demoSource, nextId);
      if (!next) {
        sessionSnapshotsRef.current.set(nextId, snapshot);
        remaining.push({ id: nextId, title: "Session 1", hasRecording: false, recoveryStatus: "saved", contentView: "recording" });
      }
      setActiveSessionId(nextId);
      applySessionSnapshot(snapshot);
    }
    setSessionTabs(remaining);
    directoryCatalogWorkspacesRef.current.delete(id);
    setDirectoryCatalogs((current) => current.filter((catalog) => catalog.id !== id));
    if (directoryCatalogIdRef.current === id) {
      directoryCatalogIdRef.current = null;
      directorySessionTabsRef.current = new Map();
      setDirectoryCatalog(null);
      setDirectoryStatuses({});
    }
    setShowDirectorySessions(false);
    setToast(savedLocally ? "Folder closed. Review progress was autosaved." : "Folder closed. Browser autosave was unavailable.");
  };


  // Moves focus into the active dialog and restores it when the dialog closes.
  useEffect(() => {
    const modalOpen = pendingLabel !== null || olderReviews !== null || showLabelLibrary || showEphysLabelPicker || showDirectorySessions || showHelp || showSettings || showChannels || showImport || showProjectSave || showSessionMap || showAnnotationEditor || queueDetailEntry || confirmCommit.length > 0;
    if (!modalOpen) return;
    const modal = document.querySelector<HTMLElement>(".modal-backdrop [role='dialog'], .modal-backdrop .session-map-modal, .modal-backdrop .confirm-modal");
    if (!modal) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const background = [
      document.querySelector<HTMLElement>(".topbar"),
      document.querySelector<HTMLElement>(".workspace-grid"),
    ].filter((element): element is HTMLElement => Boolean(element));
    background.forEach((element) => element.setAttribute("inert", ""));
    const focusableSelector = "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";
    const focusFrame = window.requestAnimationFrame(() => {
      const firstFocusable = [...modal.querySelectorAll<HTMLElement>(focusableSelector)].find((element) => element.offsetParent !== null);
      (firstFocusable ?? modal).focus();
    });
    /** Keeps keyboard focus inside the active modal dialog. */
    const trapFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const focusable = [...modal.querySelectorAll<HTMLElement>(focusableSelector)].filter((element) => element.offsetParent !== null);
      if (!focusable.length) {
        event.preventDefault();
        modal.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", trapFocus, true);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", trapFocus, true);
      background.forEach((element) => element.removeAttribute("inert"));
      previousFocus?.focus();
    };
  }, [confirmCommit.length, olderReviews, pendingLabel, queueDetailEntry, showAnnotationEditor, showChannels, showDirectorySessions, showEphysLabelPicker, showLabelLibrary, showLabelVisibilityFilter, showHelp, showImport, showProjectSave, showSessionMap, showSettings]);

  // Routes keyboard commands according to focus and the currently open dialog.
  useEffect(() => {
    /** Handles the key. */
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      // The recorder owns every captured key, including a newly assigned dialog-close key.
      if (event.isComposing || target?.closest("[data-shortcut-recorder]")) return;
      const action = shortcutAction(event, controlBindings, target === canvasRef.current ? ["workspace", "viewer", "waveform"] : ["workspace", "viewer"]);
      const historyShortcut = action === "undo" || action === "redo";
      const clearShortcut = action === "clear";
      const zoomShortcut = action === "zoomIn" || action === "zoomOut";
      // Coach controls own their local shortcuts, but view undo works after assisted zooms too.
      if (target?.closest(".tutorial-coach") && !historyShortcut) return;
      const interactiveTarget = target?.closest("input, textarea, select, button, a, [role='button'], [contenteditable='true']");
      const editingTarget = target?.closest("input, textarea, select, [contenteditable='true']");
      if (target?.closest(".spectrogram-panel") && !clearShortcut && !historyShortcut) return;
      const modalOpen = pendingLabel !== null || olderReviews !== null || showLabelLibrary || showEphysLabelPicker || showDirectorySessions || showHelp || showSettings || showChannels || showImport || showProjectSave || showSessionMap || showAnnotationEditor || queueDetailEntry || confirmCommit.length > 0;
      if (modalOpen && zoomShortcut && !editingTarget && !target?.closest("[data-shortcut-scope]")) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // The keyword picker closes first; a second Escape dismisses its directory dialog.
      if (event.key === "Escape" && target?.closest("[data-shortcut-scope='directory-keywords']")) return;
      if (clearShortcut && modalOpen && (!editingTarget || event.key === "Escape")) {
        event.preventDefault();
        if (confirmCommit.length) {
          setConfirmCommit([]);
          setCommitAdvanceAfter(false);
        }
        else if (pendingLabel) setPendingLabel(null);
        else if (olderReviews !== null) setOlderReviews(null);
        else if (showLabelVisibilityFilter) setShowLabelVisibilityFilter(false);
        else if (showEphysLabelPicker) setShowEphysLabelPicker(false);
        else if (showHelp) setShowHelp(false);
        else if (showSettings) setShowSettings(false);
        else if (showChannels) setShowChannels(false);
        else if (showSessionMap) setShowSessionMap(false);
        else if (showAnnotationEditor) setShowAnnotationEditor(false);
        else if (queueDetailEntry) setQueueDetailTarget(null);
        else if (showProjectSave && !projectSaveBusy) setShowProjectSave(false);
        else if (showLabelLibrary) setShowLabelLibrary(false);
        else if (showImport && !importBusy) setShowImport(false);
        else if (showDirectorySessions && !importBusy) setShowDirectorySessions(false);
        return;
      }
      if (modalOpen) return;
      if (editingTarget && !(clearShortcut && event.key === "Escape")) return;
      // Keep native text undo, but allow view undo after a toolbar button or spectrogram click.
      if (historyShortcut) {
        event.preventDefault();
        event.stopPropagation();
        if (hasRecording) {
          if (action === "redo") redo();
          else if (markOnset !== null && !event.metaKey && !event.ctrlKey) {
            setMarkOnset(null);
            setActiveTool("seizure");
            setToast("Pending seizure onset removed");
          } else undo();
        }
        return;
      }
      if (clearShortcut) {
        event.preventDefault();
        if (dragAnnotationRef.current) {
          dragAnnotationRef.current = null;
          pendingAnnotationDragRef.current = null;
        }
        setAnnotationDragPreview(null);
        setAnnotationSelectionBox(null);
        annotationSelectionRef.current = null;
        (event.target as HTMLElement | null)?.blur?.();
        setSelectedAnnotationId(null);
        setSelectedAnnotationIds(new Set());
        setSelection(null);
        setInspectionRange(null);
        setMarkOnset(null);
        setCursorLocked(false);
        clearChannelSelection();
        pointerRef.current = null;
        pendingCursorRef.current = null;
        if (cursorFrameRef.current !== null) {
          window.cancelAnimationFrame(cursorFrameRef.current);
          cursorFrameRef.current = null;
        }
        setInspectionDragging(false);
        notifyTutorialAction("channel-focus-cleared");
        setDragGhost(null);
        setShowSessionContextPicker(false);
        setActiveTool("cursor");
        setBoxZoomActive(false);
        setToast("Selections, active channel, and pinned cursor cleared");
        return;
      }
      if (interactiveTarget) return;
      // Focused panels own their local bindings, even when customized to viewer keys.
      if (target?.closest("[data-shortcut-scope]")) return;
      if (zoomShortcut) {
        event.preventDefault();
        event.stopPropagation();
        if (hasRecording) zoomTimeWindow(action === "zoomIn" ? "in" : "out", cursorLocked ? cursorTime : undefined);
        return;
      }
      if (!hasRecording) {
        if (action === "help") { event.preventDefault(); setShowHelp(true); }
        return;
      }
      if (!action) return;
      event.preventDefault();
      if (action === "panLeft" || action === "panLeftFast" || action === "panRight" || action === "panRightFast") {
        const direction = action === "panLeft" || action === "panLeftFast" ? -1 : 1;
        const fast = action.endsWith("Fast");
        if (selectedAnnotationIds.size) moveSelectedAnnotations(direction, fast);
        else { setViewStartSafe((value) => value + direction * (fast ? 10 : 1)); notifyTutorialAction("waveform-panned"); }
      } else if (action === "pageForward") {
        event.preventDefault(); setViewStartSafe((value) => value + timebase);
        notifyTutorialAction("transport-used");
      } else if (action === "pageBack") {
        event.preventDefault(); setViewStartSafe((value) => value - timebase);
        notifyTutorialAction("transport-used");
      } else if (action === "ictalOnset") {
        setMarkOnset(cursorTime); setActiveTool("seizure"); setToast(`Onset placed at ${formatClock(cursorTime, true)} — offset shortcut: ${shortcutHint(controlBindings, "ictalOffset")}`);
      } else if (action === "ictalOffset" && markOnset !== null) {
        if (cursorTime > markOnset) { addAnnotation(LABEL_BY_ID.get("ictal")!, markOnset, cursorTime); setMarkOnset(null); setActiveTool("cursor"); }
        else setToast("Offset must be after onset");
      } else if (action === "commit" || action === "confirmWaveform") {
        const selectedBelongsToActiveCandidate = !selectedAnnotation
          || (selectedAnnotation.id === activeCandidateAnnotation?.id
            && selectedAnnotation.candidateId === activeCandidateItem?.id
            && selectedAnnotation.labelId === "ictal");
        if (activeCandidateItem && activeCandidateVisible
          && !["reviewed", "skipped", "conflict"].includes(activeCandidateItem.status)
          && selectedBelongsToActiveCandidate) acceptActiveCandidate();
        else commitSelected();
      } else if (action === "delete" && selectedAnnotationIds.size) {
        event.preventDefault(); deleteSelectedAnnotations();
      } else if (action === "nextCandidate" && filteredQueueEntries.length) {
        selectInstanceQueueEntry(filteredQueueEntries[Math.min(filteredQueueEntries.length - 1, activeFilteredQueueIndex + 1)].index);
      } else if (action === "previousCandidate" && filteredQueueEntries.length) {
        selectInstanceQueueEntry(filteredQueueEntries[Math.max(0, activeFilteredQueueIndex - 1)].index);
      } else if (action === "help") {
        setShowHelp(true);
      } else if (action.startsWith("label:")) {
        const label = LABEL_BY_ID.get(action.slice(6));
        if (label) placePaletteLabel(label);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [acceptActiveCandidate, activeCandidate, activeCandidateAnnotation, activeCandidateItem, activeCandidateVisible, activeFilteredQueueIndex, addAnnotation, candidates, commitSelected, confirmCommit.length, controlBindings, clearChannelSelection, cursorLocked, cursorTime, deleteSelectedAnnotations, filteredQueueEntries, hasRecording, importBusy, markOnset, moveSelectedAnnotations, olderReviews, pendingLabel, placePaletteLabel, projectSaveBusy, queueDetailEntry, redo, selectInstanceQueueEntry, selectedAnnotation, selectedAnnotationIds, setShowImport, setViewStartSafe, showAnnotationEditor, showChannels, showDirectorySessions, showEphysLabelPicker, showLabelLibrary, showLabelVisibilityFilter, showHelp, showImport, showProjectSave, showSessionMap, showSettings, timebase, undo, zoomTimeWindow]);

  const overviewLeft = (Math.max(0, viewStart) / Math.max(1, meta.durationSec)) * 100;
  const overviewWidth = Math.min(100, ((Math.min(meta.durationSec, viewStart + timebase) - Math.max(0, viewStart)) / Math.max(1, meta.durationSec)) * 100);
  const activeLabelGroups = [
    { label: "Sz", ids: ["preictal", "ictal", "postictal"] },
    { label: "IIIC", ids: ["gpd", "lpd", "bipd", "grda", "lrda", "gsw"] },
    { label: "Ictal Pathology", ids: ["spikes", "slowing", "suppression"] },
    { label: "Wake / Sleep", ids: ["wake", "sleep-unspecified", "rem", "n1", "n2", "n3"] },
    { label: "Other", ids: ["normal", "abnormal", "artifact", "uncertain"] },
  ] as const;
  const selectableEphysLabels = activeLabelGroups.flatMap(({ ids }) => ids
    .map((id) => LABEL_BY_ID.get(id))
    .filter((label): label is LabelDefinition => label !== undefined && !label.hidden));
  const rightEphysLabelGroups = activeLabelGroups.map(({ label, ids }) => ({
    label,
    labels: ids
      .map((id) => LABEL_BY_ID.get(id))
      .filter((item): item is LabelDefinition => item !== undefined
        && !item.hidden
        && enabledEphysLabelIds.has(item.id)
        && item.name.toLowerCase().includes(paletteSearch.toLowerCase())),
  })).filter(({ labels }) => labels.length > 0);
  const filteredLabels = LABELS.filter((label) => !label.hidden && label.name.toLowerCase().includes(paletteSearch.toLowerCase()));
  const entireSessionContexts = filteredLabels.filter((label) => label.track === "context" && label.geometry === "session");
  const rightContextLabels = ["clinical", "medication", "note"]
    .map((id) => LABEL_BY_ID.get(id))
    .filter((label): label is LabelDefinition => label !== undefined && label.name.toLowerCase().includes(paletteSearch.toLowerCase()));
  const dictionaryPaletteLabels = useMemo(() => {
    const definition = LABEL_BY_ID.get("dictionary-label")!;
    const aliases = new Map(labelLibrary.aliases.map((entry) => [entry.key, entry]));
    return labelLibrary.labels.map((item) => {
      const alias = aliases.get(`dictionary:${item.id}`);
      return {
        ...definition,
        name: alias?.alias || item.name,
        short: item.code || item.name,
        dictionaryLabel: item,
        description: alias?.description || item.description,
      };
    });
  }, [labelLibrary]);
  const pinnedLabelTools = toolbarTools.flatMap(id => {
    if (!isLabelToolbarTool(id)) return [];
    const labelId = id.slice("label:".length);
    const label = labelId.startsWith("dictionary:")
      ? dictionaryPaletteLabels.find(item => `dictionary:${item.dictionaryLabel.id}` === labelId)
      : LABEL_BY_ID.get(labelId);
    return [{ id, definition: label, label: label ? label.name : labelId.replace(/^dictionary:/, "Dictionary label ") }];
  });
  /** Renders the control that adds or removes a label shortcut from the toolbar. */
  const labelPin = (label: LabelDefinition) => {
    const id: ToolbarToolId = label.dictionaryLabel ? `label:dictionary:${label.dictionaryLabel.id}` : `label:${label.id}`;
    const pinned = toolbarTools.includes(id);
    const name = PALETTE_BUTTON_NAMES[label.id] ?? label.name;
    return <button type="button" className="tool-pin label-toolbar-pin" data-tutorial="label-toolbar-pin"
      aria-label={pinned ? `Remove ${name} from toolbar` : `Add ${name} to toolbar`}
      aria-pressed={pinned}
      title={pinned ? "Remove label from toolbar" : "Add label to toolbar"}
      onClick={() => setToolbarTools(current => current.includes(id) ? current.filter(tool => tool !== id) : [...current, id])}
    >{pinned ? "−" : "+"}</button>;
  };
  const sessionContextAnnotations = displayAnnotations.filter((item) => item.track === "context" && annotationGeometry(item) === "session");
  const channelOptions = useMemo(() => {
    const groups = new Map<string, { name: string; index: number }[]>();
    meta.channelLabels.forEach((name, index) => {
      const group = (channelGroupingMode === "name" ? channelNameGroup(name) : matlabDisplayGroup(name)) ?? "Other channels";
      const members = groups.get(group) ?? [];
      members.push({ name, index });
      groups.set(group, members);
    });
    return [...groups];
  }, [channelGroupingMode, meta.channelLabels]);
  /** Sets the channel visibility. */
  const setChannelVisibility = (indices: number[], enabled: boolean) => {
    if (!enabled) clearChannelSelection();
    setSelectedChannels((current) => {
      const next = new Set(current);
      for (const index of indices) {
        if (enabled) next.add(index);
        else next.delete(index);
      }
      return next;
    });
  };
  const channelQuery = channelSearch.trim().toLowerCase();
  // Visibility affects rendering only; saved annotations and exports stay intact.
  const renderAnnotations = useMemo(() => !labelsVisible ? [] : annotationDragPreview
    ? displayAnnotations.map((item) => annotationDragPreview.patches[item.id]
      ? normalizeAnnotationGeometry({ ...item, ...annotationDragPreview.patches[item.id] }, meta.durationSec)
      : item)
    : displayAnnotations, [annotationDragPreview, displayAnnotations, labelsVisible, meta.durationSec]);
  const visibleAnnotations = useMemo(
    () => renderAnnotations.filter((item) => annotationOverlapsWindow(item, viewStart, viewStart + timebase)),
    [renderAnnotations, timebase, viewStart],
  );
  const bottomAnnotations = useMemo(
    () => visibleAnnotations.filter((item) => annotationGeometry(item) !== "session"),
    [visibleAnnotations],
  );
  const timelineUsesDensity = bottomTracksOpen
    && timebase > 5 * 60
    && bottomAnnotations.length > MAX_INTERACTIVE_TIMELINE_ANNOTATIONS;
  const timelineDensityBins = useMemo(
    () => timelineUsesDensity
      ? clusterTimelineDensity(
        bottomAnnotations,
        { start: viewStart, end: viewStart + timebase },
        TIMELINE_DENSITY_BINS_PER_TRACK,
      )
      : [],
    [bottomAnnotations, timebase, timelineUsesDensity, viewStart],
  );
  const contextLaneLayout = useMemo(
    () => timelineUsesDensity
      ? { lanes: new Map<string, number>(), laneCount: 1 }
      : assignAnnotationLanes(bottomAnnotations.filter((item) => item.track === "context")),
    [bottomAnnotations, timelineUsesDensity],
  );
  const contextLaneHeight = 34;
  // Fit visible labels until the user chooses a height by dragging the track edge.
  const contextTrackHeight = contextTrackHeightOverride
    ?? clamp(contextLaneLayout.laneCount * contextLaneHeight + 10, 46, 420);
  const contextLaneCapacity = Math.max(1, Math.floor((contextTrackHeight - 10) / contextLaneHeight));
  const contextLaneStep = contextLaneLayout.laneCount <= contextLaneCapacity
    ? contextLaneHeight
    : contextLaneCapacity > 1
      ? Math.max(10, (contextTrackHeight - contextLaneHeight - 10) / (contextLaneCapacity - 1))
      : 0;
  const tracks: Array<{ id: TrackId; label: string }> = [
    { id: "context", label: "Context Labels" },
    { id: "windowed", label: "ePhys Window Labels" },
    { id: "instance", label: "ePhys Instance Labels" },
  ];
  const gridDivisions = timebase <= 30 ? Math.max(2, Math.ceil(timebase / 5)) : 10;
  /** Selects the sidebar tool. */
  const selectSidebarTool = (view: "labels" | "inspect") => {
    setLeftPanelOpen(true);
    setSidebarTab(view === "inspect" ? "info" : "labels");
    if (view === "inspect") setInfoTab("window");
    if (view === "labels") setLabelsTab("create");
    if (view === "inspect") {
      setToast(inspectionRange || selection || channelSelectionActive
        ? "General info opened for the current waveform selection"
        : "General info ready — select a waveform point or range");
    } else {
      setToast(boxZoomActive
        ? "Labeling tools open — Box zoom remains active"
        : "Labeling mode — drag across time to select a labeling window");
    }
  };

  /** Explicit, synchronous view actions only. Never choose files, labels, or save contents. */
  const assistTutorial = (action: TutorialAssistAction): boolean => {
    const modalOpen = pendingLabel !== null || olderReviews !== null || showLabelLibrary || showEphysLabelPicker || showDirectorySessions || showSettings || showChannels || showImport || showProjectSave
      || showSessionMap || showAnnotationEditor || Boolean(queueDetailEntry) || confirmCommit.length > 0;
    if (modalOpen) return (action === "open-import" && showImport) || (action === "open-save" && showProjectSave)
      || (action === "open-settings" && showSettings)
      || (action === "open-channels" && showChannels) || (action === "open-label-picker" && showEphysLabelPicker)
      || (action === "open-directory-list" && showDirectorySessions) || (action === "open-label-filter" && showLabelVisibilityFilter);
    if (action === "open-import") { setShowImport(true); return true; }
    if (action === "open-save") { setProjectSaveError(""); setShowProjectSave(true); return true; }
    if (action === "open-settings") { setShowSettings(true); return true; }
    if (action === "open-directory-list") {
      if (!directoryCatalog) return false;
      setShowDirectorySessions(true); return true;
    }
    if (!hasRecording || activeSessionContentView !== "recording") return false;
    /** Activates an enabled, visible tutorial target button. */
    const clickControl = (anchor: string) => {
      const button = document.querySelector<HTMLButtonElement>(`button[data-tutorial="${anchor}"]`);
      if (!button || button.disabled || !button.getClientRects().length) return false;
      button.click();
      return true;
    };
    /** Moves the time. */
    const moveTime = (distance: number) => {
      const start = viewStartRef.current;
      const next = Math.min(Math.max(0, meta.durationSec - timebase), start + distance);
      const destination = next === start ? Math.max(0, start - distance) : next;
      if (destination === start) return false;
      setPlaying(false);
      setViewStartSafe(destination);
      return true;
    };
    switch (action) {
      case "show-label-panel": selectSidebarTool("labels"); return true;
      case "show-label-tracks": setBottomTracksOpen(true); return true;
      case "jump-overview": case "page-forward": return moveTime(timebase);
      case "pan-waveform": return moveTime(1);
      case "shorten-window": case "zoom-waveform": {
        const next = Math.max(Math.min(minimumRenderableWindow, meta.durationSec), timebase / 2);
        if (next >= timebase) return false;
        setPlaying(false);
        setTimeWindow(next);
        setWindowDraftValue(null);
        return true;
      }
      case "enable-waveform-zoom": return boxZoomActive || clickControl("waveform-zoom");
      case "disable-waveform-zoom": return !boxZoomActive || clickControl("waveform-zoom");
      case "open-channels": setShowChannels(true); return true;
      case "open-label-filter": setLeftPanelOpen(true); setSidebarTab("labels"); setLabelsTab("events"); setShowLabelVisibilityFilter(true); return true;
      case "increase-gain": changeZoomView({ gain: stepDisplayGain(gain, gain >= MAX_DISPLAY_GAIN ? -1 : 1) }); return true;
      case "toggle-clamp": return clickControl("clamp");
      case "open-filters": setLeftPanelOpen(true); setSidebarTab("view"); setShowFilters(true); return true;
      case "open-spectrogram": setSpectrogramOpen(true); return true;
      case "clear-channel-focus": clearChannelSelection(); return true;
      case "spectrogram-browse": return clickControl("spectrogram-browse");
      case "spectrogram-zoom-tool": return clickControl("spectrogram-zoom");
      case "spectrogram-reset": return clickControl("spectrogram-reset");
      case "select-time-window": {
        if (!reviewReady || !display.data.length) return false;
        setPlaying(false);
        setBoxZoomActive(false);
        setActiveTool("cursor");
        setMarkOnset(null);
        const start = viewStart + timebase / 4;
        const end = Math.min(meta.durationSec, viewStart + timebase * 3 / 4);
        if (end <= start) return false;
        setSelection({ start, end });
        setCursorTime(start);
        setCursorLocked(true);
        return true;
      }
      case "open-label-picker": selectSidebarTool("labels"); setShowEphysLabelPicker(true); return true;
      case "open-session-label-picker":
        if (!reviewReady) return false;
        setLeftPanelOpen(true); setSidebarTab("labels"); setLabelsTab("session"); setShowSessionContextPicker(true); return true;
      case "toggle-labels": setLabelsVisible((value) => !value); return true;
    }
  };
  const activeDisplayViews: ArrayBufferView[] = [
    ...display.data,
    ...display.envelopes.flatMap((envelope) => envelope
      ? [envelope.minima, envelope.maxima, envelope.gaps]
      : []),
  ];
  const activeDisplayVisibleBytes = activeDisplayViews.reduce((sum, view) => sum + view.byteLength, 0);
  const activeBackingBuffers = new Set(activeDisplayViews.map((view) => view.buffer));
  const activeDisplayBytes = [...activeBackingBuffers].reduce((sum, buffer) => sum + buffer.byteLength, 0);
  const matchingSpectrogram = spectrogramState
    && spectrogramState.requestKey === spectrogramInputPlan.requestKey
      ? spectrogramState
      : null;
  const spectrogramLabel = spectrogramInputPlan.plan?.label ?? "Select a waveform channel";

  /** Toggles the fit channels. */
  const toggleFitChannels = () => {
    const { expandedChannels, verticalViewport, channelScrollTop, channelGroupGap, channelFitRestore } = readZoomView();
    if (channelFitRestore) {
      changeZoomView({ ...channelFitRestore, channelFitRestore: null });
      setToast("Previous channel layout restored");
      return;
    }
    changeZoomView({
      expandedChannels: false, verticalViewport: null, channelScrollTop: 0,
      channelFitRestore: { expandedChannels, verticalViewport, channelScrollTop, channelGroupGap },
    });
    setToast("All enabled channels fitted");
  };
  const viewTools: Record<WorkspaceToolId, React.ReactNode> = {
    spectrogram: (
      <button className={`spectrum-button ${spectrogramOpen ? "active" : ""}`} data-tutorial="spectrogram-toggle" aria-label="Spectrogram" title="Shift-click channel names to average their spectrogram power" disabled={!hasRecording} onClick={() => setSpectrogramOpen((value) => !value)}><span className="spectrum-glyph" aria-hidden="true"><i /><i /><i /><i /></span><b>Spectrogram</b></button>
    ),
    montage: (
      <label className="toolbar-select" data-tutorial="montage"><span>Montage</span><select aria-label="Montage" disabled={!hasRecording} value={montage} onChange={(event) => setMontage(event.target.value as MontageMode)}><option value="referential">Recorded reference</option><option value="average">Average reference</option><option value="bipolar">{bipolarMontageLabel(meta.channelLabels)}</option></select></label>
    ),
    groups: (
      <button
        className={`compact-toggle ${!anatomicalGroups ? "active" : ""}`}
        data-tutorial="channel-groups"
        aria-label={anatomicalGroups ? "Ungroup channels" : "Group channels"}
        aria-pressed={!anatomicalGroups}
        disabled={!hasRecording || !anatomicalGroupsAvailable}
        title={anatomicalGroups ? "Show channels without grouping" : anatomicalGroupsAvailable
          ? channelGroupingMode === "name" ? "Group channels by name" : "Group anatomical channels as in MATLAB"
          : "No channel name groups available"}
        onClick={() => changeZoomView({ anatomicalGroups: !anatomicalGroups, verticalViewport: null, channelScrollTop: 0 })}
      >{anatomicalGroups ? "Ungroup" : "Group"}</button>
    ),
    filters: (
      <button className={`compact-toggle ${showFilters ? "active" : ""}`} data-tutorial="filters" aria-label="Filters" aria-expanded={showFilters} disabled={!hasRecording} onClick={() => { setShowFilters((value) => !value); setSidebarTab("view"); setLeftPanelOpen(true); }}><span className="filter-glyph">≋</span> Filters <i>{filters.enabled ? `Custom ${filters.highPassHz}–${filters.lowPassHz} · ${filters.notchHz}Hz` : "MATLAB"}</i></button>
    ),
    gain: (
      <div className="gain-control" data-tutorial="gain" role="group" aria-label="Gain">
        <span>Gain</span>
        <label className="gain-amount-field"><input
          key={`${activeSessionId}:${sessionKey}:${gain}`}
          disabled={!hasRecording}
          aria-label="Gain multiplier"
          title={`Gain 0.01–4× · ${shortcutHint(controlBindings, "gainApply")} or leave the field to apply · ${shortcutHint(controlBindings, "clear")} to cancel`}
          type="number" min={MIN_DISPLAY_GAIN} max={MAX_DISPLAY_GAIN} step="0.01"
          defaultValue={gain}
          onBlur={(event) => commitGainInput(event.currentTarget)}
          onKeyDown={(event) => {
            const apply = matchesShortcut(event, controlBindings, "gainApply");
            const cancel = matchesShortcut(event, controlBindings, "clear");
            if (!apply && !cancel) return;
            event.preventDefault();
            event.stopPropagation();
            if (cancel) event.currentTarget.value = String(gain);
            event.currentTarget.blur();
          }}
        /><b aria-hidden="true">×</b></label>
        <div className="gain-step-buttons">
          <button disabled={!hasRecording || gain >= MAX_DISPLAY_GAIN} aria-label="Increase gain" title="Increase gain" onClick={() => changeZoomView({ gain: stepDisplayGain(readZoomView().gain, 1) })}>+</button>
          <button disabled={!hasRecording || gain <= MIN_DISPLAY_GAIN} aria-label="Decrease gain" title="Decrease gain" onClick={() => changeZoomView({ gain: stepDisplayGain(readZoomView().gain, -1) })}>−</button>
        </div>
      </div>
    ),
    clamp: (
      <button
        className={`trace-display-toggle ${traceDisplayMode === "overlap" ? "active" : ""}`}
        data-tutorial="clamp"
        disabled={!hasRecording}
        aria-label="Allow channel traces to overlap"
        aria-pressed={traceDisplayMode === "overlap"}
        title={traceDisplayMode === "clamped" ? "Switch to overlapping channel traces" : "Switch to clamped traces with overflow heat lines"}
        onClick={() => {
          const nextMode = traceDisplayMode === "clamped" ? "overlap" : "clamped";
          setTraceDisplayMode(nextMode);
          setToast(nextMode === "overlap" ? "Channel traces may now overlap" : "Channel traces clamped with voltage heat lines");
        }}
      ><span aria-hidden="true">≋</span><b>{traceDisplayMode === "clamped" ? "Clamped" : "Overlap"}</b></button>
    ),
    tracks: <button className={`compact-toggle ${bottomTracksOpen ? "active" : ""}`} aria-label={`${bottomTracksOpen ? "Hide" : "Show"} bottom label tracks`} aria-pressed={bottomTracksOpen} onClick={() => setBottomTracksOpen(value => !value)}>Label tracks</button>,
  };

  return (
    <main
      className={`neuro-app ${fileDragActive ? "file-drag-active" : ""} ${directoryCatalogs.length ? "with-directory-tabs" : ""}`}
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        fileDragDepthRef.current += 1;
        setFileDragActive(true);
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDragLeave={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1);
        if (fileDragDepthRef.current === 0) setFileDragActive(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        fileDragDepthRef.current = 0;
        setFileDragActive(false);
        if (!importBusyRef.current) void handleDroppedRecordingFiles(event.dataTransfer);
      }}
    >
      {fileDragActive && <div className="file-drop-overlay" aria-hidden="true"><span>＋</span><strong>Add recordings, companions, or custom definitions</strong><small>Dictionaries, words, equations, filters, labels, and channel groups are accepted</small></div>}
      <header className="topbar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /><i /></span>
          <div><strong>NEUROTRACE</strong><span>Clinical EEG Studio</span></div>
        </div>
        <nav className="session-tab-strip" data-tutorial="sessions" data-shortcut-scope="sessionTabs" role="tablist" aria-label="EEG sessions" onKeyDown={(event) => {
          const action = shortcutAction(event, controlBindings, ["sessionTabs"]);
          if (!action || importBusy) return;
          event.preventDefault();
          const currentIndex = Math.max(0, sessionTabs.findIndex((tab) => tab.id === activeSessionId));
          const nextIndex = action === "sessionFirst"
            ? 0
            : action === "sessionLast"
              ? sessionTabs.length - 1
              : (currentIndex + (action === "sessionNext" ? 1 : -1) + sessionTabs.length) % sessionTabs.length;
          const nextId = sessionTabs[nextIndex]?.id;
          if (!nextId) return;
          switchSession(nextId);
          window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-session-tab="${nextId}"]`)?.focus());
        }}>
          <div className="session-tabs">
            {directoryHeaders.map((group) => {
              const catalog = directoryCatalogs.find((entry) => entry.id === group.catalogId);
              const activeTab = sessionTabs.find((tab) => tab.id === activeSessionId);
              const previous = catalog && adjacentDirectoryRecording(catalog, activeTab, -1);
              const next = catalog && adjacentDirectoryRecording(catalog, activeTab, 1);
              const navigationBusy = importBusy || Boolean(queuedDirectoryOpen) || Boolean(pendingDat) || !hasRecording;
              return <div
                key={group.key}
                className={`directory-tab-header ${group.sessionIds.includes(activeSessionId) ? "active" : ""}`}
                style={{ gridColumn: `${group.column} / span ${group.span}` }}
                data-directory-id={group.catalogId}
              >
                <button
                  id={`directory-header-${group.key}`}
                  className="directory-sessions-toggle directory-tab-open"
                  data-tutorial={group.sessionIds.includes(activeSessionId) ? "directory-header" : undefined}
                  disabled={importBusy || Boolean(queuedDirectoryOpen)}
                  aria-label={`Open directory sessions from ${group.label} (${group.total})`}
                  aria-haspopup="dialog"
                  aria-expanded={showDirectorySessions && directoryCatalog?.id === group.catalogId}
                  aria-controls="directory-sessions-dialog"
                  title={`${group.label} · ${group.sessionIds.length} open · ${group.total} recordings · Open directory sessions`}
                  onClick={() => openDirectoryCatalog(group.catalogId)}
                ><svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M1.5 4.5V3h5l1.5 2h6.5v8H1.5z" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg><span className="directory-tab-name">{group.label}</span></button>
                <div className="directory-tab-navigation">
                  <button className={`directory-tab-step ${biasLocks ? "bias-locked" : ""}`} disabled={biasLocks || navigationBusy || !previous || catalog?.review?.blind}
                    data-tutorial={group.sessionIds.includes(activeSessionId) ? "directory-previous" : undefined}
                    aria-label={`Previous file in ${group.label}${biasLocks ? " (locked by Bias Locks)" : ""}`}
                    title={catalog?.review?.blind ? "Blind review blocks opening earlier recordings" : biasLocks ? "Backward directory navigation is locked by Bias Locks" : previous ? `Previous: ${previous.relativePath}` : "No previous file for the viewed session"}
                    onClick={() => navigateDirectoryRecording(group.catalogId, -1)}>{biasLocks
                      ? <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5 7V4a3 3 0 0 1 6 0v3" /></svg>
                      : <span aria-hidden="true">‹</span>}</button>
                  <button className="directory-tab-step" disabled={navigationBusy || !next}
                    data-tutorial={group.sessionIds.includes(activeSessionId) ? "directory-next" : undefined}
                    aria-label={`Next file in ${group.label}`} title={next ? `Next: ${next.relativePath}` : "No next file for the viewed session"}
                    onClick={() => navigateDirectoryRecording(group.catalogId, 1)}><span aria-hidden="true">›</span></button>
                </div>
                <span className="directory-tab-count">{group.total}</span>
                <button className="directory-tab-close" disabled={navigationBusy || Boolean(reviewViewArrival)} aria-label={`Close folder ${group.label}`} title={`Close folder ${group.label}`} onClick={() => void closeReviewerFolder(group.catalogId)}>×</button>
              </div>;
            })}
            {sessionTabs.map((tab, index) => {
              const tabRecovery = tab.id === activeSessionId ? recoveryStatus : tab.recoveryStatus;
              const tabHasRecording = tab.id === activeSessionId ? hasRecording : tab.hasRecording;
              return <div className="session-tab-shell" key={tab.id} style={{ gridColumn: index + 1 }} data-directory-id={tab.directoryId}>
                <button
                  role="tab"
                  aria-selected={tab.id === activeSessionId}
                  aria-controls="active-session-workspace"
                  tabIndex={tab.id === activeSessionId ? 0 : -1}
                  data-session-tab={tab.id}
                  className={`session-tab ${tab.id === activeSessionId ? "active" : ""}`}
                  disabled={importBusy}
                  onClick={() => switchSession(tab.id)}
                  title={`${tab.title}${tabRecovery === "error" ? " · local recovery unavailable" : tabHasRecording ? " · locally recoverable" : " · blank"}`}
                ><span className={`session-tab-dot ${tabRecovery === "error" ? "error" : tabHasRecording ? "loaded" : "blank"}`} /><SessionTabTitle title={tab.title} /></button>
                <button className="session-tab-close" disabled={importBusy} aria-label={`Close ${tab.title}`} title={`Close ${tab.title}`} onClick={() => closeSession(tab.id)}>×</button>
              </div>;
            })}
          </div>
          <button className="add-session-tab" disabled={importBusy} aria-label="Add blank session" title="Add blank session" onClick={createBlankSession}>+</button>
        </nav>
      </header>

      <div className={`workspace-grid unified-workspace ${leftPanelOpen ? "" : "left-collapsed"}`}
        onPointerDownCapture={(event) => {
          if (event.button !== 0) return;
          const target = event.target as Element;
          // Analysis, labeling, and resize controls retain the selection they operate on.
          if (target.closest("canvas, .channel-rail, .spectrogram-panel, button, input, textarea, select, a, summary, [role='button'], [role='separator'], [role='slider'], [draggable='true'], [contenteditable='true']")) return;
          clearChannelSelection();
        }}>
        <aside className="left-sidebar" data-tutorial="recording-panel" aria-label="Workspace sidebar">
          <div className="workspace-sidebar-nav">
            <WorkspaceTabs label="Workspace sections" id="workspace" tabs={WORKSPACE_TABS} value={sidebarTab} onChange={setSidebarTab} />
            <button className="sidebar-mobile-close" aria-label="Hide workspace sidebar" onClick={() => setLeftPanelOpen(false)}>‹</button>
          </div>
          <div className="workspace-sidebar-body" role="tabpanel" id={`workspace-panel-${sidebarTab}`} aria-labelledby={`workspace-tab-${sidebarTab}`}>
            {sidebarTab === "info" && <div className="info-workspace">
              <WorkspaceTabs label="Info sections" id="info" tabs={INFO_TABS} value={infoTab} onChange={setInfoTab} />
              <div className="info-tab-body" role="tabpanel" id={`info-panel-${infoTab}`} aria-labelledby={`info-tab-${infoTab}`}>
                {infoTab === "files" && <div className="sidebar-pane-stack compact-info-stack" data-pane-layout="folder-file">
                  <section className="sidebar-pane" aria-label="Folder info">
                    <header className="sidebar-pane-heading"><h2>Folder info</h2></header>
                    <div className="sidebar-pane-content">
                      {directoryCatalog ? <>
                        <dl className="sidebar-info-grid">
                          <div className="info-wide"><dt>Folder</dt><dd title={directoryHeaders.find(group => group.catalogId === directoryCatalog.id)?.label}>{directoryHeaders.find(group => group.catalogId === directoryCatalog.id)?.label || "Loaded folder"}</dd></div>
                          <div><dt>Recordings</dt><dd>{directoryCatalog.plan.recordings.length}</dd></div>
                          <div><dt>Open files</dt><dd>{sessionTabs.filter(tab => tab.directoryId === directoryCatalog.id).length}</dd></div>
                          <div><dt>File type</dt><dd>{directoryCatalog.plan.format.toUpperCase()}</dd></div>
                          <div><dt>Reviewer</dt><dd title={directoryCatalog.review?.reviewerId || reviewer || "—"}>{directoryCatalog.review?.reviewerId || reviewer || "—"}</dd></div>
                        </dl>
                        <button className="button secondary folder-files-button" onClick={() => setShowDirectorySessions(true)}>Open Loaded Folder</button>
                      </> : <p className="sidebar-empty-message">{hasRecording ? "Individual file loaded. No folder selected." : "No folder selected."}</p>}
                    </div>
                  </section>
                  <section className="sidebar-pane" aria-label="File info">
                    <header className="sidebar-pane-heading"><h2>File info</h2></header>
                    <div className="sidebar-pane-content">
                      <dl className="sidebar-info-grid">
                        <div className="info-wide"><dt>File name</dt><dd title={meta.name}>{hasRecording ? meta.name : "—"}</dd></div>
                        <div className="info-wide"><dt>File path</dt><dd title={primaryFile ? relativeFilePath(primaryFile) : undefined}>{primaryFile ? relativeFilePath(primaryFile) : "—"}</dd></div>
                        <div><dt>Format</dt><dd>{hasRecording ? meta.format.toUpperCase() : "—"}</dd></div>
                        <div><dt>Size</dt><dd>{hasRecording ? formatByteCount(primaryFile?.size ?? meta.byteLength ?? 0) : "—"}</dd></div>
                      </dl>
                      <dl className="sidebar-info-grid" aria-label="Recording details">
                        <div><dt>Channels</dt><dd>{hasRecording ? meta.channelLabels.length : "—"}</dd></div>
                        <div><dt>Sample rate</dt><dd>{hasRecording ? `${primarySampleRate(meta)} Hz` : "—"}</dd></div>
                        <div><dt>Type</dt><dd>{hasRecording ? recordingType : "—"}</dd></div>
                        <div><dt>Duration</dt><dd>{hasRecording ? formatClock(meta.durationSec, true) : "—"}</dd></div>
                        <div><dt>Detected labels</dt><dd>{annotations.filter(item => item.recordingLabel).length}</dd></div>
                        <div><dt>Created labels</dt><dd>{annotations.filter(item => !item.recordingLabel).length}</dd></div>
                        <div><dt>Total labels</dt><dd>{annotations.length}</dd></div>
                        <div><dt>Signal values</dt><dd>{hasRecording ? meta.sampleRates.reduce((count, rate) => count + Math.round(rate * meta.durationSec), 0).toLocaleString() : "—"}</dd></div>
                      </dl>
                      <dl className="sidebar-info-grid" aria-label="Display and file access">
                        <div className="info-wide"><dt>Montage</dt><dd title={montage === "referential" ? "Recorded reference" : montage === "average" ? "Average reference" : bipolarMontageLabel(meta.channelLabels)}>{montage === "referential" ? "Recorded reference" : montage === "average" ? "Average reference" : bipolarMontageLabel(meta.channelLabels)}</dd></div>
                        <div className="info-wide"><dt>Filters</dt><dd title={filters.enabled ? `${filters.highPassHz}–${filters.lowPassHz} Hz · ${filters.notchHz || "No"} notch` : "MATLAB display processing"}>{filters.enabled ? `${filters.highPassHz}–${filters.lowPassHz} Hz · ${filters.notchHz || "No"} notch` : "MATLAB display processing"}</dd></div>
                        <div className="info-wide"><dt>Access</dt><dd title={sourceReadProfile(meta.format, hasRecording).access}>{sourceReadProfile(meta.format, hasRecording).access}</dd></div>
                      </dl>
                      <UploadedFilesPanel bundle={companionBundle} compact />
                    </div>
                  </section>
                </div>}
                {infoTab === "window" && <div className="sidebar-pane-stack compact-info-stack" data-pane-layout="window-performance" data-tutorial="window-info">
                  <section className="sidebar-pane" aria-label="Window info">
                    <header className="sidebar-pane-heading"><h2>Window info</h2></header>
                    <div className="sidebar-pane-content">
                      <dl className="sidebar-info-grid">
                        <div><dt>Start</dt><dd>{formatClock(viewStart, true)}</dd></div>
                        <div><dt>End</dt><dd>{formatClock(Math.min(meta.durationSec, viewStart + timebase), true)}</dd></div>
                        <div><dt>Duration</dt><dd>{timebase.toLocaleString()} s</dd></div>
                        <div><dt>Curr. RAM Usage</dt><dd>{formatByteCount(activeDisplayVisibleBytes)}</dd></div>
                        <div className="info-wide"><dt>Signal status</dt><dd>{verifyingSource ? "Opening recording" : loadingSignal || display.processingThroughSec !== undefined ? "Loading…" : display.unreadAfterSec !== undefined && display.unreadAfterSec < viewStart + timebase ? "Partially loaded" : display.data.length ? "Loaded" : "No data loaded"}</dd></div>
                      </dl>
                      <GeneralInfoPanel
                        meta={meta}
                        display={display}
                        annotations={displayAnnotations}
                        focusedChannel={focusedChannel}
                        cursorTime={cursorTime}
                        cursorReadout={cursorReadout}
                        inspectionRange={inspectionRange}
                        selection={selection}
                        channelSelectionActive={channelSelectionActive}
                        timebase={timebase}
                        hasRecording={hasRecording}
                      />
                    </div>
                  </section>
                  <section className="sidebar-pane pane-performance" aria-label="Performance and loading info">
                    <header className="sidebar-pane-heading"><h2>Performance &amp; loading info</h2></header>
                    <div className="sidebar-pane-content">
                      <ResourceUsagePanel
                        meta={meta}
                        hasRecording={hasRecording}
                        verifyingSource={verifyingSource}
                        loadingSignal={loadingSignal}

                        recoveryStatus={recoveryStatus}

                        activeDisplayBytes={activeDisplayBytes}
                        activeDisplayVisibleBytes={activeDisplayVisibleBytes}
                        readCacheUsage={readResourceCacheUsage}
                        performanceDiagnostics={performanceDiagnostics}
                        cacheBudgetBytes={TOTAL_SIGNAL_CACHE_BUDGET_BYTES}
                      />
                    </div>
                  </section>
                </div>}
              </div>
            </div>}
            {sidebarTab === "view" && <div className="sidebar-pane-stack view-pane-stack" data-pane-layout="view-tools">
              <section className="sidebar-pane" aria-label="All viewing tools" data-tutorial="view-tools">
                <header className="sidebar-pane-heading"><h2>All viewing tools</h2></header>
                <div className="sidebar-pane-content view-settings">
                  {VIEW_TOOL_SECTIONS.map(section => (
                    <section className="view-tool-section" data-view-tools={section.id} aria-label={section.label} key={section.id}>
                      <h3>{section.label}</h3>
                      <div className="view-tool-rows">
                        {WORKSPACE_TOOLS.filter(tool => tool.section === section.id).map(tool => {
                          const pinned = toolbarTools.includes(tool.id);
                          return <div className="view-tool-row" data-view-tool={tool.id} key={tool.id}>
                            {viewTools[tool.id]}
                            <button className="tool-pin" aria-label={`${pinned ? "Remove" : "Add"} ${tool.label} ${pinned ? "from" : "to"} toolbar`}
                              aria-pressed={pinned} title={pinned ? "Remove from toolbar" : "Add to toolbar"}
                              onClick={() => setToolbarTools(current => current.includes(tool.id) ? current.filter(id => id !== tool.id) : [...current, tool.id])}>{pinned ? "−" : "+"}</button>
                          </div>;
                        })}
                      </div>
                      {section.id === "waveform" && hasRecording && showFilters && <div className="filter-drawer">
                        <div><strong>Display processing</strong><span>Default: MATLAB FIR + automatic 1×/2× sampling. Custom mode uses a separate, non-MATLAB processing pipeline. Source samples remain unchanged.</span></div>
                        <label>High-pass <input type="number" min="0" step="0.1" value={filters.highPassHz} onChange={(event) => setFilters((current) => ({ ...current, highPassHz: Number(event.target.value) }))} /> Hz</label>
                        <label>Low-pass <input type="number" min="1" step="1" value={filters.lowPassHz} onChange={(event) => setFilters((current) => ({ ...current, lowPassHz: Number(event.target.value) }))} /> Hz</label>
                        <label>Notch <select value={filters.notchHz} onChange={(event) => setFilters((current) => ({ ...current, notchHz: Number(event.target.value) as 0 | 50 | 60 }))}><option value="0">Off</option><option value="50">50 Hz</option><option value="60">60 Hz</option></select></label>
                        <label className="switch-label"><input type="checkbox" checked={filters.enabled} onChange={(event) => setFilters((current) => ({ ...current, enabled: event.target.checked }))} /><span /> Custom mode</label>
                        <button onClick={() => setFilters({ ...DEFAULT_FILTERS, enabled: false })}>Reset to MATLAB</button>
                      </div>}
                      {section.id === "analysis" && <div ref={setSpectrogramToolsHost} />}
                    </section>
                  ))}
                </div>
              </section>
            </div>}
            {sidebarTab === "labels" && <div className="labels-workspace">
              <WorkspaceTabs label="Label sections" id="labels" numbered tabs={LABEL_TABS} value={labelsTab} onChange={setLabelsTab} />
              <div className={`labels-tab-body labels-${labelsTab}`} role="tabpanel" id={`labels-panel-${labelsTab}`} aria-labelledby={`labels-tab-${labelsTab}`}>
                {labelsTab === "session" && <>
                  <button className="session-map-row" disabled={!hasRecording} onClick={() => setShowSessionMap(true)}><span>Session Map</span><b aria-hidden="true">↗</b></button>

                  <section className="session-labels-section" data-tutorial="session-labels">
                    <div className="sidebar-centered-heading">
                      <strong>Session Labels</strong>
                      <span>{sessionContextAnnotations.length}</span>
                      <div className="session-context-menu-wrap">
                        <button className="sidebar-add-button" disabled={!reviewReady} aria-label="Add session label" title={verifyingSource ? "Opening recording" : "Add entire-session context"} onClick={() => setShowSessionContextPicker((value) => !value)}>＋</button>
                        {showSessionContextPicker && <div className="session-context-picker" role="menu" aria-label="Entire-session context labels">
                          <strong>Add entire-session context</strong>
                          {entireSessionContexts.map((label) => <button key={label.id} role="menuitem" onClick={() => {
                            placePaletteLabel(label);
                            setShowSessionContextPicker(false);
                          }} style={{ "--label-color": label.color } as React.CSSProperties}><i />{label.name}</button>)}
                        </div>}
                      </div>
                    </div>
                    <div className="session-label-list">
                      {!labelsVisible ? <div className="empty-session-labels"><strong>Labels hidden</strong><span>Show labels from the Instance Queue to restore them.</span></div> : sessionContextAnnotations.length ? sessionContextAnnotations.map((item) => {
                        const label = annotationLabel(item, labelLibrary);
                        return <button key={item.id} className={selectedAnnotationId === item.id ? "active" : ""} onClick={() => {
                          setSelectedAnnotationId(item.id);
                          setSelectedAnnotationIds(new Set([item.id]));
                        }} style={{ "--label-color": label?.color } as React.CSSProperties}>
                          <i /><span><strong>{label?.name ?? item.labelId}</strong><small>{item.notes || "Entire recording"}</small></span>
                        </button>;
                      }) : <div className="empty-session-labels"><strong>No session labels</strong><span>Use + above to add one.</span></div>}
                    </div>
                  </section>

                </>}
                {labelsTab === "events" && <>
                  <section className="queue-section">
                    <div className="queue-heading">
                      <button disabled={activeFilteredQueueIndex <= 0} aria-label="Previous event or instance" title="Previous matching event or instance" onClick={() => selectInstanceQueueEntry(filteredQueueEntries[activeFilteredQueueIndex - 1].index)}>‹</button>
                      <div><strong>Instance Queue</strong><span>{activeFilteredQueueIndex + 1}/{filteredQueueEntries.length}</span></div>
                      <button disabled={importBusy || directoryEventProgress !== null || (!queueAcrossSessions && (!filteredQueueEntries.length || activeFilteredQueueIndex >= filteredQueueEntries.length - 1))}
                        aria-label="Next event or instance" title={queueAcrossSessions ? "Next matching event, including later sessions" : "Next matching event in this session"}
                        onClick={() => {
                          const next = filteredQueueEntries[activeFilteredQueueIndex + 1];
                          if (next) selectInstanceQueueEntry(next.index);
                          else if (queueAcrossSessions) void navigateDirectoryEvent();
                        }}>›</button>
                    </div>
                    <div className="queue-search-tools">
                      <label className="queue-search"><span>Find labels / events</span><input type="search" value={queueSearch}
                        placeholder="seizure, spike…" onChange={(event) => changeLabelKeywords(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key !== "Enter") return;
                          event.preventDefault();
                          const next = filteredQueueEntries[activeFilteredQueueIndex + 1];
                          if (next) selectInstanceQueueEntry(next.index);
                          else if (queueAcrossSessions) void navigateDirectoryEvent();
                        }} /></label>
                      <button type="button" className="queue-mini-button" aria-label="Continue events across sessions"
                        data-tutorial="directory-next-event" aria-pressed={queueAcrossSessions}
                        disabled={!sessionTabs.find((tab) => tab.id === activeSessionId)?.directoryId}
                        title="Toggle next-event navigation across sessions" onClick={() => setQueueAcrossSessions((current) => !current)}>⇥</button>
                      <button type="button" className="queue-mini-button" data-tutorial="label-visibility"
                        aria-label={labelsVisible ? "Hide all labels" : "Show all labels"} aria-pressed={!labelsVisible}
                        title={labelsVisible ? "Hide labels" : "Show labels"}
                        onClick={() => { setLabelsVisible((visible) => !visible); clearLabelFilterSelection(); }}>◉</button>
                      <QueueLabelDictionary options={labelTypeOptions} hiddenTypes={hiddenLabelTypes} keywords={queueSearch}
                        open={showLabelVisibilityFilter} onOpenChange={setShowLabelVisibilityFilter}
                        onKeywordsChange={changeLabelKeywords} onChange={changeHiddenLabelTypes} />
                    </div>
                    {directoryEventProgress && <div className="queue-search-progress" role="status">{directoryEventProgress}
                      <button type="button" aria-label="Cancel event search" onClick={cancelDirectoryEventSearch}>×</button>
                    </div>}
                    <div className="queue-result-count">{filteredQueueEntries.length} match{filteredQueueEntries.length === 1 ? "" : "es"} · {annotations.filter((item) => item.recordingLabel).length} imported recording labels{hiddenLabelTypeCount > 0 ? ` · ${hiddenLabelTypeCount} types hidden` : ""}</div>
                    <div className="queue-list">
                      {filteredQueueEntries.length ? filteredQueueEntries.slice(0, queueLimit).map(({ entry, index }) => <div key={`${entry.kind}-${entry.id}`} className={`queue-item ${index === activeQueueIndex ? "active" : ""}`}>
                        <button className="queue-jump" onClick={() => selectInstanceQueueEntry(index)} aria-label={`Jump to ${entry.label}`} title={entry.label}>
                          <span className={`queue-status ${entry.status}`} />
                          <span className="queue-copy"><strong>{entry.label}</strong><small>{formatClock(entry.time, true)} · {entry.detail}</small></span>
                        </button>
                        <label className="queue-confidence" title={entry.locked ? "Reopen the source-event decision before editing confidence" : "Editable confidence percentage"}>
                          <input type="number" min="0" max="100" step="1" disabled={entry.locked} value={entry.confidence} aria-label={`Confidence for ${entry.label}`} onChange={(event) => updateQueueConfidence(entry.kind, entry.id, Number(event.target.value))} />
                          <span>%</span>
                        </label>
                        <button className="queue-arrow" aria-label={`Open details for ${entry.label}`} title={`Open ${entry.label} details`} onClick={() => setQueueDetailTarget({ kind: entry.kind, id: entry.id })}>›</button>
                      </div>) : <div className="empty-queue"><strong>{queueSearch || hiddenLabelTypeCount || keywordFilterActive ? "No matching labels" : "No events or instance labels"}</strong><p>{queueSearch || hiddenLabelTypeCount || keywordFilterActive ? "Try another keyword or change the label dictionary." : hasRecording ? "File events, instance labels, and timed context appear here." : "Load a recording to begin."}</p></div>}
                      {filteredQueueEntries.length > queueLimit && <button className="queue-load-more" onClick={() => setQueueLimit((limit) => limit + 100)}>Show next {Math.min(100, filteredQueueEntries.length - queueLimit)} labels</button>}
                    </div>
                  </section>
                </>}
                {labelsTab === "create" && <div className="sidebar-scroll" data-tutorial="label-panel">
                  <div className="ontology-search-row">
                    <input className="palette-search" aria-label="Search label ontology" placeholder="Search ontology…" value={paletteSearch} onChange={(event) => setPaletteSearch(event.target.value)} />
                    <button type="button" className="button secondary" data-tutorial="label-library"
                      title="Edit label aliases and descriptions or create dictionary labels"
                      onClick={() => setShowLabelLibrary(true)}>Edit label library</button>
                  </div>
                  <section className="compact-context-palette" data-tutorial="context-palette">
                    <h2>Context Labels</h2>
                    <p className="palette-kind">Context palette · click = instance · selected span = window</p>
                    <div className="compact-context-only">
                      {rightContextLabels.map((label) => <div className="palette-label-and-pin" key={label.id}><button className="compact-palette-button context" disabled={!reviewReady} draggable={reviewReady} onDragStart={(event) => {
                          event.dataTransfer.setData("application/x-neurotrace-label", label.id);
                          event.dataTransfer.effectAllowed = "copy";
                          setDragGhost({ labelId: label.id, time: cursorTime });
                        }} onDragEnd={() => setDragGhost(null)} onClick={() => placePaletteLabel(label)} style={{ "--label-color": label.color } as React.CSSProperties} title={`${label.name} · ${label.geometry === "session" ? "entire recording" : label.geometry === "point" ? "single clinical moment" : "timed context"}`}>
                          <i />{label.name}
                        </button>{labelPin(label)}</div>)}
                    </div>
                  </section>
                  {labelLibrary.labels.length > 0 && <section className="compact-context-palette">
                    <h2>Dictionary labels</h2>
                    <div className="compact-context-only">{dictionaryPaletteLabels.filter((label) =>
                      `${label.name} ${label.dictionaryLabel.name} ${label.short}`.toLowerCase().includes(paletteSearch.toLowerCase())).map((label) =>
                      <div className="palette-label-and-pin" key={label.dictionaryLabel.id}>
                        <button type="button" className="compact-palette-button context" disabled={!reviewReady}
                          style={{ "--label-color": label.color } as React.CSSProperties} title={label.description}
                          onClick={() => placePaletteLabel(label)}><i />{label.name}</button>{labelPin(label)}
                      </div>)}</div>
                  </section>}
                  <section className="compact-ephys-palette" data-tutorial="ephys-palette">
                    <div className="ephys-palette-heading">
                      <h2>ePhys Labels</h2>
                      <div className="ephys-label-menu">
                        <button
                          type="button"
                          className="ephys-label-menu-toggle"
                          aria-label="Choose visible ePhys label types"
                          data-tutorial="label-picker"
                          aria-haspopup="dialog"
                          aria-expanded={showEphysLabelPicker}
                          aria-controls="ephys-label-picker"
                          title="Choose visible ePhys label types"
                          onClick={() => setShowEphysLabelPicker((value) => !value)}
                        >…</button>
                      </div>
                    </div>
                    <p><span className="palette-kind">Label palette</span> · click = instance · selected span = window</p>
                    {rightEphysLabelGroups.length ? <div className="ontology-groups">
                      {rightEphysLabelGroups.map(({ label: groupLabel, labels }) => <div className="ontology-group" data-category={groupLabel} key={groupLabel}><span>{groupLabel}:</span><div>{labels.map((label) => <div className="palette-label-and-pin" key={label.id}><button className="compact-palette-button" disabled={!reviewReady} draggable={reviewReady} onDragStart={(event) => {
                          event.dataTransfer.setData("application/x-neurotrace-label", label.id);
                          event.dataTransfer.effectAllowed = "copy";
                          setDragGhost({ labelId: label.id, time: cursorTime });
                        }} onDragEnd={() => setDragGhost(null)} onClick={() => placePaletteLabel(label)} style={{ "--label-color": label.color } as React.CSSProperties} title={`${label.name}${`label:${label.id}` in controlBindings ? ` · ${shortcutHint(controlBindings, `label:${label.id}` as ShortcutAction)}` : ""}`}>
                          <i />{PALETTE_BUTTON_NAMES[label.id] ?? label.short}
                        </button>{labelPin(label)}</div>)}</div></div>)}
                    </div> : <div className="empty-ephys-palette">{enabledEphysLabelIds.size ? "No enabled labels match the search." : "No ePhys label types enabled."}</div>}
                  </section>
                </div>}
              </div>
            </div>}
          </div>
        </aside>

        <section className="review-surface" id="active-session-workspace" role="tabpanel">
          {activeSessionContentView === "structure" && hasRecording ? <FileStructurePanel
            meta={meta}
            companionBundle={companionBundle}
            selectedChannels={selectedChannels}
            recordingType={recordingType}
            verifyingSource={verifyingSource}
            sourceHash={sourceHash}
          /> : <>
          <div className="viewer-toolbar" data-tutorial="signal-tools">
            <div className="panel-toggle-pair" role="group" aria-label="Pane visibility">
              <button className={`panel-icon-button ${leftPanelOpen ? "active" : ""}`} aria-label={`${leftPanelOpen ? "Hide" : "Show"} left panel`} aria-pressed={leftPanelOpen} title="Toggle workspace sidebar" onClick={() => setLeftPanelOpen(value => !value)}><span className="panel-glyph left" aria-hidden="true"><i /><i /><i /></span></button>
              <button className={`panel-bottom-button ${bottomTracksOpen ? "active" : ""}`} aria-label={`${bottomTracksOpen ? "Hide" : "Show"} bottom label tracks`}
                aria-pressed={bottomTracksOpen} aria-controls="bottom-label-pane" title="Show or hide the lower label pane"
                onClick={() => setBottomTracksOpen(value => !value)}><span className="bottom-panel-glyph" aria-hidden="true"><i /><i /><i /></span></button>
            </div>
            <div className="transport-group" data-tutorial="transport">
              <button disabled={!hasRecording} aria-label="Previous page" onClick={() => { setViewStartSafe((value) => value - timebase); notifyTutorialAction("transport-used"); }}>‹</button>
              <button disabled={!hasRecording} className={`play-button ${playing ? "playing" : ""}`} aria-label={playing ? "Pause" : "Play"} onClick={() => { setPlaying((value) => !value); notifyTutorialAction("transport-used"); }}>{playing ? "Ⅱ" : "▶"}</button>
              <button disabled={!hasRecording} aria-label="Next page" onClick={() => { setViewStartSafe((value) => value + timebase); notifyTutorialAction("transport-used"); }}>›</button>
            </div>
            <form
              key={`${activeSessionId}:${sessionKey}`}
              className="timestamp-jump"
              data-tutorial="timestamp-jump"
              aria-label="Jump to timestamp"
              onSubmit={(event) => {
                event.preventDefault();
                if (!hasRecording) return;
                const input = event.currentTarget.elements.namedItem("timestamp") as HTMLInputElement;
                const time = parseRecordingTimestamp(input.value);
                if (time === null || time > meta.durationSec) {
                  input.setCustomValidity(time === null
                    ? "Enter seconds, mm:ss, or hh:mm:ss, such as 90.5 or 00:01:30.5."
                    : `Enter a time between 0 and ${formatClock(meta.durationSec, true)} from the recording start.`);
                  input.reportValidity();
                  return;
                }
                setPlaying(false);
                jumpTo(time);
                setCursorLocked(true);
                setToast(`Jumped to ${formatClock(time, true)} from recording start`);
                notifyTutorialAction("timestamp-jumped");
                notifyTutorialAction("transport-used");
              }}
            >
              <input
                name="timestamp"
                type="text"
                aria-label="Jump timestamp"
                placeholder="Jump to hh:mm:ss"
                title="Time from recording start: hh:mm:ss, mm:ss, or seconds. Press Enter to jump."
                disabled={!hasRecording}
                required
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => event.currentTarget.setCustomValidity("")}
              />
            </form>
            <div className={`time-window-control ${windowDraftValue !== null ? "pending" : ""}`} data-tutorial="window" role="group" aria-label="Window">
              <label className="window-amount-field"><span className="window-control-label">Window:</span><input
                ref={windowAmountInputRef}
                disabled={!hasRecording}
                aria-label={`Window amount in ${WINDOW_UNIT_LABELS[windowDisplayUnit]}`}
                title="Enter up to 999.9. Press Enter or leave the field to apply."
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={windowDraftDisplayValue}
                onFocus={event => event.currentTarget.select()}
                onChange={event => {
                  const value = editWindowAmount(event.target.value);
                  if (value !== null) {
                    setWindowDraftUnit(windowDisplayUnit);
                    setWindowDraftValue(value);
                  }
                }}
                onBlur={() => {
                  if (windowDraftValue !== null) syncWindowDraft();
                }}
                onKeyDown={(event) => {
                  if (matchesShortcut(event, controlBindings, "windowApply")) {
                    event.preventDefault();
                    if (windowDraftValue !== null) syncWindowDraft();
                  }
                }}
              /></label>
              <button className="window-unit-button" disabled={!hasRecording} aria-label="Cycle window time unit" title="Convert to the next unit without changing the duration"
                onPointerDown={event => {
                  // Keep focus so a pending edit is applied once, before conversion.
                  if (event.button === 0 && document.activeElement === windowAmountInputRef.current) event.preventDefault();
                }} onClick={cycleWindowDraftUnit}>{WINDOW_UNIT_LABELS[windowDisplayUnit]}</button>
            </div>
            <button
              className={`tool-button box-zoom-button ${boxZoomActive ? "active" : ""}`}
              data-tutorial="waveform-zoom"
              disabled={!hasRecording}
              aria-label="Box zoom"
              aria-pressed={boxZoomActive}
              title={boxZoomActive ? "Turn off box zoom" : "Drag a waveform box to zoom its time and channel area"}
              onClick={() => {
                const nextActive = !boxZoomActive;
                setBoxZoomActive(nextActive);
                setInspectionDragging(false);
                if (nextActive) {
                  setMarkOnset(null);
                  setActiveTool("cursor");
                }
                setToast(nextActive ? "Box zoom active — drag a rectangle on the waveform" : "Box zoom off — waveform drag creates labeling windows");
              }}
            ><span aria-hidden="true">⌗</span></button>
            {toolbarTools.map(id => {
              if (!isLabelToolbarTool(id)) return <div className="pinned-toolbar-tool" key={id}>{viewTools[id]}</div>;
              const label = pinnedLabelTools.find(tool => tool.id === id)?.definition;
              if (!label) return null;
              const name = PALETTE_BUTTON_NAMES[label.id] ?? label.name;
              return <div className="pinned-toolbar-tool" key={id}>
                <button type="button" className="compact-palette-button pinned-label-button" disabled={!reviewReady}
                  aria-label={`Place ${name} label`} title={label.name}
                  style={{ "--label-color": label.color } as React.CSSProperties}
                  onClick={() => placePaletteLabel(label)}><i />{name}</button>
              </div>;
            })}
            <ToolbarCustomizer selected={toolbarTools} pinnedLabels={pinnedLabelTools} onChange={setToolbarTools} />
          </div>


          {hasRecording && activeCandidateItem && activeCandidateVisible && <section className="candidate-review-bar" data-tutorial="source-review" aria-label="Source event review" data-review-status={activeCandidateItem.status}>
            <div className="candidate-review-identity">
              <span>Source event {activeCandidate + 1}/{candidates.length}</span>
              <strong title={activeCandidateItem.label}>{activeCandidateItem.label}</strong>
              <small>{formatClock(activeCandidateItem.time, true)} absolute · {activeCandidateItem.status}</small>
            </div>
            <div className="candidate-relative-times" aria-label="Event-relative seizure marks">
              <span>ONSET <b>{activeCandidateOnset === null ? "—" : formatRelativeTime(activeCandidateOnset - activeCandidateItem.time)}</b></span>
              <i />
              <span>OFFSET <b>{activeCandidateOffset === null ? "—" : formatRelativeTime(activeCandidateOffset - activeCandidateItem.time)}</b></span>
            </div>
            <label className="candidate-review-field reviewer-field" data-tutorial="source-review-fields"><span>Reviewer</span><input value={reviewer} disabled={Boolean(activeReviewIdentity)} maxLength={12} placeholder="Initials" onChange={(event) => setReviewer(event.target.value.toUpperCase())} /></label>
            <label className="candidate-review-field confidence-score"><span>Confidence</span><select disabled={candidateDecisionLocked} value={activeCandidateItem.legacyConfidence ?? ""} onChange={(event) => {
              const value = event.target.value as Candidate["legacyConfidence"];
              updateActiveCandidateReview({ legacyConfidence: value, confidence: value ? Number(value) * 33 + (value === "3" ? 1 : 0) : 0 });
            }}><option value="">NA · Not rated</option><option value="1">1 · Low</option><option value="2">2 · Medium</option><option value="3">3 · High</option></select></label>
            <label className="candidate-review-field ictal-channel-field"><span>Ictal channels (optional)</span><input disabled={candidateDecisionLocked} value={activeCandidateItem.ictalChannels ?? ""} placeholder="e.g. LA1-LA4" onChange={(event) => updateActiveCandidateReview({ ictalChannels: event.target.value })} /></label>
            <label className="candidate-review-field ictal-channel-field"><span>Bad channels (optional)</span><input disabled={candidateDecisionLocked} value={activeCandidateItem.badChannels ?? ""} placeholder="e.g. LA5, LB2" onChange={(event) => updateActiveCandidateReview({ badChannels: event.target.value })} /></label>
            <div className="candidate-review-actions">
              <button className={`button secondary ${activeTool === "seizure" ? "active" : ""}`} data-tutorial="source-review-mark" onClick={beginActiveCandidateMarking}>{activeTool === "seizure" ? markOnset === null ? "Click onset" : "Click offset" : activeCandidateAnnotation?.status === "committed" ? "Revise marks" : activeCandidateAnnotation ? "Redo marks" : "Mark onset / offset"}</button>
              <button className="button primary" disabled={!activeCandidateAnnotation || activeCandidateItem.status === "skipped" || activeCandidateItem.status === "conflict"} data-tutorial="source-review-accept" onClick={acceptActiveCandidate}>Accept &amp; next</button>
              <button className="button quiet" disabled={candidateDecisionLocked} onClick={skipActiveCandidate}>Skip</button>
            </div>
          </section>}

          {hasRecording ? <>
          <div className="overview-block" data-tutorial="overview">
            <div className="overview-label"><span>FULL SESSION{sessionOverview.channelLabel ? ` · ${formatDisplayChannelLabel(sessionOverview.channelLabel)} · RAW RANGE` : ""}</span><strong>{formatClock(viewStart)} — {formatClock(viewStart + timebase)}</strong></div>
            <div className="overview-track" ref={overviewRef} title={sessionOverview.description} aria-label={sessionOverview.description} onPointerDown={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              jumpTo(((event.clientX - rect.left) / rect.width) * meta.durationSec);
              notifyTutorialAction("overview-jumped");
            }}>
              <div className="overview-wave" aria-hidden="true">{sessionOverview.bars.map((bar, index) => <i key={index} className={`overview-bin ${bar.state}`} style={{ left: `${100 * bar.startSec / meta.durationSec}%`, width: `${100 * (bar.endSec - bar.startSec) / meta.durationSec}%`, height: bar.heightFraction === null ? "100%" : `${bar.heightFraction * 100}%` }} />)}</div>
              {sessionOverview.status !== "ready" && <span className="overview-status">{sessionOverview.status === "partial" ? sessionOverview.complete ? "Gaps in overview shaded" : `Overview coverage · ${Math.floor(sessionOverview.coverageFraction * 100)}%` : sessionOverview.status === "loading" ? "Building overview…" : "Recording overview unavailable"}</span>}
              {labelsVisible && displayAnnotations.filter((item) => item.labelId === "ictal").map((item) => <span key={item.id} className="overview-event" style={{ left: `${(item.start / meta.durationSec) * 100}%`, width: `${Math.max(0.2, ((item.end - item.start) / meta.durationSec) * 100)}%` }} />)}
              <div className="overview-viewport" style={{ left: `${overviewLeft}%`, width: `${Math.max(overviewWidth, 0.55)}%` }}><i /><i /></div>
            </div>
            <div className="overview-time"><span>00:00</span><span>{formatClock(meta.durationSec / 2)}</span><span>{formatClock(meta.durationSec)}</span></div>
          </div>

          {display.data.length > 0 && display.warnings.length > 0 && <details className="display-warnings">
            <summary title={display.warnings[0]}>
              <span className="display-warning-status" role="status" aria-live="polite" aria-atomic="true">
                <strong>{display.warnings.length} display {display.warnings.length === 1 ? "warning" : "warnings"}</strong>
                <span className="display-warning-preview">{display.warnings[0]}</span>
              </span>
              <span className="display-warning-details-hint">Details</span>
            </summary>
            <ul aria-label="Display warning details">{display.warnings.map((warning, index) => <li key={`${index}:${warning}`}>{warning}</li>)}</ul>
          </details>}

          <div ref={viewerRef} className={`signal-and-tracks ${spectrogramOpen ? "with-spectrogram" : ""}`}>
            <div
              ref={waveformScrollRef}
              className={`waveform-wrap ${expandedChannels ? "channel-scroll-mode" : ""}`}
              style={{ "--channel-rail-header-height": `${CHANNEL_RAIL_HEADER_HEIGHT}px`, "--channel-content-height": `${channelRowLayout.groups.length ? channelGeometry.contentHeight + CHANNEL_RAIL_HEADER_HEIGHT : Math.max(245, channelRowLayout.totalUnits * 60 + CHANNEL_RAIL_HEADER_HEIGHT)}px` } as React.CSSProperties}
              onScroll={updateExpandedChannelViewport}
            >
              <div className="channel-rail-header">
                <button className="channel-fit-button" data-tutorial="channel-fit" aria-label="Fit all enabled channels"
                  aria-pressed={channelFitRestore !== null}
                  title={channelFitRestore ? "Restore previous channel spacing and scroll position" : "Fit all enabled channels with tighter spacing"}
                  onClick={toggleFitChannels}>≡</button>
              </div>
              <div className={`channel-rail ${channelRowLayout.groups.length ? "anatomical-groups" : ""} ${waveformVerticalViewport ? "viewport-zoomed" : ""}`} data-tutorial="channel-rail" style={{ gridTemplateRows: channelRowLayout.gridTemplateRows }}>
                {display.labels.length > 0 && <span className="channel-rail-end" aria-hidden="true" style={{
                  top: CHANNEL_RAIL_HEADER_HEIGHT + channelGeometry.yForUnit(channelRowLayout.rowStartUnits[display.labels.length - 1]) + channelGeometry.rowHeight,
                }} />}
                <button className="channel-visibility-bar" data-tutorial="channel-visibility" aria-label="Show or hide channels"
                  aria-haspopup="dialog" aria-expanded={showChannels} aria-controls="channel-controls-dialog"
                  title="Show or hide individual channels and groups" onClick={() => setShowChannels(true)}><span aria-hidden="true">Channels</span></button>
                {display.labels.map((label, index) => {
                  const rowStyle = channelRailRowStyle(index);
                  if (!rowStyle) return null;
                  const sourceIndex = display.primarySourceIndices[index];
                  const combined = spectrogramChannels.includes(sourceIndex);
                  const focused = combined || (spectrogramChannels.length === 0 && channelSelectionActive
                    && !inspectionDragging
                    && !inspectionRange?.dragged
                    && focusedChannel === index);
                  const rowReadout = readCursorReadout(display, index, cursorTime);
                  return <button
                    key={`${label}-${index}`}
                    className={combined ? "focused spectrogram-selected" : focused ? "focused" : ""}
                    style={rowStyle}
                    aria-pressed={focused}
                    aria-label={anatomicalGroups ? label : undefined}
                    title={`${anatomicalGroups ? `${label} · ` : ""}${!displayReadoutReady ? "Signal readout unavailable" : formatCursorAmplitude(rowReadout)}`}
                    onClick={(event) => {
                      if (event.shiftKey && sourceIndex >= 0) {
                        const previous = channelSelectionActive ? display.primarySourceIndices[focusedChannel] : undefined;
                        const current = spectrogramChannels.length ? spectrogramChannels
                          : previous !== undefined && previous >= 0 ? [previous] : [];
                        const next = current.includes(sourceIndex) ? current.filter((id) => id !== sourceIndex) : [...current, sourceIndex];
                        setSpectrogramChannels(next);
                        setChannelSelectionActive(next.length > 0);
                      } else {
                        setSpectrogramChannels([]);
                        setChannelSelectionActive(true);
                      }
                      setFocusedChannel(index);
                      notifyTutorialAction("channel-focused");
                    }}
                  ><strong>{anatomicalGroups ? channelRowLayout.contactLabels[index] : formatDisplayChannelLabel(label)}</strong>{!anatomicalGroups && <span>{!displayReadoutReady ? "—" : rowReadout.kind === "range" ? "Overview range" : formatCursorAmplitude(rowReadout)}</span>}</button>;
                })}
                {channelRowLayout.groups.slice(1).map(({ name, startRow }) => {
                  const top = channelGeometry.yForUnit(channelRowLayout.rowStartUnits[startRow]);
                  const previous = channelGeometry.yForUnit(channelRowLayout.rowStartUnits[startRow - 1]) + channelGeometry.rowHeight;
                  const gap = top - previous;
                  const visibleTop = expandedChannels ? previous : Math.max(0, previous);
                  const visibleBottom = expandedChannels ? top : Math.min(Math.max(1, channelViewportHeight - CHANNEL_RAIL_HEADER_HEIGHT), top);
                  if (visibleBottom <= visibleTop) return null;
                  return <button key={`gap-${name}-${startRow}`} className="channel-gap-handle" role="separator" aria-orientation="horizontal"
                    aria-label={`Adjust spacing before ${name} group`} title="Drag to change spacing uniformly between channel groups" tabIndex={0}
                    style={{ top: CHANNEL_RAIL_HEADER_HEIGHT + visibleTop, height: visibleBottom - visibleTop }}
                    onPointerDown={event => {
                      if (event.button !== 0) return;
                      event.preventDefault();
                      channelGapResizeRef.current = { startY: event.clientY, startGap: gap };
                      changeZoomView({ expandedChannels: true, verticalViewport: null, channelGroupGap: normalizeChannelGroupGap(gap) });
                    }} onKeyDown={event => {
                      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                      event.preventDefault();
                      const delta = event.key === "ArrowDown" ? 4 : -4;
                      changeZoomView({ expandedChannels: true, verticalViewport: null, channelGroupGap: normalizeChannelGroupGap(gap + delta) });
                    }} />;
                })}
                {channelRowLayout.groups.map(({ name, startRow, endRow }) => {
                  const style = channelGroupLabelStyle(startRow, endRow);
                  const sources = [...new Set((montage === "bipolar" ? display.sourceIndices.slice(startRow, endRow + 1).flat()
                    : display.primarySourceIndices.slice(startRow, endRow + 1)).filter((index) => index >= 0))];
                  const selected = sources.length > 0 && sources.every((index) => spectrogramChannels.includes(index));
                  return style && <button type="button" key={`${name}-${startRow}`} className={`channel-group-label ${selected ? "selected" : ""}`}
                    style={style} aria-label={`Select ${name} channel group`} aria-pressed={selected}
                    title={`Select all ${name} channels for the spectrogram. Shift-click to combine groups.`}
                    onClick={(event) => {
                      const next = event.shiftKey
                        ? selected ? spectrogramChannels.filter((index) => !sources.includes(index)) : [...new Set([...spectrogramChannels, ...sources])]
                        : sources;
                      setSpectrogramChannels(next);
                      setFocusedChannel(startRow);
                      setChannelSelectionActive(next.length > 0);
                      notifyTutorialAction("channel-focused");
                    }}>{name}</button>;
                })}
              </div>
              <div className="canvas-column">
                <div
                  className={`canvas-shell ${inspectionMode ? "inspection-mode" : ""} ${playing ? "playing" : ""}`}
                  style={expandedChannels ? { height: channelViewportHeight } : undefined}
                  onDragOver={onLabelDragOver}
                  onDrop={onLabelDrop}
                  onDragLeave={() => setDragGhost(null)}
                >
                  <canvas ref={canvasRef} data-tutorial="waveform" tabIndex={0} role="img" aria-busy={loadingSignal || display.processingThroughSec !== undefined} aria-label={inspectionMode ? "Interactive EEG waveform. Drag a box anywhere in the recording area to zoom in. Double-click to restore the previous box zoom." : "Interactive EEG waveform. Click anywhere to pin a time or drag to select a labeling window. Double-click to restore the previous box zoom."} onPointerDown={onWavePointerDown} onPointerMove={onWavePointerMove} onPointerUp={onWavePointerUp} onPointerCancel={onWavePointerCancel} onDoubleClick={restorePreviousWaveformZoom} />
                  {!inspectionMode && selection && <div className="wave-selection" style={{
                    left: `${((Math.max(viewStart, selection.start) - viewStart) / timebase) * 100}%`,
                    width: `${Math.max(0, ((Math.min(viewStart + timebase, selection.end) - Math.max(viewStart, selection.start)) / timebase) * 100)}%`,
                  }} />}
                  {inspectionMode && inspectionDragging && inspectionRange && inspectionRange.end > inspectionRange.start && <div className="wave-inspection-range" style={{
                    left: `${((Math.max(viewStart, inspectionRange.start) - viewStart) / timebase) * 100}%`,
                    width: `${Math.max(0, ((Math.min(viewStart + timebase, inspectionRange.end) - Math.max(viewStart, inspectionRange.start)) / timebase) * 100)}%`,
                    top: `${inspectionRange.top * 100}%`,
                    height: `${Math.max(0, inspectionRange.bottom - inspectionRange.top) * 100}%`,
                  }} />}
                  {(playing || cursorLocked) && cursorTime >= viewStart && cursorTime <= viewStart + timebase && <div className="wave-cursor pinned" style={{ left: `${((cursorTime - viewStart) / timebase) * 100}%` }}><span>{formatClock(cursorTime, true)}</span></div>}
                  {signalLoadingVisible && <div className="signal-loading" role="status"><span /> Preparing signal window…</div>}
                  {!loadingSignal && (display.indexedThroughSec !== undefined || display.refiningOverview || display.processingThroughSec !== undefined) && <>
                    {display.unreadAfterSec !== undefined && display.unreadAfterSec < viewStart + timebase && <div
                      className="signal-indexing-pending"
                      style={{ left: `${clamp((display.unreadAfterSec - viewStart) / timebase, 0, 1) * 100}%` }}
                    ><span>{display.processingThroughSec !== undefined ? "Loading signal…" : "Not indexed yet"}</span></div>}
                    <div className="signal-indexing-status" role="status">
                      {display.processingThroughSec !== undefined
                        ? `Loading signal · ${Math.min(100, Math.floor((display.processingThroughSec - viewStart) / timebase * 100))}%`
                        : display.refiningOverview
                        ? "Overview shown · loading finer detail…"
                        : `Building overview · ${Math.min(100, Math.floor((display.indexedThroughSec ?? 0) / meta.durationSec * 100))}%`}
                      {verifyingSource ? " · Opening recording" : ""}
                    </div>
                  </>}
                  {dragGhost && <div className="drop-ghost" style={{ left: `${((dragGhost.time - viewStart) / timebase) * 100}%` }}><span>{formatClock(dragGhost.time, true)}</span></div>}
                  {!display.data.length && !loadingSignal && <div className="no-channels" role="status">
                    <strong>{display.warnings.length ? `${montage === "bipolar" ? "Bipolar" : montage === "average" ? "Average-reference" : "Signal"} view unavailable` : "No visible channels"}</strong>
                    <span>{display.warnings[0] ?? "Use Channels to choose channels."}</span>
                  </div>}
                </div>
              </div>
            </div>

            {spectrogramOpen && <SpectrogramPanel
              toolsHost={spectrogramToolsHost}
              controlBindings={controlBindings}
              waveformCanvasRef={canvasRef}
              spectrum={matchingSpectrogram?.result ?? null}
              progress={matchingSpectrogram?.progress ?? 0}
              sampleRate={spectrogramInputPlan.plan?.sampleRate ?? 0}
              channelCount={spectrogramInputPlan.plan?.sourceIndices.length ?? 0}
              inputError={spectrogramInputPlan.error || matchingSpectrogram?.error || ""}
              viewStart={viewStart}
              viewDuration={timebase}
              sessionDuration={meta.durationSec}
              cursor={cursorTime}
              label={spectrogramLabel}
              onPreviewStart={previewViewStartSafe}
              onCommitStart={(start) => commitViewStart(clamp(start, 0, Math.max(0, meta.durationSec - timebase)))}
              onCenter={jumpTo}
              frequencyRange={spectrogramFrequencyRange}
              onFrequencyRangeChange={(frequencyRange) => changeZoomView({ frequencyRange })}
              onZoom={(range, frequencyRange) => {
                if (range) zoomToTimeRange(range.start, range.end, frequencyRange ? { frequencyRange } : {});
                else if (frequencyRange) changeZoomView({ frequencyRange });
              }}
              onHelp={() => { setHelpTopic("spectrogram"); setShowHelp(true); }}
            />}

            {bottomTracksOpen && <div
              id="bottom-label-pane"
              className={`timeline ${annotationSelectionBox ? "box-selecting" : ""}`}
              data-tutorial="label-tracks"
              ref={timelineRef}
              onPointerDown={onTimelinePointerDown}
              onPointerMove={onTimelinePointerMove}
              onPointerUp={onTimelinePointerUp}
              onPointerCancel={onTimelinePointerUp}
            >
              {tracks.map((track) => <div className={`timeline-row ${track.id === "context" ? "context-row" : ""}`} key={track.id} style={track.id === "context" ? { height: contextTrackHeight } : undefined}>
                <div className="track-label"><span className={`track-icon ${track.id}`} />{track.label}</div>
                <div className="track-lane" data-track-id={track.id}>
                  <div className="window-grid">{Array.from({ length: gridDivisions }, (_, index) => <i key={index} />)}</div>
                  {timelineUsesDensity ? timelineDensityBins
                    .filter((bin) => bin.track === track.id)
                    .map((bin, index) => {
                      const left = ((bin.start - viewStart) / timebase) * 100;
                      const width = Math.max(.18, ((bin.end - bin.start) / timebase) * 100);
                      return <span
                        key={`${track.id}-${index}`}
                        className={`timeline-density-bin ${track.id}`}
                        style={{ left: `${left}%`, width: `${width}%`, opacity: Math.min(.95, .3 + Math.log2(bin.count + 1) * .14) }}
                        title={`${bin.count} annotation${bin.count === 1 ? "" : "s"} in this overview interval — zoom in to edit`}
                      />;
                    }) : bottomAnnotations.filter((item) => item.track === track.id).map((item) => {
                    const label = annotationLabel(item, labelLibrary)!;
                    const geometry = annotationGeometry(item);
                    const point = geometry === "point";
                    const visibleStart = point ? item.start : Math.max(item.start, viewStart);
                    const visibleEnd = point ? item.end : Math.min(item.end, viewStart + timebase);
                    const left = ((visibleStart - viewStart) / timebase) * 100;
                    const width = point ? 0 : Math.max(0.7, ((visibleEnd - visibleStart) / timebase) * 100);
                    const sourceLane = track.id === "context" ? contextLaneLayout.lanes.get(item.id) ?? 0 : 0;
                    const displayLane = Math.min(sourceLane, contextLaneCapacity - 1);
                    const top = track.id === "context" ? 5 + displayLane * contextLaneStep : 5;
                    const sharedStyle = { left: `${left}%`, top, "--label-color": label.color } as React.CSSProperties;
                    return point ? <button key={item.id} data-annotation-id={item.id} className={`event-pin ${track.id === "context" ? "context-pin" : ""} ${selectedAnnotationIds.has(item.id) ? "selected" : ""}`} style={sharedStyle} onPointerDown={(event) => startAnnotationDrag(event, item, "move")} title={`${label.name} · ${formatClock(item.start, true)} · drag to move${track.id === "instance" ? " or move up to convert" : ""}`}><i /><span>{label.short}</span></button> : <div key={item.id} data-annotation-id={item.id} className={`annotation-block ${track.id === "context" ? "context-annotation" : ""} ${geometry === "session" ? "session-label" : ""} ${item.status} ${selectedAnnotationIds.has(item.id) ? "selected" : ""}`} style={{ ...sharedStyle, width: `${width}%` }} onPointerDown={(event) => startAnnotationDrag(event, item, "move")} title={`${label.name} · ${formatClock(item.start, true)}–${formatClock(item.end, true)} · drag to move${track.id === "windowed" ? " or move down to convert" : ""}`}>
                      {geometry === "interval" && <button className="resize-handle start" aria-label="Resize start" onPointerDown={(event) => startAnnotationDrag(event, item, "start")} />}
                      <strong>{label.short}</strong><span>{(item.end - item.start).toFixed(1)}s</span>
                      {geometry === "interval" && <button className="resize-handle end" aria-label="Resize end" onPointerDown={(event) => startAnnotationDrag(event, item, "end")} />}
                    </div>;
                  })}
                </div>
                {track.id === "context" && <button className="context-resize-handle" aria-label="Resize context track" title="Drag up to expand; drag down to shrink the context track" onPointerDown={(event) => {
                  event.preventDefault();
                  contextResizeRef.current = { startY: event.clientY, startHeight: contextTrackHeight };
                }} />}
              </div>)}
              {annotationSelectionBox && <div className="annotation-selection-box" style={annotationSelectionBox} aria-hidden="true" />}
            </div>}
          </div>

          <footer className="command-strip">
            <div className="cursor-readout"><span className="crosshair-mini">⌖</span><strong>{formatClock(cursorTime, true)}</strong><span>{formatDisplayChannelLabel(display.labels[focusedChannel] ?? "—")}</span><span>{formatCursorAmplitude(cursorReadout)}</span><span>{formatCursorSample(cursorReadout)}</span></div>
            <div className="command-status" role="status" aria-live="polite" aria-atomic="true"><span className="status-dot" /><span className="command-status-text">{toast}{reviewAutosaveStatus === "error" ? " · Browser autosave unavailable" : ""}</span>{verifyingSource && <button className="verification-cancel" onClick={cancelSourceVerification}>Cancel load</button>}</div>
            {selectedAnnotationIds.size > 0 && <div className="annotation-command-actions">
              {selectedAnnotationIds.size === 1 && selectedAnnotation
                ? <button onClick={() => setShowAnnotationEditor(true)}>Edit label</button>
                : <span>{selectedAnnotationIds.size} labels selected</span>}
              <button className="trash-button" onClick={deleteSelectedAnnotations} title="Delete selected labels" aria-label="Delete selected labels">🗑</button>
            </div>}
          </footer>
          </> : <div className="recording-empty-state">
            <span className="empty-intro">
              <span className="empty-intro-kicker">NEUROTRACE CLINICAL EEG STUDIO</span>
              <strong className="empty-intro-title">Welcome to NeuroTrace</strong>
              <span className="empty-intro-copy">Review and annotate clinical EEG recordings in one focused, browser-based workspace.</span>
              <span className="empty-intro-support">Your recording stays on this device. Select <b>?</b> in the bottom-right for guidance, or use Settings to tailor the workspace. For help or to report bugs, email <a href="mailto:alex.maynes2001@gmail.com">alex.maynes2001@gmail.com</a>.</span>
            </span>
            <button type="button" className="empty-load-prompt" onClick={() => setShowImport(true)}>
              <span className="empty-load-mark" aria-hidden="true">＋</span>
              <strong>Load a recording to begin</strong>
              <span>Open a single recording or a full directory of EDF / EDF+, MATLAB, or MAT + DAT sessions.</span>
              <small>Drop individual files, including MAT + DAT pairs. Use Folder to choose a directory.</small>
            </button>
          </div>}
          </>}
        </section>
        <div className="top-actions utility-actions">
          <button
            className="utility-button save-project-button"
            data-tutorial="save"
            aria-label="Save review"
            aria-haspopup="dialog"
            aria-expanded={showProjectSave}
            aria-controls="project-save-dialog"
            title="Save review"
            disabled={!hasRecording || verifyingSource || importBusy || projectSaveBusy}
            onClick={() => {
              setProjectSaveError("");
              setShowProjectSave(true);
            }}
          ><span aria-hidden="true">⇩</span></button>
          <button
            className="utility-button upload-recording-button"
            data-tutorial="upload"
            disabled={importBusy}
            aria-label="Upload recording or companion files"
            aria-haspopup="dialog"
            aria-expanded={showImport}
            aria-controls="recording-import-dialog"
            title="Upload a recording, directory, or companion files"
            onClick={() => {
              setUploadError(null);
              setShowImport(true);
            }}
          ><span aria-hidden="true">⇧</span></button>
          <button className="utility-button" data-tutorial="help" aria-label="Open Help" title="Tutorials & walkthroughs" onClick={() => setShowHelp(true)}><span aria-hidden="true">?</span></button>
          <button className="utility-button" data-tutorial="settings" aria-label="Open Settings" title="Settings" onClick={() => setShowSettings(true)}><span className="settings-glyph" aria-hidden="true">⚙</span></button>
        </div>
      </div>

      {pendingLabel && <div className="modal-backdrop" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setPendingLabel(null);
      }}>
        <form className="modal label-confidence-modal" data-tutorial="label-confidence" role="dialog" aria-modal="true" aria-labelledby="label-confidence-title" tabIndex={-1}
          onSubmit={(event) => {
            event.preventDefault();
            const value = String(new FormData(event.currentTarget).get("confidence") ?? "").trim();
            const confidence = Number(value);
            if (!value || !Number.isInteger(confidence) || confidence < 0 || confidence > 100) return;
            pendingLabel.add(confidence);
            setPendingLabel(null);
          }}>
          <h2 id="label-confidence-title">Confidence for {pendingLabel.name}</h2>
          <label className="form-field"><span>Confidence (%)</span>
            <input name="confidence" type="number" min="0" max="100" step="1" placeholder="0–100" required />
          </label>
          <div className="inspector-actions">
            <button type="button" className="button secondary" onClick={() => setPendingLabel(null)}>Cancel</button>
            <button type="submit" className="button primary">Add label</button>
          </div>
        </form>
      </div>}

      {showEphysLabelPicker && <div className="modal-backdrop" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setShowEphysLabelPicker(false);
      }}>
        <div id="ephys-label-picker" className="modal ephys-label-picker" role="dialog" aria-modal="true" data-tutorial="label-picker-dialog" aria-label="Visible ePhys label types" tabIndex={-1}>
          <button className="modal-close" type="button" onClick={() => setShowEphysLabelPicker(false)} aria-label="Close ePhys label picker">×</button>
          <header><strong>Visible ePhys label types</strong><span>{enabledEphysLabelIds.size} of {selectableEphysLabels.length}</span></header>
          <div className="ephys-label-picker-actions">
            <button type="button" onClick={() => setEnabledEphysLabelIds(new Set(selectableEphysLabels.map((label) => label.id)))}>Enable all</button>
            <button type="button" onClick={() => setEnabledEphysLabelIds(new Set())}>Disable all</button>
          </div>
          <div className="ephys-label-picker-groups">
            {activeLabelGroups.map(({ label: groupLabel, ids }) => <fieldset key={groupLabel}>
              <legend>{groupLabel}</legend>
              {ids.map((id) => LABEL_BY_ID.get(id)).filter((label): label is LabelDefinition => label !== undefined && !label.hidden).map((label) => <label key={label.id}>
                <input type="checkbox" checked={enabledEphysLabelIds.has(label.id)} onChange={(event) => setEnabledEphysLabelIds((current) => {
                  const next = new Set(current);
                  if (event.target.checked) next.add(label.id);
                  else next.delete(label.id);
                  return next;
                })} />
                <i style={{ "--label-color": label.color } as React.CSSProperties} />
                <span>{PALETTE_BUTTON_NAMES[label.id] ?? label.name}</span>
              </label>)}
            </fieldset>)}
          </div>
        </div>
      </div>}

      {showLabelLibrary && <LabelLibraryEditor library={labelLibrary} types={labelTypeOptions}
        onChange={setLabelLibrary} onClose={() => setShowLabelLibrary(false)} />}

      {showDirectorySessions && directoryCatalog && <DirectorySessions
        key={directoryCatalog.id}
        plan={directoryCatalog.plan}
        busy={importBusy || Boolean(queuedDirectoryOpen)}
        statuses={directoryStatuses}
        onOpen={openDirectoryRecording}
        onFilter={(plan) => {
          storeActiveSession();
          setDirectoryCatalogs((current) => current.map((catalog) => catalog.id === directoryCatalog.id ? { ...catalog, plan } : catalog));
          setDirectoryCatalog({ ...directoryCatalog, plan });
          setToast(`Folder filter updated · ${plan.recordings.length} matching recordings`);
        }}
        onClose={() => setShowDirectorySessions(false)}
        reviewMode={Boolean(directoryCatalog.review)}
        reviewProgress={directoryCatalog.review ? (recording) => {
          const saved = directoryCatalogWorkspacesRef.current.get(directoryCatalog.id)?.review?.recordings[recording.id];
          return saved?.completedAt ? "Reviewed" : saved?.visitedAt ? "Visited" : undefined;
        } : undefined}
        canOpen={(recording) => {
          const review = directoryCatalogWorkspacesRef.current.get(directoryCatalog.id)?.review;
          return !review || canOpenReviewRecording(review, directoryCatalog.plan, recording.id);
        }}
        onClear={directoryCatalog.review ? () => void closeReviewerFolder() : clearDirectoryCatalog}
      />}

      {showImport && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !importBusy && !folderPreparing) setShowImport(false); }}>
        <div id="recording-import-dialog" className="modal import-modal" data-tutorial="import" role="dialog" aria-modal="true" aria-label="Load recording" tabIndex={-1}
          onDrop={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            event.stopPropagation();
            fileDragDepthRef.current = 0;
            setFileDragActive(false);
            if (!importBusyRef.current && !folderPreparing) void handleDroppedRecordingFiles(event.dataTransfer, !pendingDat);
          }}
        >
          <button className="modal-close" disabled={importBusy || folderPreparing} onClick={() => setShowImport(false)} aria-label="Close">×</button>
          <span className="modal-eyebrow">OPEN RECORDINGS</span>
          <h2>{pendingDat ? "Enter the DAT layout" : "Open recordings"}</h2>
          <p>{pendingDat
            ? "The signal bytes are ready. Confirm the recording details before NeuroTrace opens them."
            : "Choose files or a folder. NeuroTrace detects the recording format from your selection."}</p>
          {folderPreparing && <div className="folder-loading" role="status" aria-live="polite"><span className="loading-spinner" />Loading…</div>}
          <input ref={guidedFilesInputRef} hidden type="file" multiple disabled={importBusy || folderPreparing} onChange={stageDetectedImport} />
          {!pendingDat && <>
            <input ref={(element) => { guidedDirectoryInputRef.current = element; if (element) element.webkitdirectory = true; }} hidden type="file" multiple disabled={importBusy || folderPreparing} onChange={stageDetectedImport} />
            <section className="recording-import-actions" data-tutorial="import-files" aria-label="Choose files or folder">
              <div>
                <button type="button" className="button" disabled={importBusy || folderPreparing} onClick={() => openImportPicker("files")}>Files</button>
                <button type="button" className="button" data-tutorial="import-folder" disabled={importBusy || folderPreparing} onClick={() => openImportPicker("directory")}>Folder</button>
              </div>
            </section>
            <label className="form-field import-reviewer"><span>Reviewer ID (optional)</span>
              <input value={reviewerProfileId} maxLength={32} placeholder="R017" disabled={importBusy || folderPreparing}
                onChange={(event) => setReviewerProfileId(event.target.value)} />
            </label>
            {(portableReviewFile || pendingAnnotationCsv) && <p role="status">
              {portableReviewFile?.name || pendingAnnotationCsv?.name} ready. Select the original recording files or folder.
            </p>}
            <p>Choose MAT for embedded waveforms or MAT + DAT for matching pairs.</p>
            <div className="format-cards" data-tutorial="import-formats" role="group" aria-label="Recording formats">
              <button type="button" aria-label="EDF / EDF+" aria-pressed={importChoice === "edf"} disabled={importBusy || folderPreparing} onClick={() => chooseImportType("edf")}><strong>EDF / EDF+</strong><span>Calibrated .edf recordings</span></button>
              <button type="button" aria-label="MAT" aria-pressed={importChoice === "mat"} disabled={importBusy || folderPreparing} onClick={() => chooseImportType("mat")}><strong>MAT</strong><span>Standalone .mat recordings</span></button>
              <button type="button" aria-label="MAT + DAT" aria-pressed={importChoice === "mat-dat"} disabled={importBusy || folderPreparing} onClick={() => chooseImportType("mat-dat")}><strong>MAT + DAT</strong><span>Matching .mat + .dat pairs</span></button>
            </div>
            <div className="recording-import-drop-hint">
              <strong>Or drop files or a folder here</strong>
              <p>For MAT + DAT, choose files with the same name before the extension, or choose their folder.</p>
            </div>
            {stagedImportFiles.length > 0 && <section className="guided-import" aria-label="Detected files">
              <header><strong>{stagedPairMissingCompanion ? "Choose the matching MAT or DAT file" : stagedImportFiles.some((file) => /\.dat$/i.test(file.name)) && stagedImportFiles.some((file) => /\.mat$/i.test(file.name))
                ? "MAT + DAT pair detected" : "Ready to open"}</strong><b>{importBusy ? "Opening…" : "Detected"}</b></header>
              <div className="directory-import-summary"><ul aria-label="Selected files">
                {stagedImportFiles.slice(0, 5).map((file, index) => <li key={index}>{file.name}</li>)}
              </ul>{stagedImportFiles.length > 5 && <small>And {stagedImportFiles.length - 5} more files.</small>}</div>
              <footer><span>Files stay on this device.</span>
                {!stagedPairMissingCompanion && stagedImportFiles.some((file) => recordingExtension(file) === "dat") &&
                  <button type="button" className="button secondary" disabled={importBusy || folderPreparing}
                    onClick={() => void handleUploadedFiles(stagedImportFiles, false, true)}>Edit DAT mapping</button>}
                <button type="button" className="button primary" data-tutorial="import-open" disabled={importBusy || folderPreparing || stagedPairMissingCompanion}
                  onClick={() => void handleUploadedFiles(stagedImportFiles)}>Open selected files</button>
              </footer>
            </section>}
            {stagedDirectoryPlan && <section className="guided-import" aria-label="Detected session collection">
              <header>
                <div><strong>Session collection detected</strong>
                  <span>Only recordings matching the collection format are included. Other recording types are ignored when you choose a folder format.</span></div>
                <b>{importBusy ? "Opening…" : "Detected"}</b>
              </header>
              <div className="directory-import-summary" role="status">
                {guidedImportReady ? <>
                  <strong>{stagedDirectoryPlan.recordings.length} sessions found</strong>
                  <p>Ready to open {stagedDirectoryPlan.format === "edf" ? "EDF / EDF+" : stagedDirectoryPlan.format === "mat" ? "standalone MAT" : "paired MAT + DAT"} recordings. File contents are checked when each session opens.</p>
                  <p>The first matching recording opens when you confirm.</p>
                </> : <strong>{stagedDirectoryPlan.format === "mat" ? "No standalone MAT recordings found" : "No complete MAT + DAT pairs found"}</strong>}
                <DirectoryImportFailures plan={stagedDirectoryPlan} initiallyOpen />
              </div>
                {guidedImportReady && stagedDirectoryPlan.format !== "neurotrace" && <div className="review-folder-setup">
                  <small>{reviewerProfileId ? `Reviewing as ${reviewerProfileId}` : "Enter a reviewer ID above for autosave. Leave blank to browse."}</small>
                  <label><input type="checkbox" checked={startBlindReview} disabled={importBusy || folderPreparing} onChange={(event) => setStartBlindReview(event.target.checked)} /> Blind review (forward only)</label>
                  <label className="form-field"><span>Open workspace JSON (optional)</span><input type="file" accept=".json,application/json"
                    disabled={importBusy || folderPreparing} onChange={(event) => setPortableReviewFile(event.target.files?.[0] ?? null)} /></label>
                </div>}
                {guidedImportReady && <DirectoryImportFilters plan={stagedDirectoryPlan} busy={importBusy} onLoad={submitGuidedImport} />}
            </section>}
          </>}
          {uploadError && <div className="upload-error" role="alert" aria-live="assertive">
            <span aria-hidden="true">!</span>
            <div><strong>{uploadError.title}</strong><p>{uploadError.message}</p>{uploadError.files.length > 0 && <small>{uploadError.files.join(" · ")}</small>}</div>
            <button type="button" onClick={() => setUploadError(null)} aria-label="Dismiss upload error">×</button>
          </div>}
          {pendingDat && <div className="dat-mapper">
            <div><span className="file-type">DAT</span><div><strong>{pendingDat.name}</strong><small>Signed int16 · little-endian</small></div></div>
            {!pendingLegacyMatFile && <button type="button" className="button secondary"
              disabled={importBusy || folderPreparing} onClick={() => openImportPicker("files")}>Choose matching MAT</button>}
            <p>{pendingLegacyMeta ? `Companion MAT metadata found ${pendingLegacyMeta.channelLabels.length || pendingLegacyMeta.channelCount || 0} channels and ${pendingLegacyMeta.recordingLabels.length} recording labels. All valid labels will be imported automatically, including non-seizure markers and repeated occurrences. They remain unreviewed. ${datMapping.channelCount < 100 ? "The separate MATLAB seizure-review workflow requires 100 channels; automatic label import does not. " : ""}Confirm the timing and scale below.` : "Enter and confirm the raw binary layout. Zero means the timing/channel mapping is still unknown; the recording cannot open until those fields are verified."}</p>
            <div className="mapper-fields"><label><span>Sample rate</span><input type="number" value={datMapping.sampleRate} onChange={(event) => setDatMapping((current) => ({ ...current, sampleRate: Number(event.target.value) }))} /><small>Hz</small></label><label><span>Channels</span><input type="number" value={datMapping.channelCount} onChange={(event) => setDatMapping((current) => ({ ...current, channelCount: Number(event.target.value) }))} /></label><label><span>Scale (optional)</span><input type="number" step="0.001" min="0.000001" placeholder="Raw counts" value={datMapping.physicalScale} onChange={(event) => setDatMapping((current) => ({ ...current, physicalScale: event.target.value === "" ? "" : Number(event.target.value) }))} /><small>µV/count</small></label></div>
            <p className="dat-scale-note">Use sessionInfo.sFile.header.sample_rate and num_channels. DAT bytes do not contain these values; do not use LoadBinary&apos;s defaults unless independently confirmed. Layout: channel 1, channel 2, … for each sample; int16, little-endian, no header.</p>
            <label className="dat-channel-names"><span>Channel names (optional, in file order)</span><textarea aria-label="DAT channel names" rows={4} value={datChannelNamesText} placeholder={"LA1\nLA2\nRA1"} onChange={(event) => setDatChannelNamesText(event.target.value)} /><small>Paste one name per line from {'{sessionInfo.ChannelMat.Channel.Name}\u0027'}. Leave blank to use numbered channels.</small></label>
            {datChannelNames.error && <p className="dat-mapping-warning" role="alert">{datChannelNames.error}</p>}
            {pendingLegacyMeta?.warnings.map((warning) => <p className="dat-mapping-warning" key={warning}>{warning}</p>)}
            {datLayout && <div className="dat-layout-preview" role="status"><strong>{datLayout.frames.toLocaleString()} complete sample frames · {formatClock(datLayout.durationSec, true)}</strong><span>{datLayout.trailingBytes ? `${datLayout.trailingBytes} trailing byte(s) will be ignored. Check the channel count or whether the file is incomplete.` : "File size fits complete frames. Confirm the rate and channel count against the session metadata."}</span></div>}
            <p className="dat-scale-note">Leave scale blank to match MATLAB&apos;s raw-count display with 15,000 counts between channel baselines. Enter a value only when the DAT calibration is known.</p>
            {pendingLegacyMeta && <div className="legacy-export-hints">
              <div><strong>MATLAB export identity</strong><small>Browsers hide absolute local paths. Confirm or paste these values if round-trip resume keys must match MATLAB exactly.</small></div>
              <label><span>Patient ID</span><input value={legacyExportHints.patientId} placeholder="patient_id" onChange={(event) => setLegacyExportHints((current) => ({ ...current, patientId: event.target.value }))} /></label>
              <label><span>MAT path</span><input value={legacyExportHints.matPath} placeholder="C:\\study\\session.mat" onChange={(event) => setLegacyExportHints((current) => ({ ...current, matPath: event.target.value }))} /></label>
              <label><span>Data directory</span><input value={legacyExportHints.dataDirectory} placeholder="C:\\study" onChange={(event) => setLegacyExportHints((current) => ({ ...current, dataDirectory: event.target.value }))} /></label>
              <label><span>DAT file</span><input value={legacyExportHints.datFile} placeholder="session" onChange={(event) => setLegacyExportHints((current) => ({ ...current, datFile: event.target.value }))} /></label>
            </div>}
            {pendingLegacyCandidateEvents.length > 0 && <fieldset className="legacy-event-picker" disabled={datMapping.channelCount < 100}>
              <div className="legacy-event-picker-head"><span>Source events to review</span><div><button type="button" onClick={() => setSelectedLegacyEventIndices(new Set(pendingLegacyCandidateEvents.map(({ sourceIndex }) => sourceIndex)))}>All</button><button type="button" onClick={() => setSelectedLegacyEventIndices(new Set())}>None</button></div></div>
              <div className="legacy-event-list">{pendingLegacyCandidateEvents.map(({ event: sourceEvent, sourceIndex }) => <label key={`${sourceIndex}-${sourceEvent.timeSec}`}>
                <input type="checkbox" checked={selectedLegacyEventIndices.has(sourceIndex)} onChange={(event) => setSelectedLegacyEventIndices((current) => {
                  const next = new Set(current);
                  if (event.target.checked) next.add(sourceIndex);
                  else next.delete(sourceIndex);
                  return next;
                })} />
                <span>{formatClock(sourceEvent.timeSec, true)}</span><strong title={sourceEvent.label}>{sourceEvent.label}</strong>
              </label>)}</div>
              <small>{pendingLegacyCandidateEvents.filter(({ sourceIndex }) => selectedLegacyEventIndices.has(sourceIndex)).length} of {pendingLegacyCandidateEvents.length} selected for the MATLAB-style seizure review. This selection does not exclude recording labels from automatic import.</small>
            </fieldset>}
            <button className="button primary wide" disabled={!Number.isFinite(datMapping.sampleRate) || !(datMapping.sampleRate > 0) || !Number.isInteger(datMapping.channelCount) || !(datMapping.channelCount > 0) || !datPhysicalScaleValid || Boolean(datChannelNames.error) || !datLayout?.frames} onClick={confirmDatImport}>Confirm mapping &amp; open DAT</button>
          </div>}
          <div className="research-notice"><span>✦</span><p><strong>Research annotation workspace.</strong> Not for diagnosis or autonomous clinical decision-making. Hospital deployment still requires institutional privacy, security, and validation review.</p></div>
        </div>
      </div>}

      {showProjectSave && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !projectSaveBusy) setShowProjectSave(false); }}>
        <form id="project-save-dialog" className="modal project-save-modal" data-tutorial="save-dialog" role="dialog" aria-modal="true" aria-label="Save review"
          onSubmit={(event) => { event.preventDefault(); void saveReviewerWorkspace(String(new FormData(event.currentTarget).get("signature") ?? "")); }}>
          <button type="button" className="modal-close" disabled={projectSaveBusy} onClick={() => setShowProjectSave(false)} aria-label="Close save">×</button>
          <h2>Save review</h2>
          <label className="form-field" data-tutorial="save-details"><span>Reviewing signature</span>
            <input name="signature" required maxLength={32} disabled={projectSaveBusy}
              defaultValue={activeReviewIdentity?.reviewerId || reviewer || reviewerProfileId} placeholder="R017" /></label>
          <p>Downloads the labels CSV and the JSON containing your settings and viewing position.</p>
          {projectSaveError && <p className="project-save-error" role="alert">{projectSaveError}</p>}
          <button type="submit" className="button primary" data-tutorial="save-confirm" disabled={projectSaveBusy || !reviewReady}>{projectSaveBusy ? "Saving…" : "Download CSV + JSON"}</button>
        </form>
      </div>}

      {confirmCommit.length > 0 && <div className="modal-backdrop"><div className="modal confirm-modal" data-tutorial="commit-advisory" role="dialog" aria-modal="true" aria-label="Commit advisory" tabIndex={-1}><span className="warning-mark">!</span><h2>Review before committing</h2><p>The label is valid, but there is an advisory:</p><ul>{confirmCommit.map((warning) => <li key={warning}>{warning}</li>)}</ul><div className="modal-actions"><button className="button secondary" onClick={() => { setConfirmCommit([]); setCommitAdvanceAfter(false); }}>Return to label</button><button className="button primary" onClick={() => {
        if (commitSelected(true, commitAdvanceAfter)) setShowAnnotationEditor(false);
      }}>Commit with advisory</button></div></div></div>}

      {showChannels && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowChannels(false); }}>
        <div id="channel-controls-dialog" className="modal channel-modal" data-tutorial="channel-dialog" role="dialog" aria-modal="true" aria-label="Channel controls" tabIndex={-1}>
          <button className="modal-close" onClick={() => setShowChannels(false)} aria-label="Close channel controls">×</button>
          <h2>Show or hide channels</h2>
          <div className="detected-channels"><strong>Detected channels:</strong><span>{meta.channelLabels.length} total · {selectedChannels.size} source channels selected · {display.labels.length} displayed rows</span></div>
          <div className="channel-modal-tools">
            <input aria-label="Search detected channels" placeholder="Find a channel…" value={channelSearch} onChange={(event) => setChannelSearch(event.target.value)} />
            <button onClick={() => setSelectedChannels(new Set(meta.channelLabels.map((_, index) => index)))}>Enable all</button>
            <button onClick={() => setSelectedChannels(new Set())}>Disable all</button>
          </div>
          <div className="channel-group-list">
            {channelOptions.map(([group, members]) => {
              const visible = group.toLowerCase().includes(channelQuery) ? members
                : members.filter(({ name }) => name.toLowerCase().includes(channelQuery));
              if (!visible.length) return null;
              const enabled = members.filter(({ index }) => selectedChannels.has(index)).length;
              return <fieldset className="channel-choice-group" key={group}>
                <legend><label>
                  <input type="checkbox" aria-label={`Enable group ${group}`} checked={enabled === members.length}
                    ref={(input) => { if (input) input.indeterminate = enabled > 0 && enabled < members.length; }}
                    onChange={(event) => setChannelVisibility(members.map(({ index }) => index), event.target.checked)} />
                  {group} <small>{enabled}/{members.length} enabled</small>
                </label></legend>
                <div className="channel-toggle-list">
                  {visible.map(({ name, index }) => <label className="channel-toggle-row" key={index} title={name}>
                    <input type="checkbox" checked={selectedChannels.has(index)} onChange={(event) => setChannelVisibility([index], event.target.checked)} />
                    <span className="channel-toggle-copy"><strong>{formatDisplayChannelLabel(name)}</strong><small>{meta.channelUnits[index] ?? "µV"} · source channel {index + 1}</small></span>
                  </label>)}
                </div>
              </fieldset>;
            })}
            {!channelOptions.some(([group, members]) => group.toLowerCase().includes(channelQuery)
              || members.some(({ name }) => name.toLowerCase().includes(channelQuery))) && <p>No matching channels.</p>}
          </div>
          {anatomicalGroups && channelGroupingMode === "matlab" && anatomicalGroupsAvailable && channelOptions.some(([group]) => group === "Other channels")
            && <p className="channel-modal-note">Use Ungroup to see auxiliary channels when anatomical groups are displayed.</p>}
          <footer className="channel-modal-footer"><button className="button primary" onClick={() => setShowChannels(false)}>Done</button></footer>
        </div>
      </div>}

      <TutorialCenter
        controlBindings={controlBindings}
        open={showHelp}
        topic={helpTopic}
        hasRecording={hasRecording && activeSessionContentView === "recording"}
        canAnnotate={reviewReady}
        sessionId={activeSessionId}
        onAssist={assistTutorial}
        onTopicChange={setHelpTopic}
        onClose={() => setShowHelp(false)}
        onOpen={() => setShowHelp(true)}
        onReveal={(area) => {
          if (area === "recording-panel" || area === "event-labels") {
            setLeftPanelOpen(true); setSidebarTab("labels"); setLabelsTab("events");
          } else if (area === "session-labels") {
            setLeftPanelOpen(true); setSidebarTab("labels"); setLabelsTab("session");
          } else if (area === "view-panel") {
            setLeftPanelOpen(true); setSidebarTab("view");
          } else if (area === "window-panel") {
            setLeftPanelOpen(true); setSidebarTab("info"); setInfoTab("window");
          } else if (area === "file-panel") {
            setLeftPanelOpen(true); setSidebarTab("info"); setInfoTab("files");
          } else if (area === "label-panel") selectSidebarTool("labels");
          else if (area === "label-tracks") setBottomTracksOpen(true);
          else if (area === "spectrogram" && hasRecording) setSpectrogramOpen(true);
        }}
      />

      {olderReviews !== null && <div className="modal-backdrop">
        <div className="modal" data-tutorial="older-review-dialog" role="dialog" aria-modal="true" aria-label="Restore older browser review" tabIndex={-1}>
          <button className="modal-close" aria-label="Close older reviews" onClick={() => setOlderReviews(null)}>×</button>
          <h2>Restore older browser review</h2>
          <p>Choose a review belonging to <strong>{meta.name}</strong>. Older entries may not include a filename. Restoring replaces the current labels; a browser backup is kept.</p>
          <label>Saved review<select data-tutorial="older-review-picker" aria-label="Saved browser review" value={olderReviewKey} onChange={(event) => setOlderReviewKey(event.target.value)}>
            <option value="">Choose a saved review</option>
            {olderReviews.map((entry) => <option key={entry.key} value={entry.key}>{entry.name} · {entry.savedAt} · {entry.reviewer || "No initials"} · {entry.labels} labels · {entry.events} events</option>)}
          </select></label>
          {!olderReviews.length && <p>No older reviews found in this browser.</p>}
          {olderReviewError && <p role="alert">{olderReviewError}</p>}
          <div className="modal-actions"><button className="button secondary" onClick={() => setOlderReviews(null)}>Cancel</button><button className="button primary" disabled={!reviewReady || !olderReviewKey} data-tutorial="older-review-restore" onClick={restoreOlderReview}>Restore selected review</button></div>
        </div>
      </div>}

      {showSettings && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowSettings(false); }}>
        <div className="modal settings-modal" data-tutorial="settings-dialog" role="dialog" aria-modal="true" aria-label="Settings" tabIndex={-1}>
          <button className="modal-close" onClick={() => setShowSettings(false)} aria-label="Close Settings">×</button>
          <h2>Settings</h2>
          <section className="settings-section">
            <button type="button" className="button secondary" disabled={!reviewReady || Boolean(activeReviewIdentity)} data-tutorial="older-review-open"
              title={activeReviewIdentity ? "Open the recording separately with Files to restore an older browser review. Managed folder reviews use their own saved progress." : !reviewReady ? "Open a recording first." : undefined}
              onClick={openOlderReviews}>Restore older browser review…</button>
          </section>
          <section className="settings-section bias-locks-settings" data-tutorial="bias-locks">
            <div><strong id="bias-locks-label">Bias Locks</strong><p id="bias-locks-description">Disable the directory Previous button to prevent backward navigation. Next stays available.</p></div>
            <button type="button" role="switch" className="bias-locks-toggle" aria-checked={biasLocks}
              aria-labelledby="bias-locks-label" aria-describedby="bias-locks-description"
              onClick={() => changeBiasLocks(!biasLocks)}><span aria-hidden="true" />{biasLocks ? "Enabled" : "Disabled"}</button>
          </section>
          <ShortcutSettings bindings={controlBindings} onChange={setControlBindings} />
          <section className="settings-section interaction-settings">
            <div className="settings-heading"><strong>Pointer and timing controls</strong></div>
            <label><span>Label snapping</span><select value={snapMode} onChange={(event) => setSnapMode(event.target.value as SnapMode)}><option value="none">Off (MATLAB click timing)</option><option value="1s">1 second</option><option value="100ms">100 milliseconds</option><option value="sample">Focused channel sample</option></select></label>
            <div className="fixed-control-grid">
              {[["Click", "Pin instance time"], ["Click + drag", "Select label window (or box zoom with Zoom tool)"], ["Double-click waveform", "Restore the previous box zoom"], ["Wheel / trackpad", "Pan in time; scroll expanded channels vertically"], ["Shift + wheel", "Pan time instead of scrolling channels"], ["Pinch / Ctrl/⌘ + wheel", "EEG-only time zoom"], ["Alt + pointer", "Bypass label snapping"], ["Window +/−", "Step 0.1; Shift: 1; Ctrl/⌘ + Shift: 10"], ["Drag divider", "Resize panels; double-click spectrogram divider to maximize/restore"]].map(([key, action]) => <div key={key}><kbd>{key}</kbd><span>{action}</span></div>)}
            </div>
          </section>
        </div>
      </div>}

      {queueDetailEntry && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setQueueDetailTarget(null); }}>
        <div className="modal queue-detail-modal" role="dialog" aria-modal="true" aria-label={`${queueDetailEntry.label} details`} tabIndex={-1}>
          <button className="modal-close" onClick={() => setQueueDetailTarget(null)} aria-label="Close queue item details">×</button>
          <span className="modal-eyebrow">{queueDetailAnnotation?.track === "context" ? "TIMED CONTEXT" : queueDetailAnnotation ? "EPHYS INSTANCE" : "SOURCE FILE EVENT"}</span>
          <div className="queue-detail-heading" style={{ "--label-color": queueDetailLabel?.color ?? "#ff6b7b" } as React.CSSProperties}>
            <i />
            <div><h2>{queueDetailEntry.label}</h2><p>{queueDetailEntry.detail}</p></div>
            <span className={`revision-state ${queueDetailEntry.status}`}>{queueDetailEntry.status}</span>
          </div>
          <div className="queue-detail-grid">
            <div><span>Start</span><strong>{formatClock(queueDetailEntry.time, true)}</strong></div>
            <div><span>Geometry</span><strong>{queueDetailAnnotation ? annotationGeometry(queueDetailAnnotation) === "point" ? "Single moment" : "Timed window" : "Source event"}</strong></div>
            <div><span>Confidence</span><strong>{queueDetailEntry.confidence}%</strong></div>
            {queueDetailAnnotation && <div><span>Duration</span><strong>{annotationGeometry(queueDetailAnnotation) === "point" ? "Instant" : `${(queueDetailAnnotation.end - queueDetailAnnotation.start).toFixed(3)} s`}</strong></div>}
            {queueDetailAnnotation && <div><span>Reviewer</span><strong>{queueDetailAnnotation.reviewer || "Not assigned"}</strong></div>}
            {queueDetailCandidate && <div><span>Source status</span><strong>{queueDetailCandidate.status}</strong></div>}
            {queueDetailCandidate && <div><span>Source tier</span><strong>{queueDetailCandidate.source}</strong></div>}
          </div>
          <section className="queue-detail-notes">
            <span>{queueDetailAnnotation?.track === "context" ? "CONTEXT / NOTES" : "NOTES"}</span>
            <p>{queueDetailAnnotation?.notes?.trim() || (queueDetailAnnotation?.track === "context" ? `${queueDetailEntry.label} at ${formatClock(queueDetailEntry.time, true)}. No additional context note was entered.` : "No notes are attached to this item.")}</p>
          </section>
          {queueDetailAnnotation?.channelScope && <section className="queue-detail-source">
            <span>CHANNEL PROVENANCE</span>
            <strong>{formatDisplayChannelLabel(queueDetailAnnotation.channelScope.displayLabel)}</strong>
            <p>{queueDetailAnnotation.channelScope.sourceLabels.join(", ")} · {queueDetailAnnotation.channelScope.montage}</p>
          </section>}
          <div className="queue-detail-actions">
            <button className="button secondary" onClick={() => {
              const index = instanceQueueEntries.findIndex((item) => item.kind === queueDetailEntry.kind && item.id === queueDetailEntry.id);
              if (index >= 0) selectInstanceQueueEntry(index);
              setQueueDetailTarget(null);
            }}>Jump to location</button>
            {queueDetailAnnotation && <button className="button primary" onClick={() => {
              setSelectedAnnotationId(queueDetailAnnotation.id);
              setSelectedAnnotationIds(new Set([queueDetailAnnotation.id]));
              setQueueDetailTarget(null);
              setShowAnnotationEditor(true);
            }}>Open annotation</button>}
          </div>
        </div>
      </div>}

      {showAnnotationEditor && selectedAnnotation && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowAnnotationEditor(false); }}>
        <div className="modal annotation-editor-modal" role="dialog" aria-modal="true" aria-label="Annotation editor" tabIndex={-1}>
          <button className="modal-close" onClick={() => setShowAnnotationEditor(false)} aria-label="Close annotation editor">×</button>
          <span className="modal-eyebrow">ANNOTATION EDITOR</span>
          <div className="annotation-editor-heading">
            <div className="selected-label" style={{ "--label-color": annotationLabel(selectedAnnotation)?.color } as React.CSSProperties}><i /><div><strong>{annotationLabel(selectedAnnotation, labelLibrary)?.name}</strong><span>{selectedGeometry} label · {selectedAnnotation.track} track · revision {selectedAnnotation.revision}</span></div></div>
            <span className={`revision-state ${selectedAnnotation.status}`}>{selectedAnnotation.status}</span>
          </div>
          <div className="inspector-form">
            {labelLibrary.aliases.find((alias) => alias.key === annotationLabelTypeKey(selectedAnnotation))?.description && <p>
              {labelLibrary.aliases.find((alias) => alias.key === annotationLabelTypeKey(selectedAnnotation))?.description}
            </p>}
            {selectedAnnotation.recordingLabel && <section className="recording-label-evidence" aria-label="Original recording label">
              <strong>Original recording label · {selectedAnnotation.recordingLabel.source.toUpperCase()}</strong>
              <p>{selectedAnnotation.recordingLabel.label}</p>
              <span>{formatClock(selectedAnnotation.recordingLabel.timeSec, true)}{selectedAnnotation.recordingLabel.durationSec > 0 ? ` → ${formatClock(selectedAnnotation.recordingLabel.timeSec + selectedAnnotation.recordingLabel.durationSec, true)}` : " · point marker"}</span>
              {selectedAnnotation.recordingLabel.channels.length > 0 && <p>Source channels: {selectedAnnotation.recordingLabel.channels.join(", ")}</p>}
              {selectedAnnotation.recordingLabel.notes && <p>Source note: {selectedAnnotation.recordingLabel.notes}</p>}
              <small>Imported from the recording, not automatically accepted. Original text and timing remain preserved when you edit this annotation.</small>
            </section>}
            {selectedCandidateDecisionLocked && <div className="candidate-editor-lock"><div><strong>Accepted source-event decision locked</strong><span>Reopen it through the review bar before changing marks or review metadata.</span></div><button className="button secondary" onClick={() => {
              const candidateIndex = candidates.findIndex((candidate) => candidate.id === selectedAnnotation.candidateId);
              if (candidateIndex >= 0) selectCandidate(candidateIndex);
              setShowAnnotationEditor(false);
              setToast("Use Revise marks to confirm reopening this accepted source event");
            }}>Go to source event</button></div>}
            <div className="time-fields"><label><span>Start (s)</span><input type="number" step="0.001" value={selectedAnnotation.start} disabled={selectedGeometry === "session" || selectedCandidateDecisionLocked} onChange={(event) => updateAnnotation(selectedAnnotation.id, { start: clamp(Number(event.target.value), 0, selectedGeometry === "interval" ? selectedAnnotation.end : meta.durationSec) })} /></label><label><span>End (s)</span><input type="number" step="0.001" value={selectedAnnotation.end} disabled={selectedGeometry !== "interval" || selectedCandidateDecisionLocked} onChange={(event) => updateAnnotation(selectedAnnotation.id, { end: clamp(Number(event.target.value), selectedAnnotation.start, meta.durationSec) })} /></label></div>
            <div className="duration-line"><span>{formatClock(selectedAnnotation.start, true)}</span><i /><span>{(selectedAnnotation.end - selectedAnnotation.start).toFixed(3)} s</span></div>
            <label className="form-field"><span>Reviewer</span><input disabled={selectedCandidateDecisionLocked || Boolean(activeReviewIdentity)} value={activeReviewIdentity?.reviewerId ?? selectedAnnotation.reviewer} onChange={(event) => updateAnnotation(selectedAnnotation.id, { reviewer: event.target.value })} /></label>
            <label className="confidence-field"><span>Confidence <strong>{selectedAnnotation.confidence}%</strong></span><input disabled={selectedCandidateDecisionLocked} type="range" min="0" max="100" value={selectedAnnotation.confidence} onChange={(event) => updateAnnotation(selectedAnnotation.id, { confidence: Number(event.target.value) }, false)} /></label>
            <label className="form-field"><span>Clinical / review note</span><textarea disabled={selectedCandidateDecisionLocked} rows={4} placeholder="Evidence, uncertainty, or rationale…" value={selectedAnnotation.notes} onChange={(event) => updateAnnotation(selectedAnnotation.id, { notes: event.target.value }, false)} /></label>
            <div className="inspector-actions"><button className="button primary" onClick={() => {
              if (commitSelected()) setShowAnnotationEditor(false);
            }} disabled={selectedCandidateDecisionLocked}>{selectedAnnotation.status === "committed" ? "Save revision" : "Commit label"}</button><button className="icon-danger" onClick={() => {
              if (deleteAnnotation(selectedAnnotation.id)) setShowAnnotationEditor(false);
            }} disabled={selectedCandidateDecisionLocked} title="Delete annotation" aria-label="Delete annotation">🗑</button></div>
            <div className="snapshot-note"><span>DISPLAY SNAPSHOT</span><strong>{montage === "bipolar" ? "Bipolar" : montage === "average" ? "Average ref" : "Recorded ref"} · {filters.enabled ? `Custom ${filters.highPassHz}–${filters.lowPassHz} Hz · ${filters.notchHz} Hz notch` : "MATLAB FIR / sampling"}</strong><small>Stored with the exported revision; raw samples remain unchanged.</small></div>
          </div>
        </div>
      </div>}

      {showSessionMap && <SessionMap
        meta={meta}
        annotations={displayAnnotations}
        onClose={() => setShowSessionMap(false)}
        onOpenAnnotation={(item) => {
          setSelectedAnnotationId(item.id);
          setSelectedAnnotationIds(new Set([item.id]));
          jumpTo(item.start);
          setShowSessionMap(false);
        }}
      />}
    </main>
  );
}
