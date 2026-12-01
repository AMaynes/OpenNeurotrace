/*
Purpose: Presents a session-wide timeline of labels and returns selected labels to the viewer.
File Dependencies: src/infrastructure/recordings/eeg-core.ts,
  src/features/annotations/workspace-annotations.ts, src/features/waveform/workspace-readout.ts.
*/


import { useState } from "react";
import { formatClock, type RecordingMeta } from "../../infrastructure/recordings/eeg-core";
import { type Annotation, annotationGeometry, annotationLabel, assignAnnotationLanes, LABEL_BY_ID } from "./workspace-annotations";
import { patientLabel, primarySampleRate, recordingLabel } from "../waveform/workspace-readout";

/** Displays annotations on a session timeline and opens selected entries for review. */
export function SessionMap({
  meta,
  annotations,
  onClose,
  onOpenAnnotation,
}: {
  meta: RecordingMeta;
  annotations: Annotation[];
  onClose: () => void;
  onOpenAnnotation: (annotation: Annotation) => void;
}) {
  const [hovered, setHovered] = useState<{ kind: "annotation"; item: Annotation } | null>(null);
  const [selected, setSelected] = useState<{ kind: "annotation"; item: Annotation } | null>(null);
  const inspected = hovered ?? selected;
  const rows: Array<{ id: string; label: string; matches: (annotation: Annotation) => boolean }> = [
    { id: "session", label: "Entire-session context",
    /** Checks whether the supplied values satisfy the matching rule. */
    matches: (item) => item.track === "context" && annotationGeometry(item) === "session" },
    { id: "context", label: "Context labels",
    /** Checks whether the supplied values satisfy the matching rule. */
    matches: (item) => item.track === "context" && annotationGeometry(item) !== "session" },
    { id: "windowed", label: "ePhys window labels",
    /** Checks whether the supplied values satisfy the matching rule. */
    matches: (item) => item.track === "windowed" },
    { id: "instance", label: "ePhys instance labels",
    /** Checks whether the supplied values satisfy the matching rule. */
    matches: (item) => item.track === "instance" },
  ];
  return <div className="modal-backdrop map-backdrop"><div className="session-map-modal" role="dialog" aria-modal="true" aria-label="Session map" tabIndex={-1}>
    <header><div><span className="modal-eyebrow">MODEL-READY SESSION MAP</span><h2>{patientLabel(meta)} <i>/</i> {recordingLabel(meta)}</h2><p>{meta.channelLabels.length} channels · {formatClock(meta.durationSec)} · {primarySampleRate(meta)} Hz</p></div><button onClick={onClose} aria-label="Close session map">×</button></header>
    <div className="session-map-tab-panel">
      <div className="map-equation"><span>entire-session context</span><b>＋</b><span>context labels</span><b>＋</b><span>ePhys window labels</span><b>＋</b><span>ePhys instance labels</span><b>→</b><strong>training data</strong></div>
      <div className={`map-inspection ${inspected ? "active" : ""}`}>
      {inspected?.kind === "annotation" ? <>
        <i style={{ background: LABEL_BY_ID.get(inspected.item.labelId)?.color }} />
        <div><strong>{annotationLabel(inspected.item)?.name ?? inspected.item.labelId}</strong><span>{annotationGeometry(inspected.item) === "point" ? formatClock(inspected.item.start, true) : `${formatClock(inspected.item.start, true)} → ${formatClock(inspected.item.end, true)}`} · {inspected.item.status} · {inspected.item.reviewer || "reviewer unset"}</span></div>
        <button onClick={() => onOpenAnnotation(inspected.item)}>Open in viewer</button>
      </> : <><div><strong>Explore the map</strong><span>Hover for details. Click an item to keep its details here.</span></div></>}
      </div>
      <div className="map-timeline">
      <div className="map-ruler">{[0, .25, .5, .75, 1].map((fraction) => <span key={fraction} style={{ left: `${fraction * 100}%` }}>{formatClock(meta.durationSec * fraction)}</span>)}</div>
      {rows.map((row) => {
        const rowAnnotations = annotations.filter(row.matches);
        const laneLayout = assignAnnotationLanes(rowAnnotations);
        const annotationLaneCount = Math.min(8, laneLayout.laneCount);
        const rowHeight = 12 + annotationLaneCount * 29;
        return <div className={`map-row ${row.id}`} key={row.id} style={{ minHeight: rowHeight }}><strong>{row.label}</strong><div style={{ minHeight: rowHeight }}>{rowAnnotations.map((item) => {
          const label = annotationLabel(item);
          if (!label) return null;
          const point = annotationGeometry(item) === "point";
          const payload = { kind: "annotation" as const, item };
          const lane = Math.min(laneLayout.lanes.get(item.id) ?? 0, annotationLaneCount - 1);
          return <button key={item.id} className={point ? "map-instance" : ""} aria-label={`${label.name} at ${formatClock(item.start, true)}`} title={`${label.name} · ${formatClock(item.start, true)}${point ? "" : `–${formatClock(item.end, true)}`}`} style={{ top: 6 + lane * 29, left: `${(item.start / meta.durationSec) * 100}%`, width: `${point ? .2 : Math.max(.35, ((item.end - item.start) / meta.durationSec) * 100)}%`, background: label.color }} onMouseEnter={() => setHovered(payload)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(payload)} onBlur={() => setHovered(null)} onClick={() => setSelected(payload)}>{point ? "" : label.short}</button>;
        })}</div></div>;
      })}
      </div>
    </div>
    <footer><div className="geometry-legend"><span><i className="duration" />Duration</span><span><i className="point" />Single moment</span></div><button className="button primary" onClick={onClose}>Return to review</button></footer>
  </div></div>;
}
