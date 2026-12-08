/*
Purpose: Filename-only discovery for a directory of recordings or saved projects. This module never reads waveform/archive bytes or treats an extension as verified contents; each entry must pass its normal loader when opened.
File Dependencies: None.
*/


export type DirectoryImportFormat = "edf" | "mat" | "mat-dat" | "neurotrace";

export interface DirectoryRecording {
  /** Case-insensitive relative path identity, not a content fingerprint. */
  id: string;
  label: string;
  primary: File;
  /** Only this recording and its exact partner, never another recording. */
  files: File[];
  relativePath: string;
}

export interface DirectoryImportPlan {
  format: DirectoryImportFormat;
  recordings: DirectoryRecording[];
  /** All eligible recordings when this plan only displays one batch. */
  catalogRecordings?: readonly DirectoryRecording[];
  /** Keep the original filename namespace when matching saved reviews. */
  unfilteredRecordings?: readonly DirectoryRecording[];
  eventKeywordFilter?: string;
  /** Files skipped in a MAT + DAT folder, with the expected sibling path. */
  missingCompanions?: { filePath: string; expectedPath: string }[];
  /** Standalone MAT files skipped before opening the collection. */
  matFailures?: { filePath: string; reason: string }[];
  /** Shared once, avoiding one full companion-file array per recording. */
  supportingFiles: File[];
}

export const DIRECTORY_BATCH_SIZE = 50;

/** Keep a batch in the same folder namespace for companion matching and event caching. */
export function directoryBatchPlan(plan: DirectoryImportPlan, batch: number): DirectoryImportPlan {
  const start = batch * DIRECTORY_BATCH_SIZE;
  if (start === 0 && plan.recordings.length <= DIRECTORY_BATCH_SIZE) return plan;
  return {
    ...plan,
    recordings: plan.recordings.slice(start, start + DIRECTORY_BATCH_SIZE),
    catalogRecordings: plan.catalogRecordings ?? plan.recordings,
    unfilteredRecordings: plan.unfilteredRecordings ?? plan.recordings,
  };
}

const recordingIndices = new WeakMap<readonly DirectoryRecording[], Map<string, number>>();

/** Resolve repeated navigation and review lookups without walking the catalog. */
export function directoryRecordingIndex(recordings: readonly DirectoryRecording[], id: string): number {
  let index = recordingIndices.get(recordings);
  if (!index) {
    const positions = new Map<string, number>();
    recordings.forEach((recording, position) => positions.set(recording.id, position));
    index = positions;
    recordingIndices.set(recordings, index);
  }
  return index.get(id) ?? -1;
}

export type DirectoryImportErrorCode =
  | "EMPTY_DIRECTORY"
  | "INVALID_PATH"
  | "DUPLICATE_PATH"
  | "MIXED_FORMATS"
  | "MISSING_PAIR"
  | "NO_RECORDINGS";

export class DirectoryImportError extends Error {
  readonly code: DirectoryImportErrorCode;
  readonly paths: string[];

  /** Initializes the instance from the supplied arguments. */
  constructor(code: DirectoryImportErrorCode, message: string, paths: string[] = []) {
    super(message);
    this.name = "DirectoryImportError";
    this.code = code;
    this.paths = paths;
  }
}

interface DirectoryFile {
  file: File;
  path: string;
  key: string;
  extension: string;
  stemKey: string;
}

const FORMAT_LABELS: Record<DirectoryImportFormat, string> = {
  edf: "EDF / EDF+",
  mat: "standalone MAT",
  "mat-dat": "paired MAT + DAT",
  neurotrace: "NeuroTrace",
};

