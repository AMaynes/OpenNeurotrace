/*
Purpose: Defines viewer annotations and resolves built-in and imported label metadata.
File Dependencies: src/infrastructure/recordings/eeg-core.ts, src/features/annotations/label-visibility.ts,
  src/features/annotations/recording-labels.ts, src/infrastructure/storage/review-workspace.ts,
  src/features/waveform/workspace-display.ts.
*/


import { type DisplayFilterSettings, type MontageMode, type RecordingMeta } from "../../infrastructure/recordings/eeg-core";
import { type RecordingLabel } from "./recording-labels";
import { annotationLabelTypeKey } from "./label-visibility";
import { type DictionaryLabel, type LabelLibrary } from "../../infrastructure/storage/review-workspace";
import type { TraceDisplayMode } from "../waveform/workspace-display";

export type TrackId = "context" | "windowed" | "instance";

export type Geometry = "point" | "interval" | "window" | "session";

export type AnnotationStatus = "draft" | "committed" | "suggestion";

export type Reliability = "gold" | "silver" | "bronze" | "gray";

export type AnnotationOrigin = "manual" | "imported" | "detector" | "legacy";

export type LabelDefinition = {
  id: string;
  name: string;
  short: string;
  color: string;
  geometry: Geometry;
  track: TrackId;
  defaultDuration: number;
  category: "Context" | "Seizure" | "Rhythmic / periodic" | "Ictal pathology" | "Sleep stage" | "Other";
  hidden?: boolean;
  dictionaryLabel?: DictionaryLabel;
};

/** Preserves which original electrodes contributed to the selected display row. */
export type ChannelScope = {
  displayLabel: string;
  montage: MontageMode;
  primarySourceIndex: number;
  sourceIndices: number[];
  sourceLabels: string[];
};

export type SnapMode = "none" | "1s" | "100ms" | "sample";

/** A reviewer label in recording seconds, with its source evidence and saved revisions. */
export type Annotation = {
  id: string;
  labelId: string;
  start: number;
  end: number;
  track: TrackId;
  geometry: Geometry;
  channels: number[];
  confidence: number;
  reliability: Reliability;
  origin: AnnotationOrigin;
  reviewer: string;
  notes: string;
  status: AnnotationStatus;
  candidateId?: string;
  /** Original recording evidence survives edits, recovery, and exports unchanged. */
  recordingLabel?: RecordingLabel;
  sourceLabel?: string;
  dictionaryLabel?: DictionaryLabel;
  channelScope?: ChannelScope;
  /** Plot-axis seconds stay authoritative; this records their source-grid offset. */
  sourceTimeOffsetSec?: number;
  /** Preserve the creation grid for later movement, including unscoped mixed-rate labels. */
  timingSampleRateHz?: number;
  revisions?: Array<{
    revision: number;
    committedAt: string;
    labelId: string;
    start: number;
    end: number;
    confidence: number;
    reviewer: string;
    notes: string;
    reliability: Reliability;
    origin: AnnotationOrigin;
    geometry: Geometry;
    track: TrackId;
    channels: number[];
    channelScope?: ChannelScope;
    sourceHash: string;
    sourceContentHash: string;
    candidateId?: string;
    displaySnapshot: {
      montage: MontageMode;
      filters: DisplayFilterSettings;
      gain: number;
      snapMode: SnapMode;
      timingConvention?: "matlab-window";
      traceDisplayMode: TraceDisplayMode;
      selectedSourceChannels: number[];
    };
    sourceSnapshot: {
      format: RecordingMeta["format"];
      durationSec: number;
      sampleRates: number[];
      assumptions: string[];
      warnings: string[];
      interpretation?: Record<string, unknown>;
    };
  }>;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

export const LABELS: LabelDefinition[] = [
  { id: "dictionary-label", name: "Dictionary label", short: "DICT", color: "#b0b1fb", geometry: "point", track: "instance", defaultDuration: 5, category: "Other", hidden: true },
  { id: "recording-label", name: "Recording label", short: "SOURCE", color: "#94c5cf", geometry: "point", track: "instance", defaultDuration: 0, category: "Other", hidden: true },
  { id: "session-context", name: "Entire-session context", short: "SESSION", color: "#8db7f3", geometry: "session", track: "context", defaultDuration: 0, category: "Context" },
  { id: "laterality", name: "Lateralization / locality", short: "LOCALITY", color: "#b99cf7", geometry: "session", track: "context", defaultDuration: 0, category: "Context" },
  { id: "note", name: "Other", short: "OTHER", color: "#8db7f3", geometry: "interval", track: "context", defaultDuration: 5, category: "Context" },
  { id: "medication", name: "Medication", short: "MED", color: "#78d5c8", geometry: "interval", track: "context", defaultDuration: 30, category: "Context" },
  { id: "ictal", name: "Ictal", short: "ICTAL", color: "#ff6b7b", geometry: "interval", track: "windowed", defaultDuration: 12, category: "Seizure" },
  { id: "preictal", name: "Pre-ictal", short: "PRE", color: "#f3a85f", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Seizure" },
  { id: "postictal", name: "Post-ictal", short: "POST", color: "#d887ef", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Seizure" },
  { id: "gpd", name: "GPDs — generalized periodic discharges", short: "GPD", color: "#f3bb5f", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Rhythmic / periodic" },
  { id: "lpd", name: "LPDs — lateralized periodic discharges", short: "LPD", color: "#f0a758", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Rhythmic / periodic" },
  { id: "bipd", name: "BIPDs — bilateral independent periodic discharges", short: "BIPD", color: "#df9163", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Rhythmic / periodic" },
  { id: "grda", name: "GRDA — generalized rhythmic delta activity", short: "GRDA", color: "#e7c765", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Rhythmic / periodic" },
  { id: "lrda", name: "LRDA — lateralized rhythmic delta activity", short: "LRDA", color: "#d8b159", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Rhythmic / periodic" },
  { id: "gsw", name: "GSW — generalized spike-and-wave / sharp-and-wave", short: "GSW", color: "#f6cf6a", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Rhythmic / periodic" },
  { id: "wake", name: "W — Wake", short: "W", color: "#67d7a2", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Sleep stage" },
  { id: "sleep-unspecified", name: "Sleep", short: "SLEEP", color: "#668fc4", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Sleep stage" },
  { id: "n1", name: "N1 sleep", short: "N1", color: "#79c7f5", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Sleep stage" },
  { id: "n2", name: "N2 sleep", short: "N2", color: "#67aef8", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Sleep stage" },
  { id: "n3", name: "N3 sleep", short: "N3", color: "#768eea", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Sleep stage" },
  { id: "rem", name: "REM sleep", short: "REM", color: "#9b83ee", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Sleep stage" },
  { id: "spikes", name: "Spikes", short: "SPIKE", color: "#f6cf6a", geometry: "point", track: "instance", defaultDuration: 0, category: "Ictal pathology" },
  { id: "slowing", name: "Slowing", short: "SLOW", color: "#e6a45c", geometry: "interval", track: "windowed", defaultDuration: 10, category: "Ictal pathology" },
  { id: "suppression", name: "Suppression", short: "SUPPR", color: "#d17a70", geometry: "interval", track: "windowed", defaultDuration: 10, category: "Ictal pathology" },
  { id: "normal", name: "Normal", short: "NORMAL", color: "#69c992", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Other" },
  { id: "abnormal", name: "Abnormal", short: "ABNORMAL", color: "#e58f62", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Other" },
  { id: "artifact", name: "Artifact", short: "ARTIFACT", color: "#a9b2b8", geometry: "interval", track: "windowed", defaultDuration: 8, category: "Other" },
  { id: "uncertain", name: "Unknown", short: "UNKNOWN", color: "#a88cf4", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Other" },
  { id: "clinical", name: "Clinical Observation", short: "OBS", color: "#ff8e96", geometry: "point", track: "context", defaultDuration: 0, category: "Context" },
  { id: "rpp-unspecified", name: "RPP / IIC unspecified", short: "RPP?", color: "#b6a05d", geometry: "interval", track: "windowed", defaultDuration: 30, category: "Rhythmic / periodic", hidden: true },
];

export const LABEL_BY_ID = new Map(LABELS.map((label) => [label.id, label]));

/** Display source wording without inventing a clinical classification. */
export function annotationLabel(annotation: Annotation, library?: LabelLibrary): LabelDefinition | undefined {
  const definition = LABEL_BY_ID.get(annotation.labelId);
  const dictionary = annotation.dictionaryLabel && (library?.labels.find((entry) => entry.id === annotation.dictionaryLabel?.id) ?? annotation.dictionaryLabel);
  const original = definition && annotation.labelId === "recording-label" && annotation.recordingLabel
    ? { ...definition, name: annotation.recordingLabel.label, short: annotation.recordingLabel.label }
    : definition && annotation.labelId === "dictionary-label" && dictionary
      ? { ...definition, name: dictionary.name, short: dictionary.code || dictionary.name }
      : definition;
  const alias = library?.aliases.find((entry) => entry.key === annotationLabelTypeKey(annotation))?.alias;
  return alias && original ? { ...original, name: alias, short: alias } : original;
}

/** Resolves the stored or default geometry of a review annotation. */
export function annotationGeometry(annotation: Pick<Annotation, "geometry" | "labelId">): Geometry {
  const geometry = annotation.geometry ?? LABEL_BY_ID.get(annotation.labelId)?.geometry ?? "point";
  return geometry === "window" ? "interval" : geometry;
}

/** Places overlapping annotations into separate timeline lanes. */
export function assignAnnotationLanes(items: Annotation[]) {
  const laneEnds: number[] = [];
  const lanes = new Map<string, number>();
  [...items].sort((a, b) => a.start - b.start || a.end - b.end).forEach((item) => {
    const effectiveEnd = annotationGeometry(item) === "point" ? item.start + 0.001 : item.end;
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(effectiveEnd);
    } else {
      laneEnds[lane] = effectiveEnd;
    }
    lanes.set(item.id, lane);
  });
  return { lanes, laneCount: Math.max(1, laneEnds.length) };
}