// Non-selected waveform/project files are ignored, never attached as metadata.
// Unknown extensions remain available to the existing companion cataloguer.
const RECORDING_EXTENSIONS = new Set([
  "edf", "mat", "dat", "neurotrace", "bdf", "set", "nwb", "vhdr", "vmrk", "eeg", "fdt", "mefd",
]);
const NATURAL_PATH_ORDER = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Compares the paths. */
function comparePaths(a: DirectoryFile, b: DirectoryFile): number {
  return NATURAL_PATH_ORDER.compare(a.path, b.path)
    || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

/** Describes the paths. */
function describePaths(paths: string[]): string {
  const preview = paths.slice(0, 4).map((path) => `“${path}”`).join(", ");
  return paths.length > 4 ? `${preview}, and ${paths.length - 4} more` : preview;
}

/** Describes the file. */
function describeFile(file: File): DirectoryFile {
  const path = (file.webkitRelativePath || file.name).replaceAll("\\", "/");
  const segments = path.split("/");
  if (!path || segments.some((segment) => !segment || segment === "." || segment === "..") || /^[a-z]:/i.test(path)) {
    throw new DirectoryImportError("INVALID_PATH", `Invalid relative file path: “${path}”. Select the directory again.`, [path]);
  }
  const name = segments[segments.length - 1];
  const dot = name.lastIndexOf(".");
  const extension = dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
  const key = path.toLowerCase();
  return { file, path, key, extension, stemKey: dot < 0 ? key : key.slice(0, -(extension.length + 1)) };
}

/** Builds a directory entry from the selected primary and companion files. */
function recordingEntry(primary: DirectoryFile, files: File[]): DirectoryRecording {
  return {
    id: `directory:${primary.key}`,
    label: primary.path,
    primary: primary.file,
    files,
    relativePath: primary.path,
  };
}

/**
 * Discover every recording recursively from a browser directory selection.
 * MAT + DAT pairing requires the same relative folder and basename (ignoring
 * case); a similarly named file in another directory is never a substitute.
 * The chosen format filters out other recording families. Automatic detection
 * opts into rejecting mixed families so it cannot silently choose a subset.
 * Ambiguous selected paths fail before opening any source. Folder imports can
 * retain complete pairs and report every missing companion in the plan.
 */
export function planDirectoryImport(files: readonly File[], format: DirectoryImportFormat,
  options: { rejectOtherFormats?: boolean; skipIncompletePairs?: boolean } = {},
): DirectoryImportPlan {
  if (!files.length) {
    throw new DirectoryImportError("EMPTY_DIRECTORY", "The selected directory is empty. Choose a directory containing recordings.");
  }

  const allowed = new Set(format === "mat-dat" ? ["mat", "dat"] : [format]);
  const described = files.map(describeFile).sort(comparePaths);
  const incompatible = described.filter((entry) => RECORDING_EXTENSIONS.has(entry.extension) && !allowed.has(entry.extension));
  if (options.rejectOtherFormats && incompatible.length) {
    const paths = incompatible.map((entry) => entry.path);
    throw new DirectoryImportError(
      "MIXED_FORMATS",
      `This selection contains mixed recording formats: ${describePaths(paths)} do not match ${FORMAT_LABELS[format]}. Choose a recording type, then Folder to include only that type.`,
      paths,
    );
  }
  const entries = described.filter((entry) => allowed.has(entry.extension) || !RECORDING_EXTENSIONS.has(entry.extension));
  const byPath = new Map<string, DirectoryFile>();
  for (const entry of entries) {
    const previous = byPath.get(entry.key);
    if (previous) {
      throw new DirectoryImportError(
        "DUPLICATE_PATH",
        `Ambiguous duplicate paths: ${describePaths([previous.path, entry.path])}. File paths must be unique, ignoring case.`,
        [previous.path, entry.path],
      );
    }
    byPath.set(entry.key, entry);
  }

  const sources = entries.filter((entry) => allowed.has(entry.extension));
  if (!sources.length) {
    throw new DirectoryImportError("NO_RECORDINGS", `No ${FORMAT_LABELS[format]} ${format === "neurotrace" ? "projects" : "recordings"} were found in the selected directory.`);
  }

  let recordings: DirectoryRecording[] = [];
  const missingCompanions: NonNullable<DirectoryImportPlan["missingCompanions"]> = [];
  if (format === "mat-dat") {
    for (const entry of sources) {
      const partnerExtension = entry.extension === "dat" ? "mat" : "dat";
      const partner = byPath.get(`${entry.stemKey}.${partnerExtension}`);
      if (!partner) {
        missingCompanions.push({ filePath: entry.path, expectedPath: entry.path.slice(0, -entry.extension.length) + partnerExtension });
      } else if (entry.extension === "dat") {
        // DAT is the waveform source; MAT supplies only that source's metadata.
        recordings.push(recordingEntry(entry, [partner.file, entry.file]));
      }
    }
    if (missingCompanions.length && !options.skipIncompletePairs) {
      const paths = missingCompanions.map(({ filePath }) => filePath);
      throw new DirectoryImportError(
        "MISSING_PAIR",
        `Every MAT + DAT session needs one .mat and one .dat file with the same basename in the same folder (case-insensitive). Missing partners for ${describePaths(paths)}.`,
        paths,
      );
    }
  } else {
    recordings = sources.map((entry) => recordingEntry(entry, [entry.file]));
  }

  return {
    format,
    recordings,
    ...(missingCompanions.length ? { missingCompanions } : {}),
    supportingFiles: entries.filter((entry) => !allowed.has(entry.extension)).map((entry) => entry.file),
  };
}

const SHARED_DIRECTORY_METADATA = new Set([
  "dataset_description.json", "metadata.json", "recording.json", "session.json", "subject.json",
  "participants.tsv", "participants.json",
]);
const NAMED_SIDECAR_SUFFIXES = new Set(["events", "channels", "electrodes", "coordsystem", "eeg", "ieeg", "scans", "sessions"]);
const SINGLE_RECORDING_TABLES = new Set(["events.tsv", "channels.tsv", "electrodes.tsv"]);

/** Normalizes separators and case for directory comparisons. */
function normalizedDirectoryPath(path: string): string {
  return path.replaceAll("\\", "/").toLowerCase();
}

/** Returns the directory portion of a file path. */
function directoryOf(path: string): string {
  return normalizedDirectoryPath(path).replace(/[^/]*$/, "");
}

/** Splits a recording filename into the components used for companion matching. */
function nameParts(path: string): { name: string; stem: string; extension: string; suffix: string; prefix: string; entities: Map<string, string> } {
  const name = normalizedDirectoryPath(path).split("/").at(-1) ?? "";
  const dot = name.lastIndexOf(".");
  const stem = dot < 0 ? name : name.slice(0, dot);
  const extension = dot < 0 ? "" : name.slice(dot + 1);
  const tokens = stem.split("_");
  const suffix = tokens.at(-1) ?? "";
  const prefix = tokens.slice(0, -1).join("_");
  const entities = new Map<string, string>();
  // Unstructured prefixes (a_events, lab_a_events, etc.) are not BIDS
  // inheritance rules. They must match the recording's exact basename.
  for (const token of tokens.slice(0, -1)) {
    const entity = /^([a-z][a-z0-9]*)-([a-z0-9]+)$/.exec(token);
    if (!entity || entities.has(entity[1])) {
      entities.clear();
      break;
    }
    entities.set(entity[1], entity[2]);
  }
  return { name, stem, extension, suffix, prefix, entities };
}

type FolderRecordingNames = { stems: Map<string, string>; modalityBaseOwners: Map<string, string[]> };
const namesByFolder = new WeakMap<readonly DirectoryRecording[], Map<string, FolderRecordingNames>>();
const emptyRecordingNames: FolderRecordingNames = { stems: new Map(), modalityBaseOwners: new Map() };

/** Index name ownership once for the entire folder, including batches that are not yet open. */
function folderRecordingNames(recordings: readonly DirectoryRecording[], folder: string): FolderRecordingNames {
  let folders = namesByFolder.get(recordings);
  if (!folders) {
    folders = new Map();
    for (const entry of recordings) {
      const path = directoryOf(entry.relativePath);
      let names = folders.get(path);
      if (!names) {
        names = { stems: new Map(), modalityBaseOwners: new Map() };
        folders.set(path, names);
      }
      const stem = nameParts(entry.relativePath).stem;
      names.stems.set(stem, entry.id);
      const base = stem.replace(/_(?:eeg|ieeg)$/, "");
      const owners = names.modalityBaseOwners.get(base) ?? [];
      owners.push(entry.id);
      names.modalityBaseOwners.set(base, owners);
    }
    namesByFolder.set(recordings, folders);
  }
  return folders.get(folder) ?? emptyRecordingNames;
}

/**
 * Construct only the selected session's inputs on demand. Ancestor metadata
 * can be inherited; sibling/descendant companions can never be inherited.
 * Non-BIDS sidecars require an exact recording basename in the same folder.
 * BIDS sidecars require a strict subset of matching recording entities (an
 * absent entity is not a wildcard). Bare events/channels/electrodes tables
 * are ambiguous if their folder has multiple recordings, so they are omitted.
 * Omitted files remain in the catalog; no association or data is guessed.
 */
export function directoryRecordingFiles(plan: DirectoryImportPlan, recording: DirectoryRecording): File[] {
  // A project defines its own recording, companions, and review state. Nearby
  // files must never alter that saved content or supply a guessed recording.
  if (plan.format === "neurotrace") return [recording.primary];
  if (!plan.supportingFiles.length) return [...recording.files];
  const recordingFolder = directoryOf(recording.relativePath);
  const recordingName = nameParts(recording.relativePath);
  const { stems: sameFolderStems, modalityBaseOwners } = folderRecordingNames(plan.unfilteredRecordings ?? plan.recordings, recordingFolder);
  const companions = plan.supportingFiles.filter((file) => {
    const companionPath = file.webkitRelativePath || file.name;
    const companionFolder = directoryOf(companionPath);
    // Folders retain their trailing slash so day-1 cannot match day-10.
    if (!recordingFolder.startsWith(companionFolder)) return false;
    const sidecar = nameParts(companionPath);
    if (sidecar.extension !== "json" && sidecar.extension !== "tsv") return true;
    if (SHARED_DIRECTORY_METADATA.has(sidecar.name)) return true;
    if ((sidecar.suffix === "eeg" || sidecar.suffix === "ieeg")
      && (recordingName.suffix === "eeg" || recordingName.suffix === "ieeg")
      && sidecar.suffix !== recordingName.suffix) return false;

    const sameFolder = recordingFolder === companionFolder;
    if (sameFolder) {
      const exactOwner = sameFolderStems.get(sidecar.stem);
      if (exactOwner) return exactOwner === recording.id;
      if (NAMED_SIDECAR_SUFFIXES.has(sidecar.suffix) && sidecar.prefix) {
        const namedOwner = sameFolderStems.get(sidecar.prefix);
        if (namedOwner) return namedOwner === recording.id;
        const modalityOwners = modalityBaseOwners.get(sidecar.prefix) ?? [];
        if (!sidecar.entities.size && modalityOwners.length) {
          return modalityOwners.length === 1 && modalityOwners[0] === recording.id;
        }
      }
    }

    if (sidecar.entities.size) {
      return [...sidecar.entities].every(([key, value]) => recordingName.entities.get(key) === value)
        && (!(sidecar.suffix === "eeg" || sidecar.suffix === "ieeg") || sidecar.suffix === recordingName.suffix);
    }
    if (sidecar.name === "coordsystem.json") return true;
    if (sidecar.name === "eeg.json" || sidecar.name === "ieeg.json") return sidecar.stem === recordingName.suffix;
    if (SINGLE_RECORDING_TABLES.has(sidecar.name)) return sameFolder && sameFolderStems.size === 1;
    return false;
  });
  return [...recording.files, ...companions];
}
