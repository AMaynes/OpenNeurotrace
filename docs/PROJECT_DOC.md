# NeuroTrace technical reference

## Purpose and scope

NeuroTrace reads local EEG/iEEG recordings, displays time-bounded signal views, and stores reviewer annotations. It does not classify seizures from waveform samples or provide validated clinical diagnoses. Display operations never rewrite source files.

This reference describes the cleanup based on `83d566e468b7a9fbab6198ae1fcd738bc5845a0a`. [Cleanup evidence](#cleanup-verification) separates checks from remaining uncertainty. [Repo-Structure.md](../Repo-Structure.md) inventories authored modules; [type models](#declared-type-models) document declared fields, signatures, visibility, and dependencies.

## Platforms and versions

| Entry | Access or location | Version and source | Tested environment | Differences and status |
| --- | --- | --- | --- | --- |
| Local browser | `npm run build:pages`, then `npm run preview:local` | Package 0.1.0; cleanup based on commit above | Windows x64, Node 24.12.0, embedded Chromium, 1280×720; November 24–25, 2026 | Synthetic EDF flows captured; exact browser engine version not recorded; not mobile or accessibility certification |
| GitHub Pages | [Public viewer](https://amaynes.github.io/neurotrace-eeg-studio/) | `main`, built by [workflow](../.github/workflows/deploy-pages.yml) | Artifact built/tested locally | Static runtime; deployed commit mapping must be checked in Actions |
| vinext / Worker | `npm run build`; [adapter](../src/infrastructure/cloudflare/index.ts) | Same manifest/lockfile | Build checked on Windows | Retained delivery path; live Cloudflare bindings/deployment untested |
| macOS launcher | [Launch NeuroTrace.command](../Launch%20NeuroTrace.command) | Repository script | Not executed on this Windows host | Opens the static browser app; no separate native viewer |
| Source repository | [GitHub](https://github.com/AMaynes/neurotrace-eeg-studio) | Baseline commit above; package version is not a deployment identifier | Node 24.12.0 locally; CI declares Node 22.13.0 on Ubuntu | Declared minimum Node 22.13; Linux/macOS runtime parity not checked here |

No mobile application is implemented in this repository. Narrow-screen layouts, mobile gestures, and browser-specific file APIs need separate verification.

## Dependencies

The [manifest](../config/package.json) and [lockfile](../config/package-lock.json) are authoritative for declared and resolved versions. No library versions changed in cleanup. The static viewer requires no credentials or environment variables. The optional Worker adapter refers to `ASSETS`, `DB`, and `IMAGES`; [hosting metadata](../.openai/hosting.json) currently enables neither D1 nor R2.

| Dependency | Declared / locked version | Role and boundary |
| --- | --- | --- |
| drizzle-orm | 0.45.2 | Optional D1 adapter; src/infrastructure/d1/index.ts |
| h5wasm | 0.10.3 | HDF5 dataset worker; src/infrastructure/recordings/matlab/mat73-worker.ts |
| next | 16.2.6 | Compatible app framework; src/app/layout.tsx |
| react | 19.2.6 | Runtime UI; src/features/workspace/workspace.tsx |
| react-dom | 19.2.6 | Browser mount; src/app/pages-client.tsx |
| @cloudflare/vite-plugin | 1.37.1 | Optional Worker build adapter |
| @tailwindcss/postcss | 4.2.1 | CSS build integration; config/postcss.config.mjs |
| @types/node | 22.19.19 | Compile-time Node declarations |
| @types/react | 19.2.14 | Compile-time React declarations |
| @types/react-dom | 19.2.3 | Compile-time DOM renderer declarations |
| @vitejs/plugin-react | 6.0.2 | Static React compilation; config/vite.pages.config.ts |
| @vitejs/plugin-rsc | 0.5.26 | Retained server-component build |
| drizzle-kit | 0.31.10 | Optional schema generation; config/drizzle.config.ts |
| eslint | 9.39.4 | Source lint; config/eslint.config.mjs |
| eslint-config-next | 16.2.6 | React/Next lint rules |
| react-server-dom-webpack | 19.2.6 | Retained server-component transport |
| tailwindcss | 4.2.1 | Style compilation; src/app/globals.css |
| typescript | 5.9.3 | Type checks, test harnesses, source inventories |
| vinext | 0.0.50 | Retained app/Worker build; config/vite.config.ts |
| vite | 8.0.13 | Static build/preview; config/vite.pages.config.ts |
| wrangler | 4.92.0 | Cloudflare tooling; live bindings untested |
| Node / npm | Node ≥22.13; npm unpinned | Build/test host; local and CI versions in platform table |
| Browser APIs | Browser-defined | File/Blob, Workers, Canvas, streams, localStorage, IndexedDB, performance observers; availability varies |
| GitHub Actions / Pages | Versions pinned in workflow | Static hosting; no application recording-upload service |

Runtime dependencies are the manifest’s `dependencies`; tools and type declarations are `devDependencies`. Transitive versions remain in the lockfile. Required installation and commands are linked below; no service credentials are required by the static app.


## Setup and commands

See [README: Run and check](../README.md#run-and-check). `npm run check` is the publication gate. Keep source recordings and temporary investigation output outside tracked fixtures. Generated builds are not hand-edited.

## General usage

1. Open Load a recording, choose Files or Folder, inspect the preview, and confirm.
2. Use Info → Folder/File for source details and Info → Window/Performance for the current view and resources.
3. Navigate with the full-session bar, timestamp field, window controls, pointer gestures, or playback. Directory arrows navigate neighboring recordings.
4. Use Viewing Tools for montage, grouping, gain, clamping, filters, and spectrum.
5. Use Labels for session/context/event marks and review. Save creates portable exports; browser recovery is separate.
6. Settings contains preferences and review locks; Help opens task-based tutorials.

## UI and UX

Screenshots below are literal local-browser captures using a synthetic EDF, not the supplied patient file. [Before/after pairs](#visual-comparison) preserve the comparison. Baseline captures are November 24, 2026; post-cleanup captures are November 25, 2026, at 1280×720.

![Empty workspace and Info subtabs](screenshots/browser/after-empty.jpg)

Empty workspace and Info subtabs.

![Import selection before confirmation](screenshots/browser/after-import.jpg)

Import selection before confirmation.

![Synthetic EDF successfully loaded](screenshots/browser/after-recording.jpg)

Synthetic EDF successfully loaded.

![Viewing Tools beside the recording](screenshots/browser/after-tools.jpg)

Viewing Tools beside the recording.

![Filter dialog with the current montage](screenshots/browser/after-filters.jpg)

Filter dialog with the current montage.

![Wavelet display using raw synthetic samples](screenshots/browser/after-spectrogram.jpg)

Wavelet display using raw synthetic samples.

![Settings dialog](screenshots/browser/after-settings.jpg)

Settings dialog.

![Save prompt before any download](screenshots/browser/after-save.jpg)

Save prompt before any download.

All product screens remain on `/`. File selection leads to a confirmation preview; errors leave the current review available. Dialogs retain their roles and modal semantics. Shortcuts respect focus areas and native text editing; conflicts are reported. Tutorial guidance stays inside active modal focus scope. Source/harness checks cover those contracts, but a screen-reader audit, mobile interactions, every loading/error state, and all lessons in a real browser remain unverified.

## Software pipeline

```mermaid
flowchart TD
  Selection[Local Files or Folder] --> Plan[classifyRecordingSelection / planDirectoryImport]
  Plan --> Import[Home.importFiles]
  Import --> Source[EDFSource / RawDatSource / MatSource / Mat73Source]
  Import --> Labels[Source labels and matched BIDS companions]
  Source --> Read[Bounded reader or retained MAT v5 matrix]
  Read --> Display[buildRecordingDisplayWindow]
  Display --> Processing[FIR / optional filters / buildMontage]
  Processing --> Cache[Source-and-settings-scoped sample and summary caches]
  Cache --> Canvas[Peak-preserving waveform and canvas]
  Source --> Spectrum[Raw group / full-window wavelet worker]
  Source --> Overview[Background full-session overview]
  Labels --> Review[Reviewer annotations]
  Review --> Recovery[Browser recovery storage]
  Review --> Save[CSV and workspace JSON]
  Read --> Failure[Cancellation or read error]
  Failure --> Retain[Retain compatible published overlap]
```

Raw reads, prepared waveform samples, navigator overviews, and raw-input wavelets have distinct contracts. Obsolete workers cannot publish into a new source/settings request. Annotation geometry remains in recording seconds; display offsets do not alter exported times.

## Architecture and class/object model

[Complete source-derived models](#declared-type-models) cover application, UI-state, worker protocol, storage, diagnostics, and optional hosting types. Actual classes are distinguished from interfaces and type aliases. Module-level functions are indexed by owner in [Repo-Structure.md](../Repo-Structure.md), rather than depicted as invented service classes.

[The workspace coordinator](../src/features/workspace/workspace.tsx) owns shared session, annotation, import, and view state. [The waveform hook](../src/features/waveform/use-waveform-canvas.ts) measures and paints prepared samples. [The spectrogram hook](../src/features/spectrogram/use-workspace-spectrogram.ts) plans and cancels raw-source analysis, and [the panel](../src/features/spectrogram/spectrogram-panel.tsx) handles the raster and its controls. [Recording information](../src/features/workspace/recording-info-panels.tsx) and [Session Map](../src/features/annotations/session-map.tsx) render the state passed to them.

```mermaid
classDiagram
  class SignalSource {
    <<interface>>
    +RecordingMeta meta
    +getWindow(startSec, durationSec, channelIndices, options) Promise~WindowData~
  }
  class EDFSource
  class RawDatSource
  class MatSource
  class Mat73Source
  class DemoSource
  class Mat73WorkerClient
  class RecordingMeta
  class WindowData
  class EnvelopeWindowData
  SignalSource <|.. EDFSource
  SignalSource <|.. RawDatSource
  SignalSource <|.. MatSource
  SignalSource <|.. Mat73Source
  SignalSource <|.. DemoSource
  SignalSource --> "1" RecordingMeta : exposes
  SignalSource ..> WindowData : resolves
  EnvelopeWindowData --|> WindowData
  Mat73Source *-- "1" Mat73WorkerClient : owns
```

This overview omits member detail; [recording models](#declared-type-models) include exact declarations and optional methods. File/Blob, Worker, React, Canvas, and storage are external browser/library boundaries.

```mermaid
flowchart LR
  Home[Home active session] --> Source[sourceRef.current: EDFSource]
  Home --> Display[display: DisplayWindow]
  Source --> File[sourceBlob: local File]
  Display --> Arrays[data / envelopes: prepared arrays]
  Home --> Collector[performanceDiagnostics: PerformanceDiagnosticsCollector]
  Collector --> Panel[ResourceUsagePanel: sampled snapshots]
```

Illustrative object snapshot with one synthetic EDF open; source names come from [page](../src/features/workspace/workspace.tsx), [eeg-core](../src/infrastructure/recordings/eeg-core.ts), and [resource panel](../src/features/workspace/resource-usage-panel.tsx). It does not assert a particular runtime allocation count.

## Feature index

| Feature | Contract | Source / verification |
| --- | --- | --- |
| File/folder/drop selection, format enforcement, DAT mapping | [Recording ingestion](#recording-ingestion) | [Selection](../src/features/recordings/import-selection.ts), [tests](../tests/directory/import-selection.test.mjs) |
| EDF/MAT/HDF5/DAT reads, units, BIDS companions | [Source contracts](#source-contracts) | [Core](../src/infrastructure/recordings/eeg-core.ts), [integrity tests](../tests/recordings/eeg-integrity.test.mjs), [BIDS tests](../tests/recordings/bids-companions.test.mjs) |
| Directory tabs, navigation, keyword indexing, review locks/resume | [Recording ingestion](#recording-ingestion) | [Directory](../src/features/directory/directory-sessions.tsx), [index](../src/features/directory/directory-event-index.ts), [workflow tests](../tests/directory/directory-workflow.test.mjs) |
| Annotations, queue, source labels, dictionaries, acceptance, session map | [Review and export](#review-and-export) | [Labels](../src/features/annotations/recording-labels.ts), [tests](../tests/annotations/recording-labels.test.mjs), [save flow](../tests/annotations/review-save-flow.test.mjs) |
| CSV/JSON, archive compatibility, autosave/recovery | [Privacy and local state](#privacy-and-local-state), [review/export](#review-and-export) | [Workspace](../src/infrastructure/storage/review-workspace.ts), [CSV](../src/features/annotations/matlab-annotations-csv.ts), [round trips](../tests/annotations/recovery-roundtrip.test.mjs) |
| Time/window units, cursor, playback, gestures, selection, history | [Loading and navigation](#loading-memory-panning-and-zooming) | [Window units](../src/features/waveform/window-amount.ts), [playback](../src/features/waveform/playback.ts), [selection tests](../tests/waveform/channel-selection.test.mjs) |
| Montage, grouping, gain, centering, clamp/overlap | [Montages](#montages), [rendering](#wide-window-resampling-and-trace-rendering) | [Montage pairs](../src/features/waveform/bipolar-montage.ts), [layout](../src/features/waveform/channel-layout.ts), [stability tests](../tests/waveform/montage-render-stability.test.mjs) |
| FIR, optional filtering, decimation, sample timing | [Numerical contracts](#numerical-contracts), [filters](#filters) | [FIR](../src/features/waveform/matlab-display-processing.ts), [independent tests](../tests/waveform/matlab-display-processing.test.mjs) |
| Spectrogram, raw-group averaging, full-window tiles, frequency/color controls | [Loading and navigation](#loading-memory-panning-and-zooming), [numerical contracts](#numerical-contracts) | [Wavelets](../src/features/spectrogram/matlab-spectrogram.ts), [full window](../src/features/spectrogram/full-window-spectrogram.ts), [DFT tests](../tests/spectrogram/matlab-spectrogram.test.mjs) |
| Byte/read/decode measurements, frame cadence, estimated allocations | [Diagnostics](#diagnostics) | [Collector](../src/shared/diagnostics/performance-diagnostics.ts), [tests](../tests/diagnostics/performance-diagnostics.test.mjs) |
| Info subtabs, toolbar, settings, remappable shortcuts, tutorials | [Workspace and tutorials](#workspace-and-tutorials), [navigation](#loading-memory-panning-and-zooming) | [Layout](../src/features/workspace/workspace-layout.ts), [shortcuts](../src/features/workspace/shortcuts.ts), [tutorial tests](../tests/tutorials/tutorials.test.mjs) |
| Static deployment, local launcher, retained Worker adapter | [Operations](#operations-and-known-limitations) | [Workflow](../.github/workflows/deploy-pages.yml), [release tests](../tests/workspace/pages-release.test.mjs) |

## Features

### Source contracts

`SignalSource.getWindow` accepts finite seconds, a nonnegative duration, and unique in-range channel indices. It returns channel-major samples, per-channel rates, first-sample times, indices, labels, and units. Reads are bounded to recording duration; cancellation is checked between bounded operations. Invalid requests retain coded `SignalFileError` failures. Truncation is not valid zero data.

EDF/DAT/HDF5 stay file-backed. MAT v5 retains its decoded matrix, so import memory scales with the complete selected signal. EDF+ events are read from annotation-only ranges separately from samples. MAT + DAT uses metadata mapping; uncalibrated values remain counts. Supported HDF5 reads require a two-dimensional numeric dataset; arbitrary event schemas are not guessed.

For nondegenerate EDF calibration, [edfOutputChannel](../src/infrastructure/recordings/file-window.ts) maps signed digital sample $d$ to physical units:

$$
x=d\frac{p_{\max}-p_{\min}}{d_{\max}-d_{\min}}+p_{\min}-d_{\min}\frac{p_{\max}-p_{\min}}{d_{\max}-d_{\min}}.
$$

Header extrema define the scale and offset; voltage-unit conversion is separate. Degenerate spans follow the preserved decoder fallback rather than a guessed calibration. [File-worker](../tests/recordings/file-window-worker.test.mjs), [MAT parser](../tests/recordings/mat-parser-compatibility.test.mjs), and [HDF5](../tests/recordings/mat73.test.mjs) tests cover decoding boundaries; these are not a MATLAB-runtime comparison on protected data.

### Recording ingestion

- **Recording selection:** Click **Load a recording**, then choose **Files** or **Folder**. Format detection is automatic when no format is selected. Choose **MAT** for standalone waveforms or **MAT + DAT** for recordings with a separate signal file. For MAT + DAT, use the same name before the extension (case-insensitive). Choose both files together or add the matching file in the same loader. If DAT mapping is already open, use **Choose matching MAT** to supply the metadata. Folder includes subfolders automatically and pairs siblings only. Confirm the detected files to open a recording. Confirming a folder or multi-file collection opens its first recording and keeps the others available from the directory header.
- **Drag and drop:** The homepage and workspace accept individual files, including multiple recordings or a MAT + DAT pair. Drop a folder inside **Load a recording** to preview it. Additional companion files can be dropped onto an active workspace without replacing its waveform.
- **Full-directory session loading:** The loader filters folders by your selected recording format (or auto-detects a collection when no format was explicitly chosen), previews matching sessions, then offers **Load N sessions**. Folder selection and folder drops include subfolders; sessions are listed in natural path order. Use the **Directory** button beside the session tabs to open or resume any entry. The paginated list retains local file references and a small event-label index, not decoded waveforms or recording hashes. Each selected recording opens in its own tab after its format and metadata are read; A complete MAT + DAT pair opens using its metadata. NeuroTrace prompts for layout details if it cannot determine the mapping. Selecting a new directory replaces the list, not open tabs; clearing the list never deletes files. Use **Add filters** and **Load matching sessions** to open only recordings with matching event-label keywords. After loading, choose **Open Loaded Folder** in **Info → Folder/File**, then **Change folder filters**. Select presets under **Common keywords** or enter your own terms, then click **Apply to folder** or press **Enter** in the keyword field. No matches produces an empty list; clearing the keywords or choosing **Remove filters** restores all recordings. The file-reference list lasts for the current browser session and must be selected again after a reload.
  - **Next event:** Open **Labels → Window / Instance**. Enter comma-separated keywords in the Instance Queue search and use the right arrow to move to the next match. With **Continue events across sessions** enabled beside search, the queue can open a later recording and pin its earliest matching event. Whole-session labels have no event time.
  - **Filter by event label:** Use **Common keywords** in the loader or the loaded folder to add or remove presets such as Seizure / Sz / Seiz, Spikes / sharp waves, Artifact, and Stimulation. The presets share the Instance Queue’s keyword list. Matching is case-insensitive literal text: commas mean **any** keyword, and spaces remain a phrase (for example, `seizure, EEG onset`). This searches existing event-label text, not filenames, and does not classify signals or infer diagnoses. **Remove filters** restores the list. Applied folder filters also determine the eligible directory navigation list; queue queries remain a separate selection.
  - **Background label checks:** While the list is open, a local worker checks EDF+ annotations, known Level-5 MAT `sessionInfo.sFile.events` metadata (including MAT + DAT companions), matching events TSVs, and saved project labels. DAT samples are never read for this search. Uncompressed MAT waveform payloads are skipped; compressed containers must be streamed through, so their first check can take longer. Closing the list or starting an import stops the scan; reopening reuses completed checks. Progress, incomplete checks, **Include unchecked / partially checked sessions**, and **Retry** prevent unreadable files from looking like confirmed non-matches. Unsupported MAT formats (including v7.3/HDF5 event metadata), malformed data, or safety-limit failures remain explicitly incomplete. Search does not verify recordings or alter review state; cached labels/query are memory-only and reset when a directory is selected again or the page reloads.
  - **Format-filtered folders:** Mixed folders are allowed. Choosing **EDF / EDF+**, **MAT**, **MAT + DAT**, or **NeuroTrace** includes only that type; other recording types are ignored, not attached as metadata. No matching files produces an explicit message rather than opening another format. Automatic detection without a chosen folder format still rejects mixed collections instead of guessing. Duplicate case-insensitive paths remain errors. MAT + DAT pairs must have matching basenames in the same folder. Loading a folder keeps every complete pair and reports each skipped file with its expected companion in the loader and in Directory sessions. A folder with zero complete pairs shows the report without a load action. Explicit loose-file selections still require complete pairs. Standalone **MAT** checks both Files and Folder selections for embedded signal matrices. It lists metadata-only MAT files by name, skips them, and keeps every detected standalone recording. Selections with no embedded signals show the report without a load action. JSON/TSV and other non-recording companions are allowed. When a recording opens, its contents are checked against the collection format. Unreadable or mismatched entries show a retryable error. Projects use their saved contents, not nearby companion files. Projects opened from a collection must include their recording; for a reference-only project, open its original recording first and then open the project through Files.
  - **Resume:** Select your saved CSV or JSON through **Load → Files**, then select the original recording files or folder and confirm. CSV restores labels and recording references; JSON also restores settings, dictionaries, cursor, and the exact visible window. Browser autosaves resume silently when the same folder and reviewer ID are selected again.
  - **Session isolation:** A recording receives only matching companions in its own folder or ancestor folders, never a sibling session's files. Per-recording sidecars require compatible filenames; ambiguous non-BIDS sidecars are not automatically attached. Distinct directory paths keep separate tabs and path-scoped local recovery even when source bytes are identical. Single-file imports have separate file-metadata recovery keys; open a recording individually to access review state saved through that workflow. Renaming/moving a directory changes its path-scoped recovery key, so export important review state first.
- **Custom definitions:** Dictionaries, word lists, equations, filtering methods, label definitions, and channel groupings can be dropped alongside recording files. They remain inert local data; NeuroTrace does not execute imported text or code.
- **EDF and EDF+:** Header metadata is parsed first and the recording opens for review without a full-file checksum. EDF+ labels load separately from annotation ranges, including non-seizure markers. Signal data is read from the local `File` in bounded windows; the full-session overview builds separately in a worker. Neither task locks editing or CSV export.
- **MATLAB v5:** The largest viable numeric signal matrix is decoded in memory. Compressed elements are supported.
- **MATLAB v7.3/HDF5:** The largest viable two-dimensional numeric dataset stays file-backed and is read through bounded worker slices. Scalar `Fs`/sample-rate datasets and MATLAB cell-array channel labels are applied when present.
- **Legacy MAT + DAT:** The MAT companion supplies recoverable session metadata while the signed-int16 little-endian DAT remains file-backed. With no verified calibration, samples stay in raw ADC counts and use the MATLAB reviewer’s 15,000-count channel spacing; an optional confirmed µV/count value enables calibrated display units.
  - Legacy `sessionInfo` metadata is distinguished from standalone MAT waveforms before matrix selection. Local MAT/DAT companions match by case-insensitive basename, preferring the same selected folder; stale acquisition paths inside the MAT are ignored. The pair can be selected together or added separately. Missing companions and inconsistent metadata receive specific errors, while unrelated new recordings do not inherit pending files.
  - NeuroTrace reads `sessionInfo.sFile.header.sample_rate`, `sessionInfo.sFile.header.num_channels`, and ordered names from `sessionInfo.ChannelMat.Channel.Name` in a Level-5 MAT companion. Names can also be pasted one per line (plain text or MATLAB `{'contact'}` rows); a supplied list must match the channel count. Without names, numbered channels are used.
  - The reader follows FMAToolbox `LoadBinary.m`'s no-header, sample-major channel interleave for `int16`, with little-endian decoding (the native format on the PI's Windows platform). It does not infer the rate/count from the script's 20 kHz / one-channel defaults. The preview reports complete frames, duration, and any ignored trailing bytes; divisibility alone cannot prove the mapping is correct. The low-level reader may include boundary samples, but the default MATLAB display preparation selects exactly `floor(start * Fs)` and `floor(duration * Fs)` before filtering. No calibration is inferred from `int16`.

BrainVision, EEGLAB, BDF, NWB, and MEF3 files are catalogued when present but are not yet waveform sources.

### Review and export

The workspace provides stacked traces, recorded/average/bipolar montages, display-only filters, a MATLAB-derived Gabor spectrogram with corrected frequency placement and a Nyquist-limited axis, exact-time labels, group selection and movement, interval handles, provenance, confidence, local draft recovery, undo/redo, an instance queue, and a layered session map. Channel groups are on by default. Open **Viewing Tools** and use **Ungroup** to see a flat list. Click the long **Channels** bar on the left edge of the channel names to enable or disable individual channels and whole groups. Space above, between, and below the channel blocks is equal, regardless of group size; channels within each group keep compact, equal spacing. Grouping uses electrode-name prefixes, not inferred physical coordinates. Clamped mode keeps each continuous trace inside its row and uses an overflow-severity line in the recording's own units; Overlap mode permits conventional cross-row excursions.

Seizure source events open in a 20-second event-relative viewport centered on time zero. The review bar supports onset/offset marking, reviewer initials, optional confidence 1–3 (`NA` when unrated), per-event ictal-channel notes, Accept-and-advance, and auditable Skip decisions. Legacy MAT + DAT imports apply the MATLAB seizure-event keywords. Use **Edit DAT mapping** during file selection to customize the layout or preselect candidate events. Only that legacy event-review workflow requires at least 100 channels; waveform loading has no 100-channel cap and retains every mapped channel. Because browsers do not reveal absolute local file paths, the import confirmation includes editable patient/path fields for MATLAB-compatible resume and export keys.

#### Reviewer workspace

- Select **Load → Folder** and optionally enter your reviewer ID. With the same ID, reopening the folder automatically resumes its browser autosave. Changes save after a short pause (650 ms), every five seconds during playback, and when leaving the page. **Close folder** also saves progress locally.
- **Save** asks for your reviewing signature and automatically downloads exactly two files: `reviewer-R017_review-004_annotations.csv` and `reviewer-R017_review-004_workspace.json`, for example. CSV retains all labels from opened recordings, provenance (`label_source`: `detected`, `reviewer`, or `legacy`), source paths, and references for every recording, even if there are no labels. JSON retains the full review, exact position, settings, dictionaries, aliases, and descriptions. Browser autosave stays in the background; portable copies use Save.
- **Blind review** locks earlier recordings in that pass and keeps saved annotations scoped to the reviewer. The app asks before reopening a recording you already reviewed. Use filesystem permissions if reviewers need to be prevented from opening each other's exports outside the app.
- **Edit label library** under **Labels → Create** edits display aliases and descriptions while retaining the original label. Create dictionary labels with a name, code word, and description. Click **+** beside a label in the palette to add its shortcut to the main toolbar.

#### Automatic recording-label discovery

Opening a recording automatically previews its existing event labels during loading and reconciles them with saved review state, with no extra label file or import button. These are recording-supplied labels, not a new signal detector: their presence alone does not establish whether a machine or a person created them.

- **MAT + DAT:** Reads every occurrence in Level-5 `sessionInfo.sFile.events`, not just seizure keywords or the first timestamp. The known schema uses `label` and `times` in seconds: `1×N` point markers or `2×N` start/end columns. Optional per-occurrence `channels` and `notes` are retained. Standalone Level-5 MAT waveforms with this same embedded structure are supported too. Unrelated variables and unknown schemas are not guessed; this does not add v7.3 event-metadata decoding.
  - Already-parsed MAT labels, event-table sidecars, display as soon as the recording opens. They do not wait for the waveform, full DAT scan, or companion MAT hash. Local recovery and saved JSON retain authority over edits and deletions. No companion MAT hash or DAT verification pass is performed.
- **EDF+:** Imports all valid annotation text and durations from annotation-only reads, including non-seizure markers.
- **Review:** Labels appear in the timeline, session map, and left **Instance Queue**. Search by label text, `imported`, or status; navigation follows the search, and the queue initially renders 100 matches. Open an annotation to see its original source text, timing, channels, and notes. New imports stay unreviewed (`suggestion`), with no inferred clinical category or confidence. **Filter labels**, beside the show/hide-labels control, lets you search label types and uncheck the ones to hide. Imported file-label names are individually selectable. The filter applies to the waveform, timelines, session labels, session map, nearby-label readouts, and queue navigation across the open workspace. Enter comma-separated keywords under **Only show labels matching** to display only matching types. **Show all types** clears both filters. Saved annotations, review decisions, and exports retain every label.
- **Safety and persistence:** Invalid timing, unmapped epochs, and ambiguous channel references produce source warnings. Out-of-file markers are skipped; intervals crossing the end are clipped for display while preserving original timing. Local recovery and saved review JSON retains edits, provenance, and completed-import state, avoiding duplicates and respecting deletions. JSONL exports retain unreviewed labels; the events TSV remains committed-only.

The separate MATLAB-style seizure-review selector still uses the original first occurrence and stable candidate IDs, so prior review decisions remain compatible. Its keyword selection and 100-channel requirement do **not** filter automatic recording-label import.

Exports are ZIP bundles containing BIDS-style events/channels tables, recording metadata, full annotation provenance, deterministic forecasting windows, an ontology, a dataset manifest, and a decision-only `matlab_compatibility.csv` when the source has one sampling rate. For accepted reviews from mixed-rate sources, that CSV is omitted with an explanation; the full review and per-channel timing remain in the other bundle files. Raw EEG bytes are never included in the export.

**Save → Download CSV + JSON** includes detected and reviewer-added labels, drafts, confidence, status, original source metadata, and recording references. CSV metadata rows retain recordings with no labels. This is the app’s all-labels format; legacy MATLAB annotation CSV parsing remains available internally for source-event compatibility.

Select the saved CSV or JSON through **Load → Files**, then select the original recordings and confirm. CSV alone restores labels and identifies the recordings; JSON adds exact view state and settings. Browser file permissions require selecting the source files again. Absolute paths are stored when a host or supplied MAT/DAT metadata exposes them; otherwise the CSV contains filenames or relative paths. `.neurotrace` imports are no longer offered. Raw EEG is not copied into either save file.

### Privacy and local state

Recording bytes are processed in the browser and are not uploaded by the application. The active `File` reference and decoded signal windows remain on the user’s device.

Annotation drafts, event candidates, and reviewer initials are persisted in browser-local storage under a source-derived identifier. Recording type is detected from BIDS metadata, channel types, and channel labels rather than saved as reviewer input. These records may contain sensitive notes even though they do not contain raw EEG. Clearing the site’s browser storage removes that recovery state; exported bundles are ordinary local files managed by the user.

GitHub Pages receives normal requests for the application’s static HTML, JavaScript, CSS, and image assets. Hospital use still requires the institution’s security, privacy, governance, deployment, and validation process.

### Workspace and tutorials

The workspace uses one left sidebar with **Info**, **Viewing Tools**, and **Labels** tabs. Info has **Folder/File** and **Window/Performance** subtabs. Labels has **Session**, **Window / Instance**, and **Create** sections. Folder/File splits **Folder info** above **File info**. Window/Performance splits **Window info** above **Performance & loading info**. Both Info subtabs use compact rows and content-sized panes to fit without scrolling; hover long values and performance metrics for complete details. Viewing Tools holds montage, filters, grouping, gain, clamping, and spectrogram. The toolbar keeps playback, timestamp, window, and box zoom; use **+** to add toolbar copies of optional tools, which remain available in Viewing Tools. Toolbar choices and sidebar position are remembered locally and included in workspace JSON. Click the **≡** button above the channel names to fit all enabled channels with tighter spacing. Click it again to restore the previous spacing, vertical zoom, and scroll position. The button stays visible while the channels scroll. The long **Channels** bar to their left opens the enable/disable dialog; drag a group separator to change all group gaps uniformly. Save, upload, help, and settings sit at the bottom-right.

The bottom-right `?` opens a tutorial hub with seven topic tabs and 21 task-based lessons. Steps advance automatically when their action is completed; reading-only steps wait for Next, and Back/Next remain available throughout. A slow pulsing outline highlights the target (steady when reduced motion is preferred). “Do it for me” can open tools, navigate, adjust the view, or select an example time window; it never chooses files, places or accepts review marks, restores reviews, or writes a CSV. Each button explains its action. Drag the walkthrough’s top bar to move it aside; it keeps your preferred position unless that covers the highlighted target. The guide moves clear of the target, including inside dialogs, or covers the smallest possible area when space is tight. ↺ restores automatic placement. The spectrogram’s `?` opens the same hub on its Spectrogram tab. Completed walkthroughs are tracked for the current app visit. New walkthroughs cover folder resume from saved CSVs, accepted source-event reviews, exact timestamp jumps, centered playback and buffering, MAT/EDF channel grouping, filtering displayed label types, and older browser-review recovery. File selection, review marks, acceptance, restoration, and disk saves remain your choices.

NeuroTrace runs locally in the browser. It does not upload the recording, and display filters or montages never rewrite the source file.

### Loading, memory, panning, and zooming

The **Jump to hh:mm:ss** bar beside the Window control accepts time from the recording start as `hh:mm:ss`, `mm:ss`, or seconds, including decimals (for example, `00:01:30.5` or `90.5`). Press **Enter** to pause playback and center the view on that time. Times outside the recording are rejected.

**Window: [amount] sec** sets the visible duration. Clicking the amount selects it. Type a replacement and press **Enter** or leave the field to apply it. Clicking the unit converts the amount while preserving the exact duration: 10 minutes displays as 0.2 hours and still covers 10 minutes. Any pending edit is applied in its original unit before conversion. Amounts display to one decimal and are limited to **999.9** in the selected unit; cycling skips units that would show zero or exceed that limit. The applied duration stays within the recording and its minimum displayable window. Restored or zoomed windows automatically display in a unit that fits.

Double-click the waveform to return to the view before the last box zoom. Manual label placement prompts for a confidence percentage. Zooms share the annotation undo/redo chain: **Ctrl/Cmd+Z** undoes the latest edit or zoom, and **Ctrl/Cmd+Shift+Z** redoes it. This includes time-window changes, pinch/keyboard zoom, waveform and spectrogram box zoom (both axes together), frequency range changes, gain, and channel-layout resets. A continuous pinch is one history step. Each session keeps its own history; typing in a text field retains native text undo.

**Controls** lists every application keyboard shortcut, grouped by focus area. Search, click a binding to replace it, use **+ Add** for alternatives, or **×** to disable one. Conflicts in overlapping focus areas are blocked. Preferences persist locally and with workspace saves; existing letter bindings migrate automatically. Key hints and tutorial instructions follow remaps. Tab, native text editing, and pointer gestures remain standard and are documented separately. A non-Ctrl/Cmd undo binding also cancels a pending ictal onset before undoing history.

- The app reads the recording header first, so review can begin without a full-file verification pass.
- EDF, DAT, and MATLAB v7.3 stay file-backed. Only the current time window, selected channels, and a small read-ahead area are decoded into RAM. MATLAB v5 is the exception: its full signal matrix is kept in RAM.
- File-backed reads and signal processing run in background workers. MATLAB v5 overviews scan the already-decoded matrix in short, cancellable work slices without copying the entire requested window. If the view changes, old work is canceled.
- Live waveforms retain 48 MiB of exact recording-aligned blocks and 128 MiB of coarse summaries, plus at most four/48 MiB completed windows. Blocks outside nearby views are evicted as those budgets fill. The separate whole-recording navigator cache remains 64 MiB. MATLAB v5 retains its decoded source matrix.
- The Full session navigator uses a compact raw-source index, built independently of review without hashing. It is separate from the processed waveform cache; raw overview data never substitutes for a filtered or derived waveform.
- The live waveform prepares recording-aligned blocks. FIR phase, sample timestamps, and custom-filter padding belong to fixed source blocks, not the moving viewport. Factor-two FIR edges are anchored to the true file boundaries. Only missing blocks are read and processed when panning; overlap retains the same samples, extrema, gaps, and vertical reference.
- Cached islands appear together before missing blocks load, including when new data is needed on their left. Published overlap stays visible through partial loads and read failures. Cache entries are isolated by source, channel selection, montage, sample grid, and filters; changed settings cannot reuse incompatible results.

The legacy loaded-window reference helper is still available for MATLAB equation comparisons. Its benchmark (`node --experimental-strip-types tests/benchmarks/benchmark-matlab-display.mjs`) measures that reference helper, not the live recording-aligned cache. Live panning integrity is covered by [tests/waveform/recording-display-window.test.mjs](../tests/waveform/recording-display-window.test.mjs), [tests/waveform/display-overlap.test.mjs](../tests/waveform/display-overlap.test.mjs), and the real publication-effect tests.


- The spectrogram analyzes the focused channel's complete raw electrode group in source order, including hidden contacts; ungrouped channels are analyzed individually. It does not average the displayed montage or all enabled channels. It covers the full visible window, not the MATLAB viewer's former ±15-second crop. Clicking the waveform chooses the pre-click baseline anchor without limiting coverage. Short views (up to 65,536 samples, reduced for very large groups) use the exact full-window transform. Longer views use a labeled **full-window wavelet overview**: bounded power-of-two tiles with up to 8 seconds of circular context per side, halos discarded, and at most 2,048 time cells averaging log-power. This is not bit-identical to a single full-length circular FFT, especially near Nyquist. One sample-weighted pre-click baseline is shared across all tiles; tiles are never normalized independently. Color limits for overviews use their displayed time-cell Z-scores. Missing-data tiles stay blank. One terminable computation worker and one reusable source reader keep the UI responsive, show progress, and cancel obsolete work. Raw tile input is bounded to 32 MiB; transform/output limits remain enforced.
- Spectrograms implement the supplied `awt_freqlist` Gabor-5 equations with an exact-length circular transform. They retain the reference's log-spaced frequency centers from 1 to 150 Hz only where they are at or below the recording's Nyquist limit (half its sample rate): at most 60 centers, with none shifted to fit the shortened range. Each row is placed at its actual frequency on a linear Hz axis. This intentionally corrects the MATLAB viewer's uniform image-row placement and above-Nyquist display. Power is averaged across raw group channels before `10*log10(power + eps)`, then normalized by the pre-click mean and sample standard deviation; the reference's first-half fallback is retained when fewer than five pre-click samples exist. Default color limits use the 98th percentile of absolute Z-scores in the retained rows, with a minimum of ±1, so colors can differ from MATLAB when unsupported rows are omitted. No AR whitening, STFT framing, or extra smoothing is applied. Scales outside the toolbox's valid interval still produce zero power and a warning, as in the reference. Transform work runs in a terminable worker, with no main-thread fallback. Independent direct-DFT tests verify the equations and odd/even endpoints; this is not a completed MATLAB-runtime golden comparison.
- Panning moves the current waveform and spectrogram every animation frame. After the movement pauses for 180 ms, the app loads and processes the newly visible data.
- Playback keeps the playhead centered while the waveform scrolls underneath it, including at the start and end of the file. It prepares overlapping data ahead of the visible window without showing a loading indicator. If playback exhausts that buffer, the waveform and clock wait together and the loading indicator appears after 300 ms; other navigation keeps immediate loading feedback. Waveform frames are drawn on one reusable offscreen canvas and presented in a single copy, under the existing pixel limit.
- Every completed signal window is tied to the viewport that requested it. Superseded work is canceled, and stale geometry is not stretched into a new zoom while replacement samples are prepared.
- Each source/montage/filter configuration uses a fixed robust channel reference from the first recording block. Panning, progressive loading, scrolling, and gain changes never recenter already drawn samples. Real DC drift remains visible and can reach the clipping boundary. Recorded values, cursor readings, spectrograms, and exports are unchanged by this display offset.
- Horizontal zoom can change the MATLAB display factor from one to two, which activates the reference FIR. Screen geometry preserves peaks of those prepared samples, not necessarily peaks of the original raw signal. The spectrogram always reads raw samples independently. Within-bucket timing in a wide waveform remains limited by screen resolution.

**Main files:**

- [Workspace coordinator](../src/features/workspace/workspace.tsx) owns import, session and viewport state. [Spectrogram loading](../src/features/spectrogram/use-workspace-spectrogram.ts) owns analysis request planning and cancellation.
- [src/infrastructure/recordings/eeg-core.ts](../src/infrastructure/recordings/eeg-core.ts) — EDF, DAT, and MAT readers plus window and envelope data structures.
- [src/infrastructure/recordings/file-window.ts](../src/infrastructure/recordings/file-window.ts) — exact EDF/DAT window reads.
- [src/infrastructure/recordings/edf/edf-envelope.ts](../src/infrastructure/recordings/edf/edf-envelope.ts) and [src/infrastructure/recordings/dat/raw-dat-envelope.ts](../src/infrastructure/recordings/dat/raw-dat-envelope.ts) — zoomed-out min/max summaries.
- [src/infrastructure/recordings/matlab/mat73-worker.ts](../src/infrastructure/recordings/matlab/mat73-worker.ts) — file-backed MATLAB v7.3 reads.
- [src/features/waveform/matlab-display-processing.ts](../src/features/waveform/matlab-display-processing.ts) and [src/features/waveform/matlab-display-window.ts](../src/features/waveform/matlab-display-window.ts) — reference FIR, loaded-window timing, bounded processing, and post-montage extrema.
- [src/features/spectrogram/matlab-spectrogram.ts](../src/features/spectrogram/matlab-spectrogram.ts), [src/features/spectrogram/matlab-spectrogram-input.ts](../src/features/spectrogram/matlab-spectrogram-input.ts), and `app/full-window-spectrogram*.ts` — Gabor power/baseline computation, raw-group full-window planning, and bounded worker-driven overviews.
- [src/features/waveform/waveform-geometry.ts](../src/features/waveform/waveform-geometry.ts) — maintains stable row baselines and bounds clipping/dropout geometry.

Click a group name to select all its contacts. **Shift-click channel names** to combine individual contacts; selected names stay highlighted. Open **Spectrogram** to average their raw-channel power automatically. The spectrogram names the selected channels and states that it is an average. A plain click anywhere in the recording canvas replaces the previous selection with the nearest channel. Cursor placement, time-range selection, seizure onset/offset marking, box zoom, and label drops work in the gaps between groups and the empty space above or below channels too. Escape or a click on empty workspace outside the recording area clears every selected channel and its waveform highlight. Shift-clicking a selected group again removes it. Selected contacts must have matching sample rates. Recent completed results are reused.

### Filters

Optional filters are disabled by default and affect only the displayed signal. They run in this order:

```text
high-pass -> notch -> low-pass
```

High-pass and low-pass use second-order Butterworth-style filters. Notch filtering removes either 50 or 60 Hz line noise. Each optional filter is run forward and backward, which prevents a phase shift in the displayed waveform. Extra samples are loaded around the visible window to reduce edge artifacts. Gaps remain gaps and are not filtered across. This bidirectional user-filter path is separate from the single-pass clinical FIR decimator described below.

**Files:** [src/infrastructure/recordings/eeg-core.ts](../src/infrastructure/recordings/eeg-core.ts) (`applyDisplayFilters`) contains the filter math; [src/features/waveform/display-processing-worker.ts](../src/features/waveform/display-processing-worker.ts) runs it off the main thread; [src/features/workspace/workspace.tsx](../src/features/workspace/workspace.tsx) manages settings, padding, and cropping.

### Montages

- **Recorded / referential:** shows each channel as it exists in the file.
- **Average reference (CAR):** excludes explicitly labeled auxiliary signals (including ECG/EOG/DC, even when measured in µV), selects a single physical unit (calibrated µV when available), and finds the largest group with matching rate, sample count, and start time. It subtracts that group's finite sample-by-sample average from every member. Expected auxiliary exclusions are quiet; incompatible EEG channels are omitted with a warning. Exact and custom-filter views share these rules. Excluded auxiliary signals cannot block exact montage processing merely because they have a different sampling rate, and remain available in recorded reference.
- **Anatomical bipolar:** matches the MATLAB reviewer: contacts stay in `ChannelMat` order within each electrode group, and each result is the following listed contact minus the current contact. A row labeled `LA1-2` therefore contains `LA2 - LA1`; contact numbers do not need to be consecutive if their source order is consecutive. Hiding a contact omits its existing pairs rather than creating a new bridge. EDF depth contacts accept EEG/SEEG acquisition prefixes and explicit reference suffixes. Mixed scalp/depth recordings derive the two families independently.
- **Scalp bipolar:** accepts acquisition prefixes and explicit reference suffixes, and uses 18 explicitly defined longitudinal pairs, with the first electrode minus the second (for example, `Fp1-F7`). Legacy temporal names are aliases. Missing or ambiguous electrodes omit their affected pairs with a warning; scalp channels are never paired by their numeric suffixes.
- **Group / Ungroup:** grouping starts on for new recordings and is remembered separately per open session. When enabled, it follows `seizure_annotation_tool_update.m`: L-prefixed groups, R-prefixed groups, then other groups; groups follow first occurrence within each side and contacts retain acquisition order. Group names are case-sensitive. The MATLAB exclusion list and channel-name rules apply; auxiliary/unclassified rows are hidden when recognized groups exist, and switching off restores them. No recognized groups means an ungrouped fallback. A shared cyan group name is centered beside its contacts; referential/CAR rows show within-group ordinals and bipolar rows show the original pair numbers. Each group's height follows its contact count. Available whitespace is shared equally above the first group, between adjacent channel blocks, and below the last group, with a one-row minimum gap. Smaller groups receive no extra padding. Groups are separated by whitespace, without hard divider lines. Compact grouped rows are capped at 18 pixels; expanded grouped rows are 24 pixels with scrolling when necessary. All channels retain the same row height and amplitude scale. Explicit vertical box zoom fills the selected region. Drawing, channel labels, hit testing, and box zoom use the same mapping between channel positions and screen coordinates. EDF/EDF+ recordings group by channel-name families instead: leading EEG/SEEG/ECOG/iEEG/POL tags and common reference suffixes are ignored when finding the family (for example, `EEG LA1-REF` and `EEG LA2-REF` share LA). Scalp names such as Fp1/Fp2/Fpz share FP; bipolar names retain their source derivation. EDF groups and contacts follow first occurrence and acquisition order, group names ignore case, and auxiliary or unrecognized names remain visible. These are name groups, not confirmed anatomical regions. The EDF button is available for any loaded channel list; MAT and MAT + DAT retain their existing MATLAB grouping rules. Toggling resets vertical zoom/scroll, preserves the focused derivation where present, and participates in undo/redo. It reuses prepared signal buffers without reading, filtering, re-centering, or recalculating montage pairs.

Channels with incompatible units, sample rates, or timing are not combined. Gaps remain gaps.

**Files:** [src/infrastructure/recordings/eeg-core.ts](../src/infrastructure/recordings/eeg-core.ts) (`buildMontage`, `montageInputPolicy`, `orderAnatomicalChannelIndices`, and `anatomicalChannelGroup`) contains the montage, shared input safety rules, and ordering algorithms; [src/features/workspace/workspace.tsx](../src/features/workspace/workspace.tsx) applies the order, group spacing, and source-channel links.

### Supplied MATLAB display preparation

The reference helper retains the equations from `seizure_annotation_tool_update.m`. The live viewer uses the same FIR coefficients and factor selection, with recording-wide phase and edge handling to make panning stable:

1. The factor is `min(2, max(1, floor(samples / max(round(horizontal pixels), 1000))))`.
2. At factor two, each channel receives one causal pass of a 64th-order, 65-tap Hann-windowed FIR with cutoff 0.2 cycles per source sample and unity DC gain. At 1,000 Hz the cutoff is 200 Hz; it is not a fixed 100 Hz filter.
3. Group-delay compensation, zero context at the beginning, and repeated causal end values are anchored to the true recording boundaries. Viewports and cached blocks do not introduce new filter edges.
4. Retained indices and timestamps use the global source-sample grid, including the constant `1/Fs` plot offset. A fractional seek cannot shift the sample phase or stretch time. Factor one skips the FIR.

Optional high-pass/notch/low-pass filters use fixed recording-aligned padding around each block and crop to its core. Their processing context is identical when the same block is revisited. They are not claimed to reproduce the MATLAB script.

Exact loaded-window MATLAB parity remains available in `buildMatlabDisplayWindow` without `recordingAnchored`; its independent-equation tests still run. The browser deliberately uses recording-aligned boundaries rather than MATLAB’s moving-window initialization. No MATLAB-runtime golden-output comparison has been performed.

### Wide-window resampling and trace rendering

- The default live viewer first prepares the exact MATLAB-filtered/decimated samples and montage, then limits drawing work with peak-preserving geometry. Geometry does not introduce another signal filter, but the MATLAB factor itself can change with zoom.
- File-backed overviews retain cached minimum/maximum ranges and bucket centers across viewport crops. Their representative signals remain available as metadata but are not used as the plotted peak amplitudes.
- The canvas draws one peak-preserving path. Only a real gap or non-finite sample breaks the path; a finite value outside its row stays connected at the boundary rather than becoming dots or detached diagonal segments.
- Clamped mode contains traces within their inset row boundaries and shows a dark-green-to-orange severity line for excursions beyond those actual boundaries. The threshold follows gain, baseline, and row height in the recording's own units, including raw DAT/MAT counts; one visible span of additional excess reaches maximum intensity. Gaps interrupt the color halo. Overlap mode uses the full waveform area and omits that row-boundary indicator.

**Files:** [EEG core](../src/infrastructure/recordings/eeg-core.ts) provides resampling and envelope pyramids. The [default reference worker](../src/features/waveform/matlab-display-worker.ts) and [display processing worker](../src/features/waveform/display-processing-worker.ts) prepare samples. [Waveform geometry](../src/features/waveform/waveform-geometry.ts) owns baseline and clipping calculations. [The waveform hook](../src/features/waveform/use-waveform-canvas.ts) paints prepared samples through [the canvas drawing helpers](../src/features/waveform/waveform-canvas-drawing.ts) and [peak path](../src/features/waveform/waveform-peak-path.ts).

### Numerical contracts

[matlab-display-processing](../src/features/waveform/matlab-display-processing.ts) retains the reference factor-one/factor-two decision. For sample count $N$ and positive axis width $W$ in pixels:

$$
D=\min\left(2,\max\left(1,\left\lfloor\frac{N}{\max(1000,\operatorname{round}(W))}\right\rfloor\right)\right).
$$

Factor one skips the FIR. Factor two uses order 64, delay 32, and cutoff **0.2 cycles per input sample**, not a fixed 100 Hz:

$$
\begin{aligned}
q_k&=\begin{cases}0.4,&k=32,\\ \dfrac{\sin(0.4\pi(k-32))}{\pi(k-32)},&k\ne32,\end{cases}\\
w_k&=\tfrac12\left(1-\cos\frac{2\pi k}{64}\right),\qquad
h_k=\frac{q_kw_k}{\sum_{j=0}^{64}q_jw_j},\quad 0\le k\le64.
\end{aligned}
$$

`designMatlabDisplayFir` computes coefficients $h_k$ in Float64. The reference helper retains causal zero initialization, delay compensation when applicable, and repeated causal tail values. Live recording-aligned and legacy loaded-window boundaries remain distinct contracts, as described above.

For retained zero-based sample index $j$, rate $F_s>0$, origin $t_0$, and factor $D$, [matlabSampleTime](../src/shared/time/matlab-timing.ts) uses:

$$
t_j=t_0+\frac{1+jD}{F_s}.
$$

Times are seconds; invalid rates and integer overflow are rejected. The browser's global sample grid prevents viewport movement from changing retained-sample phase. Independent [processing](../tests/waveform/matlab-display-processing.test.mjs), [window](../tests/waveform/matlab-display-window.test.mjs), and [timing](../tests/waveform/matlab-timing.test.mjs) checks cover the reference equations and edge cases.

[Waveform geometry](../src/features/waveform/waveform-geometry.ts) maps prepared amplitude $x_i(t)$, fixed reference $b_i$, row center $c_i$, and positive pixel-per-unit gain $G$ to:

$$
y_i(t)=c_i-(x_i(t)-b_i)G.
$$

Clamped mode bounds the coordinate to the inset row; overlap mode bounds only to the complete plot. Gaps/nonfinite samples break paths. Display references do not alter raw readouts or exports.

For group-mean wavelet power $P_{f,t}$ and $\epsilon=2^{-52}$, [matlab-spectrogram](../src/features/spectrogram/matlab-spectrogram.ts) computes:

$$
L_{f,t}=10\log_{10}(P_{f,t}+\epsilon),\qquad
Z_{f,t}=\frac{L_{f,t}-\mu_f}{\max(\epsilon,s_f)}.
$$

Here $\mu_f$ and $s_f$ are the baseline mean and sample standard deviation in log-power space. The baseline fallback, frequency omissions, color scale, and tiled-overview differences are specified above. [Direct-DFT tests](../tests/spectrogram/matlab-spectrogram.test.mjs) verify equations independently; no MATLAB-runtime golden comparison has been completed.

### Diagnostics

Info → Window/Performance separates retained buffers, active views, browser memory/storage observations, read/decode operations, draw time, and frame cadence. [PerformanceDiagnosticsCollector](../src/shared/diagnostics/performance-diagnostics.ts) owns measurements; [ResourceUsagePanel](../src/features/workspace/resource-usage-panel.tsx) subscribes and samples resources; [recording-info](../src/features/recordings/recording-info.ts) formats them.

File bytes are counted at the browser read boundary. Repeated reads count again; physical-disk I/O cannot be distinguished from OS-cache hits. Main-thread pressure uses event-loop/long-task observations, not process CPU utilization. Canvas/GPU copies and temporary allocations are estimates or reported counters, not a complete process-memory inventory. Heap/GC visibility depends on browser APIs. Missing measurements are unavailable rather than falsely zero. Low retained memory therefore does not imply inexpensive reads, filtering, or drawing.

[Diagnostics tests](../tests/diagnostics/performance-diagnostics.test.mjs) cover counters, cancellation, and estimates. [Recording-info tests](../tests/recordings/recording-info.test.mjs) protect unit boundaries, unavailable values, precision, and decoder guard errors. Panel extraction preserves its refresh cadence and displayed text.

## Operations and known limitations

The canonical release is static GitHub Pages. The retained vinext/Cloudflare build and optional D1 example are separate paths; the production schema is empty. The removed authentication module had no callers or configured entry point. Legacy archive, source-hash, and alternative spectral utilities retain compatibility and test consumers. Confirm external usage before retiring them.

Large MAT v5 imports remain eager. EDF/DAT reads include complete records/frames, so hiding channels saves more decoding/drawing than disk reads. HDF5 requires supported numeric data and compression filters. Broad filtered/spectral views still require processing; bounded memory is not a speed guarantee. Storage quotas, browser lifecycle, file permissions, and worker availability affect loading and recovery.

Live display intentionally differs from MATLAB in recording-anchored filter boundaries, Nyquist-row omission, linear-frequency row placement, full-window tiled spectra, and optional user filters. A MATLAB-runtime comparison and institutional clinical/privacy validation remain open. Browser interaction checks do not establish every supported-platform guarantee.

## Benchmarks

No performance benchmarks have been run for this cleanup. Build/test results and source equivalence are correctness evidence, not speed measurements. Older informal timing claims are not presented here as current guarantees.

[benchmark-matlab-display.mjs](../tests/benchmarks/benchmark-matlab-display.mjs) generates a 200-channel, 50 Hz, 70-hour synthetic source and processes ten-hour windows with real worker threads. It measures the legacy loaded-window helper, **not the live recording-aligned viewer**, physical disk loading, or browser latency. It emits workload details, elapsed/first-partial times, reads, generated samples, generation time, cache/retained bytes, and point counts. Run `node --experimental-strip-types tests/benchmarks/benchmark-matlab-display.mjs` when those costs are intended. Representative viewer workloads still need reproducible hardware and browser measurements.

## Cleanup verification

The first cleanup used the original `83d566e` main commit as its baseline. The remote `pre-unvibecode-backup` branch records that commit. A separate local archive preserves ignored files and external references.

The follow-up based on `ad901cc` moved waveform, spectrogram, recording information, and Session Map responsibilities out of the workspace. Comparisons verified the 69 relocated declarations, the effect bodies, and hook order. All 985 tests passed. A synthetic EDF browser check covered montage switching, a full 20-second spectrogram, Info, and restoration after switching tabs. Declared test helpers and named application functions have required comments. Short inline callbacks and test doubles use their enclosing operation for context.

The folder reorganization starts from `c3d70af` and follows [the guide's repository layout](https://github.com/AMaynes/A-Guide-on-Anti-Slop-Vibe-Coding/blob/6ca67a781bdf83752c5d48e9250badb838f61c52/Human-AI-project-pipeline.md#repository-layout). The [repository map](../Repo-Structure.md) shows the new paths. Source comparison verified 131 relocated application files by resolving their imports and worker URLs to the same destinations. Both builds and all 985 tests passed. The static browser loaded a synthetic 23-channel EDF and produced a full 20-second spectrogram. All 46 diagrams and equations in this reference rendered successfully.

### Visual comparison

These captures use a synthetic recording at 1280×720 on November 24–25, 2026. Seven pairs have identical decoded pixels. The empty workspace differs slightly because of pointer hover.

| State | Before | After |
| --- | --- | --- |
| Empty workspace | [Before](screenshots/browser/before-empty.jpg) | [After](screenshots/browser/after-empty.jpg) |
| Import | [Before](screenshots/browser/before-import.jpg) | [After](screenshots/browser/after-import.jpg) |
| Recording | [Before](screenshots/browser/before-recording.jpg) | [After](screenshots/browser/after-recording.jpg) |
| Viewing Tools | [Before](screenshots/browser/before-tools.jpg) | [After](screenshots/browser/after-tools.jpg) |
| Filters | [Before](screenshots/browser/before-filters.jpg) | [After](screenshots/browser/after-filters.jpg) |
| Spectrogram | [Before](screenshots/browser/before-spectrogram.jpg) | [After](screenshots/browser/after-spectrogram.jpg) |
| Settings | [Before](screenshots/browser/before-settings.jpg) | [After](screenshots/browser/after-settings.jpg) |
| Save | [Before](screenshots/browser/before-save.jpg) | [After](screenshots/browser/after-save.jpg) |

## Declared type models

Run `npm run docs:generate` to refresh this appendix from source.

<!-- BEGIN GENERATED TYPE MODELS -->

Graphs show declared type dependencies. The declarations below preserve visibility, field types, and method signatures.

<details>
<summary>src/features/annotations (24 declarations)</summary>

```mermaid
classDiagram
  class T0["LabelTypeAnnotation"]
  <<interface>> T0
  class T1["LabelTypeOption"]
  <<interface>> T1
  class T2["MatlabAnnotationRow"]
  <<type>> T2
  class T3["ReviewInput"]
  <<type>> T3
  class T4["MatlabCsvFileHandle"]
  <<type>> T4
  class T5["MatlabReviewCsvCache"]
  class T6["ExportedLabel"]
  <<interface>> T6
  class T7["RecordingFileReference"]
  <<type>> T7
  class T8["CsvRecording"]
  <<type>> T8
  class T9["RecordingLabel"]
  <<interface>> T9
  class T10["MatEventTimes"]
  <<interface>> T10
  class T11["TimelineDensityAnnotation"]
  <<interface>> T11
  T5 ..> T2 : type reference
  T8 ..> T7 : type reference
```

```mermaid
classDiagram
  class T0["TimelineDensityRange"]
  <<interface>> T0
  class T1["TimelineDensityBin"]
  <<interface>> T1
  class T2["TrackAccumulator"]
  <<type>> T2
  class T3["TrackId"]
  <<type>> T3
  class T4["Geometry"]
  <<type>> T4
  class T5["AnnotationStatus"]
  <<type>> T5
  class T6["Reliability"]
  <<type>> T6
  class T7["AnnotationOrigin"]
  <<type>> T7
  class T8["LabelDefinition"]
  <<type>> T8
  class T9["ChannelScope"]
  <<type>> T9
  class T10["SnapMode"]
  <<type>> T10
  class T11["Annotation"]
  <<type>> T11
  T8 ..> T3 : type reference
  T8 ..> T4 : type reference
  T11 ..> T3 : type reference
  T11 ..> T4 : type reference
  T11 ..> T5 : type reference
  T11 ..> T6 : type reference
  T11 ..> T7 : type reference
  T11 ..> T9 : type reference
  T11 ..> T10 : type reference
```

**LabelTypeAnnotation** (interface) — [source](../src/features/annotations/label-visibility.ts)

```typescript
export interface LabelTypeAnnotation {
  labelId: string;
  recordingLabel?: { label: string };
  dictionaryLabel?: { id: string; name: string };
}
```

**LabelTypeOption** (interface) — [source](../src/features/annotations/label-visibility.ts)

```typescript
export interface LabelTypeOption {
  key: string;
  name: string;
  source: "recording" | "annotation";
  count: number;
}
```

**MatlabAnnotationRow** (type) — [source](../src/features/annotations/matlab-annotations-csv.ts)

```typescript
export type MatlabAnnotationRow = Record<typeof MATLAB_ANNOTATION_COLUMNS[number], string | number>;
```

**ReviewInput** (type) — [source](../src/features/annotations/matlab-annotations-csv.ts)

```typescript
type ReviewInput = {
  meta: { name: string; sampleRates: number[]; channelLabels: string[] };
  sourceInterpretation: Record<string, unknown> | null;
  sourcePath?: string;
  candidates: { id: string; time: number; label: string; status: string; badChannels?: string; reviewedAt?: string }[];
  annotations: { candidateId?: string; labelId: string; status: string; start: number; end: number; updatedAt: string }[];
};
```

**MatlabCsvFileHandle** (type) — [source](../src/features/annotations/matlab-annotations-csv.ts)

```typescript
export type MatlabCsvFileHandle = {
  getFile(): Promise<Blob>;
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void>; abort?(): Promise<void> }>;
};
```

**MatlabReviewCsvCache** (class) — [source](../src/features/annotations/matlab-annotations-csv.ts)

```typescript
export class MatlabReviewCsvCache {
  private sessions = new Map<string, { group: string; rows: MatlabAnnotationRow[] }>();
  /** Replaces the saved rows for one session within its review group. */
  update(session: string, group: string, rows: MatlabAnnotationRow[]): void ;
  /** Returns all saved session rows belonging to a review group. */
  rows(group: string): MatlabAnnotationRow[] ;
}
```

**ExportedLabel** (interface) — [source](../src/features/annotations/recording-labels-csv.ts)

```typescript
interface ExportedLabel {
  id: string;
  labelId: string;
  start: number;
  end: number;
  track: string;
  confidence: number;
  status: string;
  origin: string;
  reviewer: string;
  notes: string;
  updatedAt: string;
  candidateId?: string;
  recordingLabel?: { label: string };
  sourceLabel?: string;
}
```

**RecordingFileReference** (type) — [source](../src/features/annotations/recording-labels-csv.ts)

```typescript
export type RecordingFileReference = { name: string; path: string; size: number };
```

**CsvRecording** (type) — [source](../src/features/annotations/recording-labels-csv.ts)

```typescript
export type CsvRecording<T = Record<string, unknown>> = {
  recording: string;
  annotations: readonly T[];
  reviewer?: string;
  format?: string;
  reviewSessionId?: number;
  sourcePath?: string;
  files?: RecordingFileReference[];
  candidates?: readonly unknown[];
  recordingLabelsImported?: boolean;
  interpretation?: Record<string, unknown> | null;
};
```

**RecordingLabel** (interface) — [source](../src/features/annotations/recording-labels.ts)

```typescript
export interface RecordingLabel {
  id: string;
  label: string;
  timeSec: number;
  durationSec: number;
  source: "mat" | "edf+";
  channels: string[];
  notes: string;
}
```

**MatEventTimes** (interface) — [source](../src/features/annotations/recording-labels.ts)

```typescript
interface MatEventTimes {
  groupIndex: number;
  label: string;
  dimensions: readonly number[];
  count: number;
  valueAt: (index: number) => number;
  epochAt?: (index: number) => number;
  channelsAt?: (index: number) => string[];
  notesAt?: (index: number) => string;
}
```

**TimelineDensityAnnotation** (interface) — [source](../src/features/annotations/timeline-density.ts)

```typescript
export interface TimelineDensityAnnotation<TTrack extends string = string> {
  id: string;
  track: TTrack;
  start: number;
  end: number;
}
```

**TimelineDensityRange** (interface) — [source](../src/features/annotations/timeline-density.ts)

```typescript
export interface TimelineDensityRange {
  start: number;
  end: number;
}
```

**TimelineDensityBin** (interface) — [source](../src/features/annotations/timeline-density.ts)

```typescript
export interface TimelineDensityBin<TTrack extends string = string> {
  track: TTrack;
  start: number;
  end: number;
  /** Unique annotations on this track whose visible coverage touches the bin. */
  count: number;
}
```

**TrackAccumulator** (type) — [source](../src/features/annotations/timeline-density.ts)

```typescript
type TrackAccumulator = {
  delta: Float64Array;
  seenIds: Set<string>;
};
```

**TrackId** (type) — [source](../src/features/annotations/workspace-annotations.ts)

```typescript
export type TrackId = "context" | "windowed" | "instance";
```

**Geometry** (type) — [source](../src/features/annotations/workspace-annotations.ts)

```typescript
export type Geometry = "point" | "interval" | "window" | "session";
```

**AnnotationStatus** (type) — [source](../src/features/annotations/workspace-annotations.ts)

```typescript
export type AnnotationStatus = "draft" | "committed" | "suggestion";
```

**Reliability** (type) — [source](../src/features/annotations/workspace-annotations.ts)

```typescript
export type Reliability = "gold" | "silver" | "bronze" | "gray";
```

**AnnotationOrigin** (type) — [source](../src/features/annotations/workspace-annotations.ts)

```typescript
export type AnnotationOrigin = "manual" | "imported" | "detector" | "legacy";
```

**LabelDefinition** (type) — [source](../src/features/annotations/workspace-annotations.ts)

```typescript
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
```

**ChannelScope** (type) — [source](../src/features/annotations/workspace-annotations.ts)

```typescript
export type ChannelScope = {
  displayLabel: string;
  montage: MontageMode;
  primarySourceIndex: number;
  sourceIndices: number[];
  sourceLabels: string[];
};
```

**SnapMode** (type) — [source](../src/features/annotations/workspace-annotations.ts)

```typescript
export type SnapMode = "none" | "1s" | "100ms" | "sample";
```

**Annotation** (type) — [source](../src/features/annotations/workspace-annotations.ts)

```typescript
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
```

</details>

<details>
<summary>src/features/directory (19 declarations)</summary>

```mermaid
classDiagram
  class T0["DirectoryEventCache"]
  <<interface>> T0
  class T1["DirectoryEventIndex"]
  <<interface>> T1
  class T2["DirectoryTimedEvent"]
  <<type>> T2
  class T3["DirectoryEventRequest"]
  <<interface>> T3
  class T4["DirectoryEventResponse"]
  <<type>> T4
  class T5["DirectoryImportFormat"]
  <<type>> T5
  class T6["DirectoryRecording"]
  <<interface>> T6
  class T7["DirectoryImportPlan"]
  <<interface>> T7
  class T8["DirectoryImportErrorCode"]
  <<type>> T8
  class T9["DirectoryImportError"]
  class T10["DirectoryFile"]
  <<interface>> T10
  class T11["ReviewEvent"]
  <<type>> T11
  T0 ..> T1 : type reference
  T1 ..> T2 : type reference
  T3 ..> T5 : type reference
  T4 ..> T1 : type reference
  T7 ..> T5 : type reference
  T7 ..> T6 : type reference
  T9 ..> T8 : type reference
```

```mermaid
classDiagram
  class T0["ReviewMetadata"]
  <<type>> T0
  class T1["ResumeCache"]
  <<type>> T1
  class T2["DirectorySessionStatus"]
  <<type>> T2
  class T3["DirectorySessionsProps"]
  <<type>> T3
  class T4["OwnedTab"]
  <<type>> T4
  class T5["Catalog"]
  <<type>> T5
  class T6["DirectoryTabHeader"]
  <<type>> T6
  T3 ..> T2 : type reference
```

**DirectoryEventCache** (interface) — [source](../src/features/directory/directory-event-client.ts)

```typescript
export interface DirectoryEventCache {
  entries: Record<string, DirectoryEventIndex>;
  query: string;
}
```

**DirectoryEventIndex** (interface) — [source](../src/features/directory/directory-event-index.ts)

```typescript
export interface DirectoryEventIndex {
  state: "ready" | "partial" | "error";
  labels: string[];
  warnings: string[];
  firstEvent?: DirectoryTimedEvent;
}
```

**DirectoryTimedEvent** (type) — [source](../src/features/directory/directory-event-index.ts)

```typescript
export type DirectoryTimedEvent = { label: string; timeSec: number };
```

**DirectoryEventRequest** (interface) — [source](../src/features/directory/directory-event-index.ts)

```typescript
export interface DirectoryEventRequest {
  format: DirectoryImportFormat;
  /** MAT companion for MAT+DAT; the DAT is never read by the indexer. */
  file: File;
  eventTables: File[];
  /** When present, also return the earliest timed occurrence that matches. */
  eventQuery?: string;
  excludedLabels?: readonly string[];
  datBytes?: number;
}
```

**DirectoryEventResponse** (type) — [source](../src/features/directory/directory-event-worker.ts)

```typescript
export type DirectoryEventResponse = { id: string; result: DirectoryEventIndex };
```

**DirectoryImportFormat** (type) — [source](../src/features/directory/directory-import.ts)

```typescript
export type DirectoryImportFormat = "edf" | "mat" | "mat-dat" | "neurotrace";
```

**DirectoryRecording** (interface) — [source](../src/features/directory/directory-import.ts)

```typescript
export interface DirectoryRecording {
  /** Case-insensitive relative path identity, not a content fingerprint. */
  id: string;
  label: string;
  primary: File;
  /** Only this recording and its exact partner, never another recording. */
  files: File[];
  relativePath: string;
}
```

**DirectoryImportPlan** (interface) — [source](../src/features/directory/directory-import.ts)

```typescript
export interface DirectoryImportPlan {
  format: DirectoryImportFormat;
  recordings: DirectoryRecording[];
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
```

**DirectoryImportErrorCode** (type) — [source](../src/features/directory/directory-import.ts)

```typescript
export type DirectoryImportErrorCode =
  | "EMPTY_DIRECTORY"
  | "INVALID_PATH"
  | "DUPLICATE_PATH"
  | "MIXED_FORMATS"
  | "MISSING_PAIR"
  | "NO_RECORDINGS";
```

**DirectoryImportError** (class) — [source](../src/features/directory/directory-import.ts)

```typescript
export class DirectoryImportError extends Error {
  readonly code: DirectoryImportErrorCode;
  readonly paths: string[];

  /** Initializes the instance from the supplied arguments. */
  constructor(code: DirectoryImportErrorCode, message: string, paths: string[] = []) ;
}
```

**DirectoryFile** (interface) — [source](../src/features/directory/directory-import.ts)

```typescript
interface DirectoryFile {
  file: File;
  path: string;
  key: string;
  extension: string;
  stemKey: string;
}
```

**ReviewEvent** (type) — [source](../src/features/directory/directory-review-resume.ts)

```typescript
export type ReviewEvent = { timeSec: number; label: string };
```

**ReviewMetadata** (type) — [source](../src/features/directory/directory-review-resume.ts)

```typescript
export type ReviewMetadata = { events: ReviewEvent[]; sampleRate?: number; channelCount?: number; durationSec?: number; warnings: string[] };
```

**ResumeCache** (type) — [source](../src/features/directory/directory-review-resume.ts)

```typescript
type ResumeCache = { rows: MatlabAnnotationRow[]; byRecording: Map<string, MatlabAnnotationRow[]>; files: Set<File>; warnings: string[] };
```

**DirectorySessionStatus** (type) — [source](../src/features/directory/directory-sessions.tsx)

```typescript
export type DirectorySessionStatus = {
  state: "opening" | "confirmation" | "loaded" | "error";
  message?: string;
};
```

**DirectorySessionsProps** (type) — [source](../src/features/directory/directory-sessions.tsx)

```typescript
type DirectorySessionsProps = {
  plan: DirectoryImportPlan;
  busy: boolean;
  statuses: Record<string, DirectorySessionStatus>;
  onOpen(recording: DirectoryRecording): void;
  onFilter?(plan: DirectoryImportPlan): void;
  reviewMode?: boolean;
  reviewProgress?(recording: DirectoryRecording): string | undefined;
  canOpen?(recording: DirectoryRecording): boolean;
  onClose(): void;
  onClear(): void;
};
```

**OwnedTab** (type) — [source](../src/features/directory/directory-tab-layout.ts)

```typescript
type OwnedTab = { id: string; directoryId?: string; directoryRecordingId?: string };
```

**Catalog** (type) — [source](../src/features/directory/directory-tab-layout.ts)

```typescript
type Catalog = { id: string; plan: DirectoryImportPlan };
```

**DirectoryTabHeader** (type) — [source](../src/features/directory/directory-tab-layout.ts)

```typescript
export type DirectoryTabHeader = {
  key: string;
  catalogId: string;
  label: string;
  total: number;
  column: number;
  span: number;
  sessionIds: string[];
};
```

</details>

<details>
<summary>src/features/recordings (5 declarations)</summary>

```mermaid
classDiagram
  class T0["RecordingSelection"]
  <<type>> T0
  class T1["DroppedEntry"]
  <<interface>> T1
  class T2["ImportDiagnostics"]
  <<type>> T2
  class T3["MatDatImport"]
  <<type>> T3
  class T4["MatDatImportError"]
  T3 ..> T2 : type reference
```

**RecordingSelection** (type) — [source](../src/features/recordings/import-selection.ts)

```typescript
export type RecordingSelection =
  | { kind: "directory"; plan: DirectoryImportPlan }
  | { kind: "files"; files: File[] };
```

**DroppedEntry** (interface) — [source](../src/features/recordings/import-selection.ts)

```typescript
interface DroppedEntry {
  readonly name: string;
  readonly isFile: boolean;
  readonly isDirectory: boolean;
  file?: (success: (file: File) => void, error?: (error: DOMException) => void) => void;
  createReader?: () => { readEntries(success: (entries: DroppedEntry[]) => void, error?: (error: DOMException) => void): void };
}
```

**ImportDiagnostics** (type) — [source](../src/features/recordings/mat-import.ts)

```typescript
type ImportDiagnostics = {
  format: "legacy-mat-dat" | "standalone-mat" | "raw-dat";
  sampleRate: number | null;
  channelCount: number | null;
  channelLabelCount: number;
};
```

**MatDatImport** (type) — [source](../src/features/recordings/mat-import.ts)

```typescript
export type MatDatImport = (
  | { kind: "standalone-mat"; file: File; source: SignalSource }
  | { kind: "legacy-dat"; file: File; mat: File; metadata: LegacyMatMetadata; metadataIssue: string | null }
  | { kind: "raw-dat"; file: File; metadataError?: string }
) & { diagnostics: ImportDiagnostics };
```

**MatDatImportError** (class) — [source](../src/features/recordings/mat-import.ts)

```typescript
export class MatDatImportError extends Error {
  readonly title: string;

  /** Initializes the instance from the supplied arguments. */
  constructor(title: string, message: string) ;
}
```

</details>

<details>
<summary>src/features/spectrogram (24 declarations)</summary>

```mermaid
classDiagram
  class T0["FullSpectrogramRequest"]
  <<type>> T0
  class T1["FullSpectrogramResponse"]
  <<type>> T1
  class T2["Samples"]
  <<type>> T2
  class T3["SpectrogramSampleReader"]
  <<type>> T3
  class T4["MatlabSpectrogramInputPlan"]
  <<type>> T4
  class T5["MatlabSpectrogramWorkerRequest"]
  <<interface>> T5
  class T6["MatlabSpectrogramWorkerResponse"]
  <<type>> T6
  class T7["MatlabSpectrogramRequest"]
  <<interface>> T7
  class T8["MatlabSpectrogramResult"]
  <<interface>> T8
  class T9["Radix2Plan"]
  class T10["ExactDftPlan"]
  class T11["SpectrogramComputeRequest"]
  <<interface>> T11
  T0 ..> T4 : type reference
  T1 ..> T8 : type reference
  T3 ..> T2 : type reference
  T5 ..> T7 : type reference
  T6 ..> T8 : type reference
  T10 ..> T9 : type reference
```

```mermaid
classDiagram
  class T0["SpectrogramAverageSignalRequest"]
  <<interface>> T0
  class T1["SpectrogramAverageComputeRequest"]
  <<interface>> T1
  class T2["SpectrogramComputeMetrics"]
  <<interface>> T2
  class T3["SpectrogramComputeResult"]
  <<interface>> T3
  class T4["SpectrogramTool"]
  <<type>> T4
  class T5["SpectrogramZoomBox"]
  <<type>> T5
  class T6["SpectrogramPanelProps"]
  <<type>> T6
  class T7["SpectrogramWorkerOptions"]
  <<interface>> T7
  class T8["SpectrogramWorkerRequest"]
  <<type>> T8
  class T9["SpectrogramWorkerResponse"]
  <<type>> T9
  class T10["SpectrogramState"]
  <<type>> T10
  class T11["WorkspaceSpectrogramInputs"]
  <<type>> T11
  T1 ..> T0 : type reference
  T3 ..> T2 : type reference
  T8 ..> T1 : type reference
  T9 ..> T3 : type reference
  T11 ..> T10 : type reference
```

**FullSpectrogramRequest** (type) — [source](../src/features/spectrogram/full-window-spectrogram-worker.ts)

```typescript
export type FullSpectrogramRequest = { type: "start"; plan: MatlabSpectrogramInputPlan }
  | { type: "samples"; id: number; data: (Float32Array | Float64Array)[] }
  | { type: "read-error"; id: number; message: string };
```

**FullSpectrogramResponse** (type) — [source](../src/features/spectrogram/full-window-spectrogram-worker.ts)

```typescript
export type FullSpectrogramResponse = { type: "read"; id: number; offset: number; count: number }
  | { type: "progress"; completed: number; total: number }
  | { type: "complete"; result: MatlabSpectrogramResult }
  | { type: "error"; name: string; message: string };
```

**Samples** (type) — [source](../src/features/spectrogram/full-window-spectrogram.ts)

```typescript
type Samples = Float32Array | Float64Array;
```

**SpectrogramSampleReader** (type) — [source](../src/features/spectrogram/full-window-spectrogram.ts)

```typescript
export type SpectrogramSampleReader = (offset: number, count: number) => Promise<Samples[]>;
```

**MatlabSpectrogramInputPlan** (type) — [source](../src/features/spectrogram/matlab-spectrogram-input.ts)

```typescript
export type MatlabSpectrogramInputPlan = NonNullable<ReturnType<typeof matlabSpectrogramInputPlan>>;
```

**MatlabSpectrogramWorkerRequest** (interface) — [source](../src/features/spectrogram/matlab-spectrogram-worker.ts)

```typescript
export interface MatlabSpectrogramWorkerRequest { requestId: number; request: MatlabSpectrogramRequest }
```

**MatlabSpectrogramWorkerResponse** (type) — [source](../src/features/spectrogram/matlab-spectrogram-worker.ts)

```typescript
export type MatlabSpectrogramWorkerResponse =
  | { type: "complete"; requestId: number; result: MatlabSpectrogramResult }
  | { type: "error"; requestId: number; name: string; message: string };
```

**MatlabSpectrogramRequest** (interface) — [source](../src/features/spectrogram/matlab-spectrogram.ts)

```typescript
export interface MatlabSpectrogramRequest {
  /** Already cropped, synchronized raw group channels; no filtering or resampling. */
  data: readonly (Float32Array | Float64Array)[];
  sampleRate: number;
  /** Plot-axis time of the first supplied sample. */
  dataStart: number;
  /** Plot-axis time of the selected sample, snapped by the caller. */
  baselineTime: number;
}
```

**MatlabSpectrogramResult** (interface) — [source](../src/features/spectrogram/matlab-spectrogram.ts)

```typescript
export interface MatlabSpectrogramResult {
  /** Frequency-major matrices: frequencyIndex * width + sampleIndex. */
  power: Float64Array;
  zScores: Float64Array;
  frequencies: Float64Array;
  /** Seconds relative to dataStart, matching MATLAB timeBins. */
  times: Float64Array;
  dataStart: number;
  sampleRate: number;
  width: number;
  height: number;
  baselineMean: Float64Array;
  baselineStd: Float64Array;
  baselineFrameCount: number;
  usedBaselineFallback: boolean;
  colorLimit: number;
  warnings: string[];
  /** Long windows are computed in overlapping tiles, then time-bin averaged. */
  tiled?: boolean;
  timeStride?: number;
  metrics: { computeMs: number; inputBytes: number; outputBytes: number; inputCopyMs?: number; workerRoundTripMs?: number };
}
```

**Radix2Plan** (class) — [source](../src/features/spectrogram/matlab-spectrogram.ts)

```typescript
class Radix2Plan {
  readonly size: number;
  private readonly cosine: Float64Array;
  private readonly sine: Float64Array;
  /** Initializes the instance from the supplied arguments. */
  constructor(size: number) ;
  /** Transforms complex samples in place, using the inverse convention when requested. */
  transform(real: Float64Array, imaginary: Float64Array, inverse = false) ;
}
```

**ExactDftPlan** (class) — [source](../src/features/spectrogram/matlab-spectrogram.ts)

```typescript
class ExactDftPlan {
  readonly size: number;
  private readonly radix: Radix2Plan;
  private readonly direct: boolean;
  private readonly cosine: Float64Array;
  private readonly sine: Float64Array;
  private readonly kernelReal: Float64Array;
  private readonly kernelImaginary: Float64Array;
  private readonly scratchReal: Float64Array;
  private readonly scratchImaginary: Float64Array;
  /** Initializes the instance from the supplied arguments. */
  constructor(size: number) ;
  /** Transforms complex samples in place, using the inverse convention when requested. */
  transform(real: Float64Array, imaginary: Float64Array, inverse = false) ;
}
```

**SpectrogramComputeRequest** (interface) — [source](../src/features/spectrogram/spectrogram-compute.ts)

```typescript
export interface SpectrogramComputeRequest {
  data: Float32Array;
  sampleRate: number;
  /** Absolute recording time of sample zero. */
  dataStart?: number;
}
```

**SpectrogramAverageSignalRequest** (interface) — [source](../src/features/spectrogram/spectrogram-compute.ts)

```typescript
export interface SpectrogramAverageSignalRequest extends SpectrogramComputeRequest {
  dataStart: number;
}
```

**SpectrogramAverageComputeRequest** (interface) — [source](../src/features/spectrogram/spectrogram-compute.ts)

```typescript
export interface SpectrogramAverageComputeRequest {
  signals: SpectrogramAverageSignalRequest[];
}
```

**SpectrogramComputeMetrics** (interface) — [source](../src/features/spectrogram/spectrogram-compute.ts)

```typescript
export interface SpectrogramComputeMetrics {
  /** Time spent on the worker's signal math, excluding worker startup and drawing. */
  computeMs: number;
  inputSamples: number;
  finiteFrames: number;
  /** Number of finite sample/taper terms considered by the spectral loops. */
  dftTerms: number;
  /** Populated by the browser client after the transferable input copy is made. */
  inputCopyMs?: number;
  /** Populated by the browser client when the worker response arrives. */
  workerRoundTripMs?: number;
}
```

**SpectrogramComputeResult** (interface) — [source](../src/features/spectrogram/spectrogram-compute.ts)

```typescript
export interface SpectrogramComputeResult {
  /** Bin-major unsmoothed multitaper powers: `powers[bin * frames + frame]`. */
  powers: Float64Array;
  frequencies: Float64Array;
  /** Frame-center offsets in seconds from the input window start. */
  times: Float64Array;
  /** Actual frame widths; the recording's final partial second is shorter. */
  durations: Float64Array;
  dataStart: number;
  frames: number;
  bins: number;
  maxHz: number;
  sampleRate: number;
  windowSize: number;
  hop: number;
  fftSize: number;
  tapers: number;
  metrics: SpectrogramComputeMetrics;
}
```

**SpectrogramTool** (type) — [source](../src/features/spectrogram/spectrogram-panel.tsx)

```typescript
type SpectrogramTool = "browse" | "box-zoom";
```

**SpectrogramZoomBox** (type) — [source](../src/features/spectrogram/spectrogram-panel.tsx)

```typescript
type SpectrogramZoomBox = {
  left: number;
  top: number;
  width: number;
  height: number;
};
```

**SpectrogramPanelProps** (type) — [source](../src/features/spectrogram/spectrogram-panel.tsx)

```typescript
type SpectrogramPanelProps = {
  toolsHost?: HTMLDivElement | null;
  controlBindings: ControlBindings;
  waveformCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  spectrum: MatlabSpectrogramResult | null;
  progress: number;
  sampleRate: number;
  channelCount: number;
  inputError: string;
  viewStart: number;
  viewDuration: number;
  sessionDuration: number;
  cursor: number;
  label: string;
  onPreviewStart(start: number): void;
  onCommitStart(start: number): void;
  onCenter(time: number): void;
  frequencyRange: SpectrogramFrequencyRange;
  onFrequencyRangeChange(range: SpectrogramFrequencyRange): void;
  onZoom(range: { start: number; end: number } | null, frequencyRange?: SpectrogramFrequencyRange): void;
  onHelp(): void;
};
```

**SpectrogramWorkerOptions** (interface) — [source](../src/features/spectrogram/spectrogram-worker-client.ts)

```typescript
export interface SpectrogramWorkerOptions {
  signal?: AbortSignal;
}
```

**SpectrogramWorkerRequest** (type) — [source](../src/features/spectrogram/spectrogram-worker.ts)

```typescript
export type SpectrogramWorkerRequest =
  | { type: "compute"; requestId: number; request: SpectrogramComputeRequest }
  | { type: "compute-average"; requestId: number; request: SpectrogramAverageComputeRequest };
```

**SpectrogramWorkerResponse** (type) — [source](../src/features/spectrogram/spectrogram-worker.ts)

```typescript
export type SpectrogramWorkerResponse =
  | { type: "complete"; requestId: number; result: SpectrogramComputeResult }
  | { type: "error"; requestId: number; name: string; message: string };
```

**SpectrogramState** (type) — [source](../src/features/spectrogram/use-workspace-spectrogram.ts)

```typescript
export type SpectrogramState = {
  requestKey: string;
  result: MatlabSpectrogramResult | null;
  progress: number;
  error: string;
};
```

**WorkspaceSpectrogramInputs** (type) — [source](../src/features/spectrogram/use-workspace-spectrogram.ts)

```typescript
type WorkspaceSpectrogramInputs = {
  display: DisplayWindow;
  focusedChannel: number;
  hasRecording: boolean;
  meta: RecordingMeta;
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
```

</details>

<details>
<summary>src/features/tutorials (12 declarations)</summary>

```mermaid
classDiagram
  class T0["TutorialCenterProps"]
  <<type>> T0
  class T1["Tour"]
  <<type>> T1
  class T2["TourSurface"]
  <<type>> T2
  class T3["TutorialAction"]
  <<type>> T3
  class T4["TutorialAssistAction"]
  <<type>> T4
  class T5["TutorialMilestones"]
  <<type>> T5
  class T6["TutorialTopic"]
  <<type>> T6
  class T7["TutorialReveal"]
  <<type>> T7
  class T8["TutorialStep"]
  <<type>> T8
  class T9["TutorialLesson"]
  <<type>> T9
  class T10["TutorialRect"]
  <<type>> T10
  class T11["TutorialCoachPosition"]
  <<type>> T11
  T0 ..> T4 : type reference
  T0 ..> T6 : type reference
  T0 ..> T7 : type reference
  T2 ..> T10 : type reference
  T8 ..> T3 : type reference
  T8 ..> T4 : type reference
  T8 ..> T7 : type reference
  T9 ..> T6 : type reference
  T9 ..> T8 : type reference
```

**TutorialCenterProps** (type) — [source](../src/features/tutorials/tutorial-center.tsx)

```typescript
type TutorialCenterProps = {
  controlBindings?: ControlBindings;
  open: boolean;
  topic: TutorialTopic;
  hasRecording: boolean;
  canAnnotate: boolean;
  sessionId: string;
  onAssist(action: TutorialAssistAction): boolean;
  onTopicChange(topic: TutorialTopic): void;
  onClose(): void;
  onOpen(): void;
  onReveal(area: TutorialReveal): void;
};
```

**Tour** (type) — [source](../src/features/tutorials/tutorial-center.tsx)

```typescript
type Tour = { lessonId: string; stepIndex: number };
```

**TourSurface** (type) — [source](../src/features/tutorials/tutorial-center.tsx)

```typescript
type TourSurface = { host: HTMLElement; rect: TutorialRect | null; offscreen: boolean; fallback: boolean; ready: boolean; dialogName: string | null; viewport: { width: number; height: number } };
```

**TutorialAction** (type) — [source](../src/features/tutorials/tutorial-events.ts)

```typescript
export type TutorialAction =
  | "import-opened" | "import-format-chosen" | "import-files-ready" | "recording-opened"
  | "directory-files-ready" | "directory-list-opened" | "settings-opened" | "bias-locks-changed"
  | "review-csvs-loaded" | "directory-review-found" | "older-review-opened" | "older-review-restored"
  | "overview-jumped" | "waveform-panned" | "transport-used" | "window-applied"
  | "timestamp-jumped" | "playback-started" | "playback-stopped" | "groups-changed"
  | "waveform-zoom-enabled" | "waveform-zoom-disabled" | "waveform-zoomed"
  | "channels-opened" | "channels-closed" | "montage-changed" | "gain-changed"
  | "clamp-changed" | "filters-opened" | "spectrogram-opened" | "channel-focused"
  | "channel-focus-cleared" | "spectrogram-adjusted" | "spectrogram-browse"
  | "spectrogram-zoom-tool" | "spectrogram-zoomed" | "spectrogram-panned"
  | "label-panel-opened" | "time-selected" | "ephys-label-added" | "annotation-inspected"
  | "label-picker-opened" | "label-picker-closed" | "session-label-picker-opened"
  | "labels-toggled" | "label-filter-opened" | "label-filter-closed" | "label-filter-changed"
  | "source-review-accepted" | "save-opened" | "annotations-saved";
```

**TutorialAssistAction** (type) — [source](../src/features/tutorials/tutorial-events.ts)

```typescript
export type TutorialAssistAction =
  | "open-import" | "open-save" | "open-settings" | "show-label-panel" | "show-label-tracks"
  | "jump-overview" | "pan-waveform" | "page-forward" | "shorten-window"
  | "enable-waveform-zoom" | "disable-waveform-zoom" | "zoom-waveform" | "open-channels"
  | "increase-gain" | "toggle-clamp" | "open-filters" | "open-spectrogram"
  | "clear-channel-focus" | "spectrogram-browse" | "spectrogram-zoom-tool" | "spectrogram-reset"
  | "select-time-window" | "open-label-picker" | "open-session-label-picker" | "toggle-labels"
  | "open-directory-list" | "open-label-filter";
```

**TutorialMilestones** (type) — [source](../src/features/tutorials/tutorial-progress.ts)

```typescript
export type TutorialMilestones = {
  scope: string;
  stateKey: string;
  recording: string | null;
  importOpen: boolean;
  importFormat: string | null;
  filesReady: boolean;
  directoryFilesReady: boolean;
  directoryListOpen: boolean;
  settingsOpen: boolean;
  biasLocks: boolean;
  channelsOpen: boolean;
  montage: string;
  groups: boolean;
  playing: boolean;
  labelFilterOpen: boolean;
  olderReviewOpen: boolean;
  gain: number;
  clamp: string;
  filtersOpen: boolean;
  boxZoom: boolean;
  spectrogramOpen: boolean;
  labelsPanelOpen: boolean;
  labelPickerOpen: boolean;
  sessionLabelPickerOpen: boolean;
  labelsVisible: boolean;
  saveOpen: boolean;
};
```

**TutorialTopic** (type) — [source](../src/features/tutorials/tutorials.ts)

```typescript
export type TutorialTopic = typeof tutorialTopics[number]["id"];
```

**TutorialReveal** (type) — [source](../src/features/tutorials/tutorials.ts)

```typescript
export type TutorialReveal = "recording-panel" | "label-panel" | "spectrogram" | "label-tracks" | "view-panel" | "window-panel" | "session-labels" | "event-labels" | "file-panel";
```

**TutorialStep** (type) — [source](../src/features/tutorials/tutorials.ts)

```typescript
export type TutorialStep = {
  title: string;
  instruction: string;
  target: string;
  fallback?: string;
  readyTarget?: string;
  /** Follow a workflow into its dialog without replacing its instructions. */
  dialogTarget?: string;
  unavailable: string;
  reveal?: TutorialReveal;
  tip?: string;
} & (
  // Reading-only steps cannot offer an action or advance on unrelated workspace activity.
  | { completeOn?: never; assist?: never }
  | { completeOn: readonly [TutorialAction, ...TutorialAction[]]; assist?: { action: TutorialAssistAction; description: string; completesStep?: boolean } }
);
```

**TutorialLesson** (type) — [source](../src/features/tutorials/tutorials.ts)

```typescript
export type TutorialLesson = {
  id: string;
  topic: TutorialTopic;
  title: string;
  description: string;
  duration: string;
  requires: "workspace" | "recording" | "review";
  steps: readonly TutorialStep[];
};
```

**TutorialRect** (type) — [source](../src/features/tutorials/tutorials.ts)

```typescript
export type TutorialRect = { left: number; top: number; width: number; height: number };
```

**TutorialCoachPosition** (type) — [source](../src/features/tutorials/tutorials.ts)

```typescript
export type TutorialCoachPosition = { left: number; top: number; width: number };
```

</details>

<details>
<summary>src/features/waveform (64 declarations)</summary>

```mermaid
classDiagram
  class T0["BipolarMontageKind"]
  <<type>> T0
  class T1["BipolarPair"]
  <<interface>> T1
  class T2["ChannelGroupingMode"]
  <<type>> T2
  class T3["ChannelLayoutView"]
  <<type>> T3
  class T4["ChannelRowLayout"]
  <<type>> T4
  class T5["ElectrodeDisplayRows"]
  <<type>> T5
  class T6["CursorDisplayData"]
  <<interface>> T6
  class T7["CursorReadout"]
  <<type>> T7
  class T8["Envelope"]
  <<type>> T8
  class T9["Waveform"]
  <<type>> T9
  class T10["DisplayProcessingRequest"]
  <<type>> T10
  class T11["DisplayProcessingResult"]
  <<type>> T11
  T9 ..> T8 : type reference
```

```mermaid
classDiagram
  class T0["WorkerResponse"]
  <<type>> T0
  class T1["DisplayProcessingRequest"]
  <<type>> T1
  class T2["DisplayProcessingResponse"]
  <<type>> T2
  class T3["EnvelopeReadPlan"]
  <<interface>> T3
  class T4["AlignedEnvelopeRequest"]
  <<interface>> T4
  class T5["EnvelopeExtensionRequest"]
  <<interface>> T5
  class T6["EnvelopeExtensionPlan"]
  <<interface>> T6
  class T7["Segment"]
  <<interface>> T7
  class T8["MatlabTileSamples"]
  <<interface>> T8
  class T9["MatlabDisplaySamples"]
  <<type>> T9
  class T10["MatlabDisplayFactor"]
  <<type>> T10
  class T11["MatlabDisplayChunkOptions"]
  <<interface>> T11
  T6 ..> T3 : type reference
  T11 ..> T10 : type reference
```

```mermaid
classDiagram
  class T0["MatlabDisplayTrace"]
  <<interface>> T0
  class T1["MatlabSummary"]
  <<interface>> T1
  class T2["MatlabDisplayTile"]
  <<interface>> T2
  class T3["MatlabDisplayTileCache"]
  <<type>> T3
  class T4["MatlabDisplayEnvelope"]
  <<interface>> T4
  class T5["MatlabDisplayWindow"]
  <<interface>> T5
  class T6["MatlabDisplayWindowRequest"]
  <<interface>> T6
  class T7["MatlabDisplayWindowOptions"]
  <<interface>> T7
  class T8["SourcePlan"]
  <<interface>> T8
  class T9["MatlabDisplayWorkerChunk"]
  <<interface>> T9
  class T10["MatlabDisplayWorkerClient"]
  <<interface>> T10
  class T11["RecordingOverviewDisplayRequest"]
  <<interface>> T11
  T5 ..> T4 : type reference
  T7 ..> T3 : type reference
  T7 ..> T5 : type reference
  T10 ..> T9 : type reference
```

```mermaid
classDiagram
  class T0["RecordingOverviewDisplayPolicy"]
  <<type>> T0
  class T1["PlaybackCoverage"]
  <<type>> T1
  class T2["Flatline"]
  <<type>> T2
  class T3["SampleBlock"]
  <<type>> T3
  class T4["SummaryBlock"]
  <<type>> T4
  class T5["RecordingDisplayCache"]
  <<type>> T5
  class T6["RecordingOverviewPlan"]
  <<interface>> T6
  class T7["RecordingOverviewEntry"]
  <<interface>> T7
  class T8["RecordingOverviewCache"]
  class T9["SessionOverviewBar"]
  <<interface>> T9
  class T10["SessionOverview"]
  <<interface>> T10
  class T11["SessionOverviewOptions"]
  <<interface>> T11
  T3 ..> T2 : type reference
  T4 ..> T2 : type reference
  T8 ..> T7 : type reference
  T10 ..> T9 : type reference
```

```mermaid
classDiagram
  class T0["TraceCenterWindow"]
  <<type>> T0
  class T1["WaveformCanvasInputs"]
  <<type>> T1
  class T2["TraceGeometryProjection"]
  <<interface>> T2
  class T3["WaveformGeometrySummary"]
  <<interface>> T3
  class T4["WaveformGeometryBudget"]
  <<interface>> T4
  class T5["EnvelopeTraceRenderMode"]
  <<type>> T5
  class T6["GroupedExtremaVisitor"]
  <<type>> T6
  class T7["NormalizedVerticalViewport"]
  <<interface>> T7
  class T8["WindowTimeUnit"]
  <<type>> T8
  class T9["DisplayWindow"]
  <<type>> T9
  class T10["InspectionBox"]
  <<type>> T10
  class T11["TraceDisplayMode"]
  <<type>> T11
  T1 ..> T7 : type reference
  T1 ..> T9 : type reference
  T1 ..> T11 : type reference
```

```mermaid
classDiagram
  class T0["SpectrogramFrequencyRange"]
  <<type>> T0
  class T1["ZoomView"]
  <<type>> T1
  class T2["ZoomHistoryEntry"]
  <<type>> T2
  class T3["ZoomGestureState"]
  <<type>> T3
  T1 ..> T0 : type reference
  T2 ..> T1 : type reference
  T3 ..> T2 : type reference
```

**BipolarMontageKind** (type) — [source](../src/features/waveform/bipolar-montage.ts)

```typescript
export type BipolarMontageKind = "scalp" | "anatomical" | "mixed" | "unavailable";
```

**BipolarPair** (interface) — [source](../src/features/waveform/bipolar-montage.ts)

```typescript
export interface BipolarPair {
  first: number;
  second: number;
  label: string;
}
```

**ChannelGroupingMode** (type) — [source](../src/features/waveform/channel-layout.ts)

```typescript
export type ChannelGroupingMode = "matlab" | "name";
```

**ChannelLayoutView** (type) — [source](../src/features/waveform/channel-layout.ts)

```typescript
export type ChannelLayoutView = {
  expandedChannels: boolean;
  verticalViewport: NormalizedVerticalViewport | null;
  channelScrollTop: number;
  channelGroupGap?: number | null;
};
```

**ChannelRowLayout** (type) — [source](../src/features/waveform/channel-layout.ts)

```typescript
export type ChannelRowLayout = {
  /** User-selected CSS pixels per group gap; absent uses automatic fit spacing. */
  groupGapPx?: number;
  fit?: boolean;
  rowStartUnits: number[];
  /** Integer CSS grid lines; fractional spacing is represented by separate tracks. */
  rowGridLines: number[];
  gridTemplateRows: string;
  totalUnits: number;
  groupStarts: Set<number>;
  groups: Array<{ name: string; startRow: number; endRow: number }>;
  contactLabels: string[];
};
```

**ElectrodeDisplayRows** (type) — [source](../src/features/waveform/channel-layout.ts)

```typescript
type ElectrodeDisplayRows = {
  labels: string[];
  data: (Float32Array | Float64Array)[];
  traceBaselines: number[];
  envelopes: unknown[];
  sampleRates: number[];
  sourceSampleRates: number[];
  sourceStartSampleIndices?: (number | null)[];
  startSecs: number[];
  units: string[];
  sourceIndices: number[][];
  primarySourceIndices: number[];
};
```

**CursorDisplayData** (interface) — [source](../src/features/waveform/cursor-readout.ts)

```typescript
export interface CursorDisplayData {
  data: readonly ArrayLike<number>[];
  envelopes: readonly ({
    minima: ArrayLike<number>;
    maxima: ArrayLike<number>;
    gaps: ArrayLike<number>;
    startSec: number;
    bucketDurationSec: number;
  } | null)[];
  sampleRates: readonly number[];
  sourceSampleRates: readonly number[];
  /** Actual source index of each row's first sample, independent of plotted time. */
  sourceStartSampleIndices?: readonly (number | null)[];
  /** Plotting origins; MATLAB window-relative timing may differ from source time. */
  startSecs: readonly number[];
  units: readonly string[];
  unreadAfterSec?: number;
}
```

**CursorReadout** (type) — [source](../src/features/waveform/cursor-readout.ts)

```typescript
export type CursorReadout =
  | {
    kind: "sample";
    value: number;
    unit: string;
    /** Timestamp on the plotted axis, including any MATLAB window-origin convention. */
    sampleTimeSec: number;
    /** Actual source timestamp, or null when the displayed sample has no exact source index. */
    sourceTimeSec: number | null;
    /** Index in this displayed row, whose first sample can start after time zero. */
    displaySampleIndex: number;
    /** Exact source-grid index; this does not imply an unfiltered/raw value. */
    sourceSampleIndex: number | null;
  }
  | {
    kind: "range";
    minimum: number;
    maximum: number;
    unit: string;
    startSec: number;
    endSec: number;
    bucketIndex: number;
  }
  | {
    kind: "unavailable";
    unit: string;
    reason: "invalid-position" | "no-data" | "invalid-timing" | "outside-data" | "missing-data";
  };
```

**Envelope** (type) — [source](../src/features/waveform/display-overlap.ts)

```typescript
type Envelope = { startSec: number; bucketDurationSec: number; minima: Float32Array | Float64Array;
  maxima: Float32Array | Float64Array; gaps: Uint8Array; variation?: Float32Array };
```

**Waveform** (type) — [source](../src/features/waveform/display-overlap.ts)

```typescript
type Waveform = {
  settingsKey?: string;
  recordingAnchored?: boolean;
  data: (Float32Array | Float64Array)[];
  labels: string[];
  units: string[];
  sourceIndices: number[][];
  primarySourceIndices: number[];
  startSecs: number[];
  sampleRates: number[];
  traceBaselines: number[];
  envelopes: (Envelope | null)[];
};
```

**DisplayProcessingRequest** (type) — [source](../src/features/waveform/display-processing-worker-client.ts)

```typescript
export type DisplayProcessingRequest = {
  data: Float32Array[];
  sampleRates: number[];
  filters: DisplayFilterSettings;
  pixelCount: number;
  sourceStartSampleIndices: number[];
};
```

**DisplayProcessingResult** (type) — [source](../src/features/waveform/display-processing-worker-client.ts)

```typescript
export type DisplayProcessingResult = {
  data: Float32Array[];
  sampleRates: number[];
  factors: number[];
  outputStartSampleIndices: number[];
};
```

**WorkerResponse** (type) — [source](../src/features/waveform/display-processing-worker-client.ts)

```typescript
type WorkerResponse =
  | ({ type: "complete" } & DisplayProcessingResult)
  | { type: "error"; message: string };
```

**DisplayProcessingRequest** (type) — [source](../src/features/waveform/display-processing-worker.ts)

```typescript
type DisplayProcessingRequest = {
  data: Float32Array[];
  sampleRates: number[];
  filters: DisplayFilterSettings;
  pixelCount: number;
  sourceStartSampleIndices: number[];
};
```

**DisplayProcessingResponse** (type) — [source](../src/features/waveform/display-processing-worker.ts)

```typescript
type DisplayProcessingResponse =
  | {
    type: "complete";
    data: Float32Array[];
    sampleRates: number[];
    factors: number[];
    outputStartSampleIndices: number[];
  }
  | { type: "error"; message: string };
```

**EnvelopeReadPlan** (interface) — [source](../src/features/waveform/envelope-cache.ts)

```typescript
export interface EnvelopeReadPlan {
  startSec: number;
  durationSec: number;
  bucketCount: number;
}
```

**AlignedEnvelopeRequest** (interface) — [source](../src/features/waveform/envelope-cache.ts)

```typescript
export interface AlignedEnvelopeRequest {
  startSec: number;
  endSec: number;
  bucketCount: number;
  sampleRate: number;
  recordingDurationSec: number;
  maxBucketCount?: number;
  /** Optional display-resolution ceiling when a finer planned grid exceeds the cache cap. */
  maximumBucketDurationSec?: number;
}
```

**EnvelopeExtensionRequest** (interface) — [source](../src/features/waveform/envelope-cache.ts)

```typescript
export interface EnvelopeExtensionRequest {
  /** Caller must first establish that this base contains the requested channels. */
  base: EnvelopeWindowData;
  startSec: number;
  endSec: number;
  requiredBucketDurationSec: number;
  sampleRate: number;
  recordingDurationSec: number;
  /** Budget for the finest level alone; reserve separate space for its pyramid. */
  maxBaseBytes: number;
}
```

**EnvelopeExtensionPlan** (interface) — [source](../src/features/waveform/envelope-cache.ts)

```typescript
export interface EnvelopeExtensionPlan extends EnvelopeReadPlan {
  /** Unchanged cached buckets, possibly cropped to bound retained coverage. */
  base: EnvelopeWindowData;
  /** Missing left and/or right intervals, in time order, on the base grid. */
  missing: EnvelopeReadPlan[];
}
```

**Segment** (interface) — [source](../src/features/waveform/matlab-cached-display.ts)

```typescript
interface Segment { start: number; count: number; stable: boolean; key: string }
```

**MatlabTileSamples** (interface) — [source](../src/features/waveform/matlab-cached-display.ts)

```typescript
export interface MatlabTileSamples {
  rows: Float64Array[];
  flatlines: MatlabDisplayTile["flatlines"];
}
```

**MatlabDisplaySamples** (type) — [source](../src/features/waveform/matlab-display-processing.ts)

```typescript
export type MatlabDisplaySamples = Float32Array | Float64Array;
```

**MatlabDisplayFactor** (type) — [source](../src/features/waveform/matlab-display-processing.ts)

```typescript
export type MatlabDisplayFactor = 1 | 2;
```

**MatlabDisplayChunkOptions** (interface) — [source](../src/features/waveform/matlab-display-processing.ts)

```typescript
export interface MatlabDisplayChunkOptions {
  /** Length of the entire loaded MATLAB window, not this worker/read chunk. */
  inputSampleCount: number;
  factor: MatlabDisplayFactor;
  /** First supplied sample's index relative to the entire loaded window. */
  inputStartIndex?: number;
  /** First requested output's index within dPlot. */
  outputStartIndex?: number;
  outputSampleCount?: number;
}
```

**MatlabDisplayTrace** (interface) — [source](../src/features/waveform/matlab-display-processing.ts)

```typescript
export interface MatlabDisplayTrace {
  data: MatlabDisplaySamples;
  factor: MatlabDisplayFactor;
  sampleRate: number;
  /** First retained sample's absolute source index, before the time-axis offset. */
  outputStartSampleIndex: number;
  /** MATLAB ts_EEG starts at 1/fs, even when dPlot is downsampled by two. */
  sampleTimeOffsetSec: number;
  compensatedGroupDelaySamples: number;
}
```

**MatlabSummary** (interface) — [source](../src/features/waveform/matlab-display-tiles.ts)

```typescript
export interface MatlabSummary {
  minima: Float64Array[];
  maxima: Float64Array[];
  last: Float64Array[];
  gaps: Uint8Array[];
}
```

**MatlabDisplayTile** (interface) — [source](../src/features/waveform/matlab-display-tiles.ts)

```typescript
export interface MatlabDisplayTile {
  levels: { minima: Float64Array; maxima: Float64Array; last: Float64Array; gaps: Uint8Array; binCount: number }[];
  flatlines: { startSample: number; endSample: number }[];
  byteLength: number;
}
```

**MatlabDisplayTileCache** (type) — [source](../src/features/waveform/matlab-display-tiles.ts)

```typescript
export type MatlabDisplayTileCache = ReturnType<typeof createMatlabDisplayTileCache>;
```

**MatlabDisplayEnvelope** (interface) — [source](../src/features/waveform/matlab-display-window.ts)

```typescript
export interface MatlabDisplayEnvelope {
  minima: Float64Array;
  maxima: Float64Array;
  gaps: Uint8Array;
  startSec: number;
  bucketDurationSec: number;
}
```

**MatlabDisplayWindow** (interface) — [source](../src/features/waveform/matlab-display-window.ts)

```typescript
export interface MatlabDisplayWindow {
  data: Float64Array[];
  /** Fixed recording reference when using recording-aligned preparation. */
  traceBaselines?: number[];
  recordingAnchored?: boolean;
  envelopes: (MatlabDisplayEnvelope | null)[];
  labels: string[];
  units: string[];
  /** Actual MATLAB retained rates, not the screen-envelope bucket rates. */
  sampleRates: number[];
  sourceSampleRates: number[];
  factors: MatlabDisplayFactor[];
  retainedSampleCounts: number[];
  /** Raw traces include MATLAB's 1/fs offset; envelopes have their bucket origin. */
  startSecs: number[];
  sourceStartSampleIndices: number[];
  /** All indices in these fields refer to the recording's channel catalog. */
  sourceIndices: number[][];
  primarySourceIndices: number[];
  warnings: string[];
  flatlineRegions: { startSec: number; endSec: number }[];
  byteLength: number;
}
```

**MatlabDisplayWindowRequest** (interface) — [source](../src/features/waveform/matlab-display-window.ts)

```typescript
export interface MatlabDisplayWindowRequest {
  source: SignalSource;
  startSec: number;
  durationSec: number;
  pixelWidth: number;
  channelIndices: readonly number[];
  montage: MontageMode;
  /** Global sample phase and block context for stable browser panning. */
  recordingAnchored?: boolean;
  displayFilters?: DisplayFilterSettings;
  allChannelLabels?: readonly string[];
  bipolarKind?: BipolarMontageKind;
  /** Recording-global source indices or exact names, not chunk-local positions. */
  excludedChannels?: ReadonlySet<number | string>;
}
```

**MatlabDisplayWindowOptions** (interface) — [source](../src/features/waveform/matlab-display-window.ts)

```typescript
export interface MatlabDisplayWindowOptions extends SignalReadOptions {
  recordingCache?: RecordingDisplayCache;
  /** Injectable existing file-worker adapter. It must return calibrated source samples. */
  readWindow?: (
    startSec: number, durationSec: number, channelIndices: readonly number[], options: SignalReadOptions,
  ) => Promise<WindowData>;
  onProgress?: (progress: { completedSamples: number; totalSamples: number; fraction: number }) => void;
  /** Defaults to thirty seconds and ~2 MB of input doubles plus FIR context. */
  maxChunkDurationSec?: number;
  maxChunkBytes?: number;
  /** Explicit test/non-browser fallback only; browser processing requires a worker. */
  fallbackToMainThread?: boolean;
  /** Bounded channel-parallel FIR workers; defaults to at most four. */
  workerCount?: number;
  cache?: MatlabDisplayTileCache;
  /** Immutable completed prefix; missing bins remain NaN until calculated. */
  onPartial?: (window: MatlabDisplayWindow, completedThroughSec: number) => void;
}
```

**SourcePlan** (interface) — [source](../src/features/waveform/matlab-display-window.ts)

```typescript
interface SourcePlan {
  position: number;
  sourceIndex: number;
  rate: number;
  firstSample: number;
  inputCount: number;
  factor: MatlabDisplayFactor;
  outputCount: number;
}
```

**MatlabDisplayWorkerChunk** (interface) — [source](../src/features/waveform/matlab-display-worker-client.ts)

```typescript
export interface MatlabDisplayWorkerChunk {
  data: MatlabDisplaySamples;
  options: MatlabDisplayChunkOptions;
}
```

**MatlabDisplayWorkerClient** (interface) — [source](../src/features/waveform/matlab-display-worker-client.ts)

```typescript
export interface MatlabDisplayWorkerClient {
  process(channels: readonly MatlabDisplayWorkerChunk[]): Promise<MatlabDisplaySamples[]>;
  close(): void;
}
```

**RecordingOverviewDisplayRequest** (interface) — [source](../src/features/waveform/overview-display-policy.ts)

```typescript
export interface RecordingOverviewDisplayRequest {
  recordingDurationSec: number;
  overviewBucketDurationSec: number;
  viewDurationSec: number;
  waveformWidthPx: number;
  /** Original sample rates of the currently enabled source channels. */
  sourceSampleRates: readonly number[];
  filtersEnabled: boolean;
  montage: string;
}
```

**RecordingOverviewDisplayPolicy** (type) — [source](../src/features/waveform/overview-display-policy.ts)

```typescript
export type RecordingOverviewDisplayPolicy = "none" | "preview" | "final";
```

**PlaybackCoverage** (type) — [source](../src/features/waveform/playback.ts)

```typescript
type PlaybackCoverage = {
  viewStart: number;
  viewDuration?: number;
  processingThroughSec?: number;
  unreadAfterSec?: number;
};
```

**Flatline** (type) — [source](../src/features/waveform/recording-display-window.ts)

```typescript
type Flatline = { startSec: number; endSec: number };
```

**SampleBlock** (type) — [source](../src/features/waveform/recording-display-window.ts)

```typescript
type SampleBlock = { data: Float64Array[]; flatlines: Flatline[]; byteLength: number };
```

**SummaryBlock** (type) — [source](../src/features/waveform/recording-display-window.ts)

```typescript
type SummaryBlock = { summary: MatlabDisplayTile; flatlines: Flatline[]; byteLength: number };
```

**RecordingDisplayCache** (type) — [source](../src/features/waveform/recording-display-window.ts)

```typescript
export type RecordingDisplayCache = ReturnType<typeof createRecordingDisplayCache>;
```

**RecordingOverviewPlan** (interface) — [source](../src/features/waveform/recording-overview.ts)

```typescript
export interface RecordingOverviewPlan {
  startSec: 0;
  durationSec: number;
  bucketCount: number;
  channelIndices: number[];
}
```

**RecordingOverviewEntry** (interface) — [source](../src/features/waveform/recording-overview.ts)

```typescript
export interface RecordingOverviewEntry {
  /** Immutable after publication; incomplete entries contain no unread tail. */
  window: EnvelopeWindowData;
  totalDurationSec: number;
  complete: boolean;
  byteLength: number;
}
```

**RecordingOverviewCache** (class) — [source](../src/features/waveform/recording-overview.ts)

```typescript
export class RecordingOverviewCache {
  private readonly entries = new Map<SignalSource, RecordingOverviewEntry>();
  private retainedBytes = 0;
  private readonly maxBytes: number;

  /** Initializes the instance from the supplied arguments. */
  constructor(maxBytes = RECORDING_OVERVIEW_CACHE_BYTES) ;

  /** Returns the retained byte count. */
  get byteLength(): number ;
  /** Returns the current collection size. */
  get size(): number ;

  /** Returns the requested entry. */
  get(source: SignalSource): RecordingOverviewEntry | undefined ;

  /**
   * Publishes only shape-checked all-channel prefixes or complete indexes.
   * A stale shorter prefix cannot replace newer coverage, and an incomplete
   * snapshot cannot replace a complete index. Rejection leaves the old cache
   * untouched; callers may continue ordinary loading after a false result.
   */
  put(source: SignalSource, window: EnvelopeWindowData, options: { complete: boolean }): boolean ;

  /** Clears the owned collection. */
  clear(): void ;
}
```

**SessionOverviewBar** (interface) — [source](../src/features/waveform/session-overview.ts)

```typescript
export interface SessionOverviewBar {
  startSec: number;
  endSec: number;
  /** Raw maximum minus minimum over this bin; null means not fully known. */
  peakToPeak: number | null;
  /** Linear fraction of scaleMax, not a clinical sensitivity or seizure score. */
  heightFraction: number | null;
  state: "ready" | "partial" | "gap" | "unread";
}
```

**SessionOverview** (interface) — [source](../src/features/waveform/session-overview.ts)

```typescript
export interface SessionOverview {
  bars: SessionOverviewBar[];
  status: "ready" | "partial" | "loading" | "unavailable";
  channelIndex: number | null;
  channelLabel: string | null;
  channelUnit: string | null;
  scaleMax: number | null;
  /** End of the indexed prefix, which can itself contain recording gaps. */
  coverageEndSec: number;
  coverageFraction: number;
  complete: boolean;
  description: string;
}
```

**SessionOverviewOptions** (interface) — [source](../src/features/waveform/session-overview.ts)

```typescript
export interface SessionOverviewOptions {
  durationSec: number;
  /** Prefer an explicit source EEG channel; omission uses the first index channel. */
  channelIndex?: number;
  barCount?: number;
  /** Distinguishes an index still being built from one unavailable/evicted. */
  loading?: boolean;
}
```

**TraceCenterWindow** (type) — [source](../src/features/waveform/trace-centering.ts)

```typescript
type TraceCenterWindow = {
  data: (Float32Array | Float64Array)[];
  traceBaselines: number[];
  recordingAnchored?: boolean;
  startSecs: number[];
  sampleRates: number[];
  envelopes: ({ startSec: number; bucketDurationSec: number; gaps: Uint8Array } | null)[];
  viewStart?: number;
  viewDuration?: number;
};
```

**WaveformCanvasInputs** (type) — [source](../src/features/waveform/use-waveform-canvas.ts)

```typescript
type WaveformCanvasInputs = {
  activeCandidateTime: number | null;
  activeCandidateVisible: boolean;
  activeSessionContentView: "recording" | "structure";
  canvasRef: RefObject<HTMLCanvasElement | null>;
  channelRowLayout: ChannelRowLayout;
  channelScrollOffsetRef: RefObject<number>;
  channelSelectionActive: boolean;
  display: DisplayWindow;
  displayAnnotations: Annotation[];
  displaySettingsKey: string;
  expandedChannels: boolean;
  focusedChannel: number;
  gain: number;
  hasRecording: boolean;
  labelLibrary: LabelLibrary;
  labelsVisible: boolean;
  legacyRawCountDisplay: boolean;
  markOnset: number | null;
  meta: RecordingMeta;
  montage: MontageMode;
  setWaveformWidth: Dispatch<SetStateAction<number>>;
  spectrogramChannels: number[];
  timebase: number;
  traceDisplayMode: TraceDisplayMode;
  viewStart: number;
  waveDrawRef: RefObject<() => void>;
  waveformFrameRef: RefObject<HTMLCanvasElement | null>;
  waveformScrollRef: RefObject<HTMLDivElement | null>;
  waveformVerticalViewport: NormalizedVerticalViewport | null;
  waveformWidthRef: RefObject<number>;
};
```

**TraceGeometryProjection** (interface) — [source](../src/features/waveform/waveform-geometry.ts)

```typescript
export interface TraceGeometryProjection {
  widthPx: number;
  rowHeightPx: number;
  /** Signal value placed at the vertical center of the row. */
  baseline: number;
  /** Positive screen pixels per signal unit. */
  pixelsPerUnit: number;
}
```

**WaveformGeometrySummary** (interface) — [source](../src/features/waveform/waveform-geometry.ts)

```typescript
export interface WaveformGeometrySummary {
  /** Finite points or vertical extrema strokes accepted by the path. */
  pointCount: number;
  /** Canvas moveTo calls needed to begin disconnected path runs. */
  moveCommands: number;
  /** Canvas lineTo calls emitted after moveTo. */
  lineCommands: number;
  /** Total absolute vertical travel after confinement to the channel row. */
  verticalTravelPx: number;
  /** Total Euclidean path/stroke length after confinement to the row. */
  strokeLengthPx: number;
  /** Longest single confined segment. */
  longestSegmentPx: number;
}
```

**WaveformGeometryBudget** (interface) — [source](../src/features/waveform/waveform-geometry.ts)

```typescript
export interface WaveformGeometryBudget {
  maxCommands: number;
  maxStrokeLengthPx: number;
}
```

**EnvelopeTraceRenderMode** (type) — [source](../src/features/waveform/waveform-geometry.ts)

```typescript
export type EnvelopeTraceRenderMode = "detailed" | "midpoint" | "grouped-extrema";
```

**GroupedExtremaVisitor** (type) — [source](../src/features/waveform/waveform-geometry.ts)

```typescript
export type GroupedExtremaVisitor = (
  startIndex: number,
  endIndex: number,
  minimum: number,
  maximum: number,
  interrupted: boolean,
  representativeMean: number,
) => void;
```

**NormalizedVerticalViewport** (interface) — [source](../src/features/waveform/waveform-viewport.ts)

```typescript
export interface NormalizedVerticalViewport {
  top: number;
  bottom: number;
}
```

**WindowTimeUnit** (type) — [source](../src/features/waveform/window-amount.ts)

```typescript
export type WindowTimeUnit = typeof WINDOW_TIME_UNITS[number];
```

**DisplayWindow** (type) — [source](../src/features/waveform/workspace-display.ts)

```typescript
export type DisplayWindow = {
  /** Wider prepared data used by continuously scrolling playback. */
  playbackBuffer?: boolean;
  /** Processing identity prevents old values appearing under newly selected controls. */
  settingsKey?: string;
  data: SignalSamples[];
  /** Recording references stay fixed during panning, progressive loads, and painting. */
  traceBaselines: number[];
  recordingAnchored?: boolean;
  /** Exact source extrema retained for clipping and dropout metadata. */
  envelopes: Array<{
    minima: SignalSamples;
    maxima: SignalSamples;
    gaps: Uint8Array;
    variation?: Float32Array;
    startSec: number;
    bucketDurationSec: number;
  } | null>;
  labels: string[];
  sampleRates: number[];
  sourceSampleRates: number[];
  sourceStartSampleIndices?: (number | null)[];
  timingConvention?: "matlab-window";
  /** Absolute time represented by sample zero for each displayed row. */
  startSecs: number[];
  units: string[];
  sourceIndices: number[][];
  primarySourceIndices: number[];
  warnings: string[];
  viewStart: number;
  /** Requested duration used to prepare this display, not an inferred sample count. */
  viewDuration?: number;
  flatlineRegions: Array<{ startSec: number; endSec: number }>;
  /** Only present while drawing a progressively indexed recording overview. */
  indexedThroughSec?: number;
  /** A coarse preview is usable while the requested finer grid is still loading. */
  refiningOverview?: boolean;
  processingThroughSec?: number;
  /** Absolute start of the unread tail, never represented as a flat signal. */
  unreadAfterSec?: number;
};
```

**InspectionBox** (type) — [source](../src/features/waveform/workspace-display.ts)

```typescript
export type InspectionBox = {
  dragged: boolean;
  start: number;
  end: number;
  startRow: number;
  endRow: number;
  top: number;
  bottom: number;
  channelLabels: string[];
  sourceIndices: number[];
};
```

**TraceDisplayMode** (type) — [source](../src/features/waveform/workspace-display.ts)

```typescript
export type TraceDisplayMode = "clamped" | "overlap";
```

**SpectrogramFrequencyRange** (type) — [source](../src/features/waveform/zoom-history.ts)

```typescript
export type SpectrogramFrequencyRange = { min: number; max: number };
```

**ZoomView** (type) — [source](../src/features/waveform/zoom-history.ts)

```typescript
export type ZoomView = ChannelLayoutView & {
  viewStart: number;
  timebase: number;
  gain: number;
  anatomicalGroups?: boolean;
  channelFitRestore?: ChannelLayoutView | null;
  frequencyRange: SpectrogramFrequencyRange;
};
```

**ZoomHistoryEntry** (type) — [source](../src/features/waveform/zoom-history.ts)

```typescript
export type ZoomHistoryEntry = { kind: "zoom"; before: ZoomView; after: ZoomView; boxAction?: "in" | "out" };
```

**ZoomGestureState** (type) — [source](../src/features/waveform/zoom-history.ts)

```typescript
export type ZoomGestureState = { entry?: ZoomHistoryEntry; group?: string; lastAt?: number };
```

</details>

<details>
<summary>src/features/workspace (34 declarations)</summary>

```mermaid
classDiagram
  class T0["FileStructureNode"]
  <<type>> T0
  class T1["ResourceCacheUsage"]
  <<type>> T1
  class T2["BrowserResourceUsage"]
  <<type>> T2
  class T3["PerformanceWithMemory"]
  <<type>> T3
  class T4["ShortcutAction"]
  <<type>> T4
  class T5["ShortcutScope"]
  <<type>> T5
  class T6["ControlBindings"]
  <<type>> T6
  class T7["KeyEvent"]
  <<type>> T7
  class T8["WorkspaceTab"]
  <<type>> T8
  class T9["InfoTab"]
  <<type>> T9
  class T10["LabelTab"]
  <<type>> T10
  class T11["WorkspaceToolId"]
  <<type>> T11
  T6 ..> T4 : type reference
```

```mermaid
classDiagram
  class T0["ToolbarToolId"]
  <<type>> T0
  class T1["PlacementIntent"]
  <<type>> T1
  class T2["AnnotationDragPatch"]
  <<type>> T2
  class T3["AnnotationSelectionBox"]
  <<type>> T3
  class T4["WavePointerState"]
  <<type>> T4
  class T5["Candidate"]
  <<type>> T5
  class T6["AnnotationHistorySnapshot"]
  <<type>> T6
  class T7["WorkspaceHistorySnapshot"]
  <<type>> T7
  class T8["MatlabExportIdentity"]
  <<type>> T8
  class T9["RawDatMapping"]
  <<type>> T9
  class T10["UploadErrorMessage"]
  <<type>> T10
  class T11["ImportChoice"]
  <<type>> T11
  T6 ..> T5 : type reference
  T7 ..> T6 : type reference
```

```mermaid
classDiagram
  class T0["DirectoryOpenRequest"]
  <<type>> T0
  class T1["DirectoryCatalog"]
  <<type>> T1
  class T2["DirectoryCatalogWorkspace"]
  <<type>> T2
  class T3["SourceImportContext"]
  <<type>> T3
  class T4["SessionTab"]
  <<type>> T4
  class T5["RawWindowCache"]
  <<type>> T5
  class T6["ProcessedWindowCache"]
  <<type>> T6
  class T7["EnvelopeWindowCache"]
  <<type>> T7
  class T8["SessionWorkspaceSnapshot"]
  <<type>> T8
  class T9["RecoveredProject"]
  <<type>> T9
  T6 ..> T5 : type reference
```

**FileStructureNode** (type) — [source](../src/features/workspace/recording-info-panels.tsx)

```typescript
type FileStructureNode = { title: string; detail: string };
```

**ResourceCacheUsage** (type) — [source](../src/features/workspace/resource-usage-panel.tsx)

```typescript
export type ResourceCacheUsage = {
  rawBytes: number;
  rawEntries: number;
  processedBytes: number;
  processedEntries: number;
  envelopeBytes: number;
  envelopeEntries: number;
};
```

**BrowserResourceUsage** (type) — [source](../src/features/workspace/resource-usage-panel.tsx)

```typescript
type BrowserResourceUsage = {
  heapUsedBytes: number | null;
  heapAllocatedBytes: number | null;
  heapLimitBytes: number | null;
  storageUsedBytes: number | null;
  storageQuotaBytes: number | null;
};
```

**PerformanceWithMemory** (type) — [source](../src/features/workspace/resource-usage-panel.tsx)

```typescript
type PerformanceWithMemory = Performance & {
  memory?: {
    usedJSHeapSize: number;
    totalJSHeapSize: number;
    jsHeapSizeLimit: number;
  };
};
```

**ShortcutAction** (type) — [source](../src/features/workspace/shortcuts.ts)

```typescript
export type ShortcutAction = typeof SHORTCUTS[number]["id"];
```

**ShortcutScope** (type) — [source](../src/features/workspace/shortcuts.ts)

```typescript
export type ShortcutScope = typeof SHORTCUTS[number]["scope"];
```

**ControlBindings** (type) — [source](../src/features/workspace/shortcuts.ts)

```typescript
export type ControlBindings = Record<ShortcutAction, string[]>;
```

**KeyEvent** (type) — [source](../src/features/workspace/shortcuts.ts)

```typescript
type KeyEvent = { key: string; code?: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean; isComposing?: boolean; getModifierState?(key: string): boolean };
```

**WorkspaceTab** (type) — [source](../src/features/workspace/workspace-layout.ts)

```typescript
export type WorkspaceTab = typeof WORKSPACE_TABS[number]["id"];
```

**InfoTab** (type) — [source](../src/features/workspace/workspace-layout.ts)

```typescript
export type InfoTab = typeof INFO_TABS[number]["id"];
```

**LabelTab** (type) — [source](../src/features/workspace/workspace-layout.ts)

```typescript
export type LabelTab = typeof LABEL_TABS[number]["id"];
```

**WorkspaceToolId** (type) — [source](../src/features/workspace/workspace-layout.ts)

```typescript
export type WorkspaceToolId = typeof WORKSPACE_TOOLS[number]["id"];
```

**ToolbarToolId** (type) — [source](../src/features/workspace/workspace-layout.ts)

```typescript
export type ToolbarToolId = WorkspaceToolId | `label:${string}`;
```

**PlacementIntent** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type PlacementIntent = "native" | "instance" | "windowed" | "context-instance" | "context-window";
```

**AnnotationDragPatch** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type AnnotationDragPatch = Pick<Annotation, "start" | "end" | "track" | "geometry">;
```

**AnnotationSelectionBox** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type AnnotationSelectionBox = { left: number; top: number; width: number; height: number };
```

**WavePointerState** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type WavePointerState = {
  pointerId: number;
  startX: number;
  startY: number;
  startTime: number;
  startRow: number;
  moved: boolean;
};
```

**Candidate** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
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
```

**AnnotationHistorySnapshot** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type AnnotationHistorySnapshot = {
  kind?: "annotation";
  annotations: Annotation[];
  candidates: Candidate[];
  activeCandidate: number;
};
```

**WorkspaceHistorySnapshot** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type WorkspaceHistorySnapshot = AnnotationHistorySnapshot | ZoomHistoryEntry;
```

**MatlabExportIdentity** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type MatlabExportIdentity = {
  patientId: string;
  matPath: string;
  dataDirectory: string;
  datFile: string;
};
```

**RawDatMapping** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type RawDatMapping = {
  sampleRate: number;
  channelCount: number;
  /** Blank preserves the headerless file as raw ADC counts. */
  physicalScale: number | "";
};
```

**UploadErrorMessage** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type UploadErrorMessage = {
  title: string;
  message: string;
  files: string[];
};
```

**ImportChoice** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type ImportChoice = "edf" | "mat" | "mat-dat";
```

**DirectoryOpenRequest** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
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
```

**DirectoryCatalog** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type DirectoryCatalog = { id: string; plan: DirectoryImportPlan; review?: Pick<ReviewWorkspace, "reviewerId" | "reviewSessionId" | "instanceId" | "blind"> };
```

**DirectoryCatalogWorkspace** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type DirectoryCatalogWorkspace = {
  sessions: Map<string, { sessionId: string; files: File[] }>;
  statuses: Record<string, DirectorySessionStatus>;
  eventRecovery?: Map<string, { key: string; duration: number; channelCount: number }>;
  review?: ReviewWorkspace;
  savedToDiskAt?: string;
};
```

**SourceImportContext** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type SourceImportContext = {
  csvReviewRows?: MatlabAnnotationRow[];
  primaryFile: File;
  uploadedFileInputs: File[];
  companionBundle: BidsCompanionBundle;
  importedAnnotations: Annotation[];
  companionMatFile?: File;
};
```

**SessionTab** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type SessionTab = {
  id: string;
  title: string;
  hasRecording: boolean;
  recoveryStatus: "saved" | "error";
  contentView: "recording" | "structure";
  directoryId?: string;
  directoryRecordingId?: string;
};
```

**RawWindowCache** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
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
```

**ProcessedWindowCache** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type ProcessedWindowCache = {
  raw: RawWindowCache;
  settingsKey: string;
  data: Float32Array[];
  sampleRates: number[];
  channelStartSecs: number[];
  factors: number[];
  byteLength: number;
};
```

**EnvelopeWindowCache** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type EnvelopeWindowCache = {
  source: SignalSource;
  channelKey: string;
  startSec: number;
  endSec: number;
  levels: EnvelopeWindowData[];
  byteLength: number;
};
```

**SessionWorkspaceSnapshot** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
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
```

**RecoveredProject** (type) — [source](../src/features/workspace/workspace.tsx)

```typescript
type RecoveredProject = {
  annotations: Annotation[];
  candidates: Candidate[];
  activeCandidate: number;
  reviewer: string | null;
  matlabExportIdentity: MatlabExportIdentity | null;
  recordingLabelsImported: boolean;
};
```

</details>

<details>
<summary>src/infrastructure/cloudflare (5 declarations)</summary>

```mermaid
classDiagram
  class T0["Fetcher"]
  <<interface>> T0
  class T1["D1PreparedStatement"]
  <<interface>> T1
  class T2["D1Database"]
  <<interface>> T2
  class T3["Env"]
  <<interface>> T3
  class T4["ExecutionContext"]
  <<interface>> T4
  T2 ..> T1 : type reference
  T3 ..> T0 : type reference
  T3 ..> T2 : type reference
```

**Fetcher** (interface) — [source](../src/infrastructure/cloudflare/env.d.ts)

```typescript
interface Fetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}
```

**D1PreparedStatement** (interface) — [source](../src/infrastructure/cloudflare/env.d.ts)

```typescript
interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
```

**D1Database** (interface) — [source](../src/infrastructure/cloudflare/env.d.ts)

```typescript
interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
  exec(query: string): Promise<unknown>;
  dump(): Promise<ArrayBuffer>;
}
```

**Env** (interface) — [source](../src/infrastructure/cloudflare/index.ts)

```typescript
interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}
```

**ExecutionContext** (interface) — [source](../src/infrastructure/cloudflare/index.ts)

```typescript
interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}
```

</details>

<details>
<summary>src/infrastructure/integrity (13 declarations)</summary>

```mermaid
classDiagram
  class T0["ScanHashPipeline"]
  <<interface>> T0
  class T1["HashResponse"]
  <<type>> T1
  class T2["PendingHash"]
  <<type>> T2
  class T3["WorkerHashPipeline"]
  class T4["HashRequest"]
  <<type>> T4
  class T5["EdfAnnotationPlan"]
  <<type>> T5
  class T6["HashRequest"]
  <<type>> T6
  class T7["HashResponse"]
  <<type>> T7
  class T8["HashWorkerResponse"]
  <<type>> T8
  class T9["SourceVerificationResult"]
  <<type>> T9
  class T10["SourceVerificationOptions"]
  <<type>> T10
  class T11["IncrementalSha256"]
  T2 ..> T1 : type reference
  T2 ..> T7 : type reference
  T3 ..> T0 : type reference
  T3 ..> T1 : type reference
  T3 ..> T2 : type reference
  T3 ..> T7 : type reference
  T6 ..> T5 : type reference
```

```mermaid
classDiagram
  class T0["Sha256BlobOptions"]
  <<type>> T0
```

**ScanHashPipeline** (interface) — [source](../src/infrastructure/integrity/scan-hash-worker-client.ts)

```typescript
export interface ScanHashPipeline {
  readonly workMs: number;
  /** Wait for the previous chunk, then enqueue this chunk and return before it is hashed. */
  write(bytes: Uint8Array): Promise<void>;
  hexDigest(): Promise<string>;
  dispose(): void;
}
```

**HashResponse** (type) — [source](../src/infrastructure/integrity/scan-hash-worker-client.ts)

```typescript
type HashResponse = { id: number; workMs: number; hash?: string; error?: string };
```

**PendingHash** (type) — [source](../src/infrastructure/integrity/scan-hash-worker-client.ts)

```typescript
type PendingHash = { id: number; resolve: (response: HashResponse) => void; reject: (error: Error) => void };
```

**WorkerHashPipeline** (class) — [source](../src/infrastructure/integrity/scan-hash-worker-client.ts)

```typescript
class WorkerHashPipeline implements ScanHashPipeline {
  workMs = 0;
  private nextId = 0;
  private pending: PendingHash | undefined;
  private previous: Promise<HashResponse> | undefined;
  private failure: Error | undefined;
  private readonly worker: Worker;

  /** Initializes the instance from the supplied arguments. */
  constructor(worker: Worker) ;

  /** Waits until the hash worker accepts requests. */
  async ready() ;

  /** Queues a copied byte buffer after the previous hash update completes. */
  async write(bytes: Uint8Array) ;

  /** Returns the completed hash as hexadecimal text. */
  async hexDigest() ;

  /** Releases resources owned by this instance. */
  dispose() ;

  /** Stores the worker failure and rejects its pending request. */
  private fail(error: Error) ;

  /** Sends an ordered hash request and retains any asynchronous failure. */
  private send(type: "ready" | "update" | "digest", buffer?: ArrayBuffer) ;
}
```

**HashRequest** (type) — [source](../src/infrastructure/integrity/scan-hash-worker.ts)

```typescript
type HashRequest = { id: number; type: "ready" | "update" | "digest"; buffer?: ArrayBuffer };
```

**EdfAnnotationPlan** (type) — [source](../src/infrastructure/integrity/source-hash-worker.ts)

```typescript
type EdfAnnotationPlan = {
  headerBytes: number;
  dataRecordCount: number;
  bytesPerDataRecord: number;
  signals: Array<{ byteOffsetInRecord: number; byteLength: number }>;
};
```

**HashRequest** (type) — [source](../src/infrastructure/integrity/source-hash-worker.ts)

```typescript
type HashRequest = { blob: Blob; edfAnnotationPlan?: EdfAnnotationPlan };
```

**HashResponse** (type) — [source](../src/infrastructure/integrity/source-hash-worker.ts)

```typescript
type HashResponse =
  | { type: "progress"; bytesHashed: number; totalBytes: number }
  | { type: "complete"; hash: string; edfAnnotations?: { events: SourceEvent[]; warnings: string[] } }
  | { type: "error"; message: string };
```

**HashWorkerResponse** (type) — [source](../src/infrastructure/integrity/source-integrity-worker-client.ts)

```typescript
type HashWorkerResponse =
  | { type: "progress"; bytesHashed: number; totalBytes: number }
  | { type: "complete"; hash: string; edfAnnotations?: { events: SourceEvent[]; warnings: string[] } }
  | { type: "error"; message: string };
```

**SourceVerificationResult** (type) — [source](../src/infrastructure/integrity/source-integrity-worker-client.ts)

```typescript
export type SourceVerificationResult = {
  hash: string;
  edfAnnotations?: { events: SourceEvent[]; warnings: string[] };
};
```

**SourceVerificationOptions** (type) — [source](../src/infrastructure/integrity/source-integrity-worker-client.ts)

```typescript
export type SourceVerificationOptions = Sha256BlobOptions & {
  edfHeader?: EDFHeader;
  fallbackToMainThread?: boolean;
};
```

**IncrementalSha256** (class) — [source](../src/infrastructure/integrity/source-integrity.ts)

```typescript
export class IncrementalSha256 {
  private readonly state = new Uint32Array([
    0x6a09e667,
    0xbb67ae85,
    0x3c6ef372,
    0xa54ff53a,
    0x510e527f,
    0x9b05688c,
    0x1f83d9ab,
    0x5be0cd19,
  ]);

  private readonly partialBlock = new Uint8Array(SHA256_BLOCK_BYTES);
  private readonly schedule = new Uint32Array(64);
  private partialLength = 0;
  private byteLengthLow = 0;
  private byteLengthHigh = 0;
  private result: Uint8Array | undefined;

  /** Feeds source bytes into the incremental SHA-256 state before finalization. */
  update(data: ArrayBuffer | ArrayBufferView) ;

  /** Finalizes SHA-256 padding and returns an independent digest copy. */
  digest() ;

  /** Returns the completed hash as hexadecimal text. */
  hexDigest() ;

  /** Updates SHA-256 state with one 64-byte block. */
  private compress(input: Uint8Array, offset: number) ;
}
```

**Sha256BlobOptions** (type) — [source](../src/infrastructure/integrity/source-integrity.ts)

```typescript
export type Sha256BlobOptions = {
  chunkSizeBytes?: number;
  signal?: AbortSignal;
  onProgress?: (bytesHashed: number, totalBytes: number) => void;
};
```

</details>

<details>
<summary>src/infrastructure/recordings (75 declarations)</summary>

```mermaid
classDiagram
  class T0["UploadedFileRole"]
  <<type>> T0
  class T1["UploadedFileStatus"]
  <<type>> T1
  class T2["UploadedFileRecord"]
  <<interface>> T2
  class T3["BidsTableSummary"]
  <<interface>> T3
  class T4["BidsChannelRecord"]
  <<interface>> T4
  class T5["BidsEventRecord"]
  <<interface>> T5
  class T6["BidsCompanionBundle"]
  <<interface>> T6
  class T7["CompanionAnalysisOptions"]
  <<interface>> T7
  class T8["DetectedRecordingType"]
  <<type>> T8
  class T9["RecordingChannelModality"]
  <<type>> T9
  class T10["RecordingTypeEvidence"]
  <<interface>> T10
  class T11["ParsedBidsName"]
  <<type>> T11
  T2 ..> T0 : type reference
  T2 ..> T1 : type reference
  T6 ..> T2 : type reference
  T6 ..> T3 : type reference
  T6 ..> T4 : type reference
  T6 ..> T5 : type reference
  T6 ..> T8 : type reference
  T10 ..> T4 : type reference
```

```mermaid
classDiagram
  class T0["ParsedTsv"]
  <<type>> T0
  class T1["RecordingFormat"]
  <<type>> T1
  class T2["RecordingMeta"]
  <<interface>> T2
  class T3["WindowData"]
  <<interface>> T3
  class T4["SignalReadOptions"]
  <<interface>> T4
  class T5["EnvelopeWindowData"]
  <<interface>> T5
  class T6["EnvelopeReadOptions"]
  <<interface>> T6
  class T7["SignalSource"]
  <<interface>> T7
  class T8["SourceEvent"]
  <<interface>> T8
  class T9["SignalErrorCode"]
  <<type>> T9
  class T10["SignalFileError"]
  class T11["NormalizedWindow"]
  <<interface>> T11
  T2 ..> T1 : type reference
  T5 ..> T3 : type reference
  T6 ..> T4 : type reference
  T6 ..> T5 : type reference
  T7 ..> T2 : type reference
  T7 ..> T3 : type reference
  T7 ..> T4 : type reference
  T7 ..> T5 : type reference
  T7 ..> T6 : type reference
  T10 ..> T9 : type reference
```

```mermaid
classDiagram
  class T0["DemoSourceOptions"]
  <<interface>> T0
  class T1["DemoSource"]
  class T2["EDFSignalHeader"]
  <<interface>> T2
  class T3["EDFHeader"]
  <<interface>> T3
  class T4["EDFUnitNormalization"]
  <<interface>> T4
  class T5["EDFSourceOptions"]
  <<interface>> T5
  class T6["EDFSource"]
  class T7["RawDatSourceOptions"]
  <<interface>> T7
  class T8["RawDatSource"]
  class T9["MatTag"]
  <<interface>> T9
  class T10["MatNumericDescriptor"]
  <<interface>> T10
  class T11["MatStringDescriptor"]
  <<interface>> T11
  T1 ..> T0 : type reference
  T3 ..> T2 : type reference
  T6 ..> T2 : type reference
  T6 ..> T3 : type reference
  T6 ..> T5 : type reference
  T8 ..> T7 : type reference
```

```mermaid
classDiagram
  class T0["MatParseContext"]
  <<interface>> T0
  class T1["LegacyMatMetadata"]
  <<interface>> T1
  class T2["MatSourceOptions"]
  <<interface>> T2
  class T3["Mat73Source"]
  class T4["MatSource"]
  class T5["MatRecordingInspection"]
  <<type>> T5
  class T6["ClinicalDecimationFactor"]
  <<type>> T6
  class T7["ClinicalDisplayTrace"]
  <<interface>> T7
  class T8["ClinicalDisplaySignals"]
  <<interface>> T8
  class T9["EnvelopeAccumulator"]
  <<type>> T9
  class T10["RawFlatlineInterval"]
  <<interface>> T10
  class T11["FlatlineDisplayRegion"]
  <<interface>> T11
  T3 ..> T2 : type reference
  T4 ..> T0 : type reference
  T4 ..> T2 : type reference
  T4 ..> T3 : type reference
  T4 ..> T5 : type reference
  T5 ..> T1 : type reference
  T5 ..> T3 : type reference
  T5 ..> T4 : type reference
  T7 ..> T6 : type reference
```

```mermaid
classDiagram
  class T0["RawFlatlineDetectionOptions"]
  <<interface>> T0
  class T1["EnvelopeFlatlineDetectionOptions"]
  <<interface>> T1
  class T2["ChannelFlatlineInterval"]
  <<interface>> T2
  class T3["DisplayFilterSettings"]
  <<interface>> T3
  class T4["BiquadCoefficients"]
  <<interface>> T4
  class T5["MontageMode"]
  <<type>> T5
  class T6["SignalSamples"]
  <<type>> T6
  class T7["MontageResult"]
  <<interface>> T7
  class T8["ExcludedChannelSet"]
  <<type>> T8
  class T9["MatlabAnatomicalChannel"]
  <<interface>> T9
  class T10["FileWindowWorkerOptions"]
  <<interface>> T10
  class T11["FileWindowWorkerRequest"]
  <<type>> T11
  T7 ..> T5 : type reference
  T7 ..> T6 : type reference
```

```mermaid
classDiagram
  class T0["FileWindowWorkerResponse"]
  <<type>> T0
  class T1["FileWindowFormat"]
  <<type>> T1
  class T2["FileWindowProgressPhase"]
  <<type>> T2
  class T3["FileWindowDecoder"]
  <<type>> T3
  class T4["FileWindowRequestBase"]
  <<interface>> T4
  class T5["EDFFileWindowRequest"]
  <<interface>> T5
  class T6["RawDatFileWindowRequest"]
  <<interface>> T6
  class T7["FileWindowBuildRequest"]
  <<type>> T7
  class T8["FileWindowProgress"]
  <<interface>> T8
  class T9["FileWindowMetrics"]
  <<interface>> T9
  class T10["FileWindowBuildResult"]
  <<interface>> T10
  class T11["FileWindowBuildHooks"]
  <<interface>> T11
  T0 ..> T8 : type reference
  T0 ..> T10 : type reference
  T5 ..> T4 : type reference
  T6 ..> T4 : type reference
  T7 ..> T5 : type reference
  T7 ..> T6 : type reference
  T8 ..> T1 : type reference
  T8 ..> T2 : type reference
  T9 ..> T3 : type reference
  T9 ..> T8 : type reference
  T10 ..> T9 : type reference
  T11 ..> T8 : type reference
```

```mermaid
classDiagram
  class T0["NormalizedWindow"]
  <<interface>> T0
  class T1["OutputChannel"]
  <<interface>> T1
  class T2["LocalFile"]
  <<type>> T2
```

**UploadedFileRole** (type) — [source](../src/infrastructure/recordings/bids-companions.ts)

```typescript
export type UploadedFileRole =
  | "recording"
  | "recording-companion"
  | "metadata"
  | "events"
  | "channels"
  | "electrodes"
  | "table"
  | "other";
```

**UploadedFileStatus** (type) — [source](../src/infrastructure/recordings/bids-companions.ts)

```typescript
export type UploadedFileStatus = "primary" | "applied" | "catalogued" | "available" | "error";
```

**UploadedFileRecord** (interface) — [source](../src/infrastructure/recordings/bids-companions.ts)

```typescript
export interface UploadedFileRecord {
  key: string;
  name: string;
  path: string;
  size: number;
  lastModified: number;
  extension: string;
  role: UploadedFileRole;
  status: UploadedFileStatus;
  detail: string;
}
```

**BidsTableSummary** (interface) — [source](../src/infrastructure/recordings/bids-companions.ts)

```typescript
export interface BidsTableSummary {
  path: string;
  kind: string;
  columns: string[];
  rowCount: number;
  applied: boolean;
}
```

**BidsChannelRecord** (interface) — [source](../src/infrastructure/recordings/bids-companions.ts)

```typescript
export interface BidsChannelRecord {
  name: string;
  type: string;
  units: string;
  description: string;
  samplingFrequency: number | null;
  reference: string;
}
```

**BidsEventRecord** (interface) — [source](../src/infrastructure/recordings/bids-companions.ts)

```typescript
export interface BidsEventRecord {
  id: string;
  sourcePath: string;
  rowIndex: number;
  onset: number;
  duration: number;
  label: string;
  description: string;
  channels: string[];
  values: Record<string, string>;
}
```

**BidsCompanionBundle** (interface) — [source](../src/infrastructure/recordings/bids-companions.ts)

```typescript
export interface BidsCompanionBundle {
  files: UploadedFileRecord[];
  metadata: Record<string, unknown>;
  metadataSources: string[];
  tables: BidsTableSummary[];
  channels: BidsChannelRecord[];
  events: BidsEventRecord[];
  subjectId: string | null;
  sessionId: string | null;
  recordingType: DetectedRecordingType | null;
  warnings: string[];
}
```

**CompanionAnalysisOptions** (interface) — [source](../src/infrastructure/recordings/bids-companions.ts)

```typescript
export interface CompanionAnalysisOptions {
  recordingFile?: File | null;
  channelCount?: number;
  channelLabels?: readonly string[];
}
```

**DetectedRecordingType** (type) — [source](../src/infrastructure/recordings/bids-companions.ts)

```typescript
export type DetectedRecordingType =
  | "Scalp EEG"
  | "SEEG / iEEG"
  | "Simultaneous scalp + iEEG"
  | "Unknown recording type";
```

**RecordingChannelModality** (type) — [source](../src/infrastructure/recordings/bids-companions.ts)

```typescript
export type RecordingChannelModality = "scalp" | "intracranial" | "unknown";
```

**RecordingTypeEvidence** (interface) — [source](../src/infrastructure/recordings/bids-companions.ts)

```typescript
export interface RecordingTypeEvidence {
  recordingPath?: string;
  metadata?: Readonly<Record<string, unknown>>;
  channels?: readonly Pick<BidsChannelRecord, "name" | "type">[];
  channelLabels?: readonly string[];
}
```

**ParsedBidsName** (type) — [source](../src/infrastructure/recordings/bids-companions.ts)

```typescript
type ParsedBidsName = {
  entities: Record<string, string>;
  suffix: string;
};
```

**ParsedTsv** (type) — [source](../src/infrastructure/recordings/bids-companions.ts)

```typescript
type ParsedTsv = {
  columns: string[];
  rows: Array<Record<string, string>>;
};
```

**RecordingFormat** (type) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export type RecordingFormat =
  | "demo"
  | "edf"
  | "edf+"
  | "mat-v5"
  | "mat-v7.3"
  | "raw-int16-le";
```

**RecordingMeta** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface RecordingMeta {
  id: string;
  name: string;
  /** Compatibility alias used throughout the viewer UI. */
  fileName: string;
  format: RecordingFormat;
  durationSec: number;
  channelCount: number;
  channelLabels: string[];
  channelUnits: string[];
  /** Compatibility alias for channelUnits. */
  units: string[];
  sampleRates: number[];
  /** Nominal/default display rate (the first signal rate for mixed-rate EDF). */
  sampleRate: number;
  /** Conservative source-channel indices recommended for the initial display. */
  recommendedDisplayChannels?: number[];
  byteLength?: number;
  patientId?: string;
  recordingId?: string;
  startedAt?: Date;
  /** ISO timestamp compatibility alias for serializable exports. */
  startDateTime?: string;
  warnings: string[];
  assumptions?: string[];
  details?: Readonly<Record<string, string | number | boolean>>;
}
```

**WindowData** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface WindowData {
  /** Channel-major physical samples. */
  data: Float32Array[];
  /** One sample rate for each returned channel. */
  sampleRates: number[];
  /** Absolute time of the first returned sample for each channel. */
  channelStartSecs: number[];
  startSec: number;
  durationSec: number;
  channelIndices: number[];
  channelLabels: string[];
  channelUnits: string[];
}
```

**SignalReadOptions** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface SignalReadOptions {
  /** Stops a superseded file-backed read between bounded chunks. */
  signal?: AbortSignal;
}
```

**EnvelopeWindowData** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface EnvelopeWindowData extends WindowData {
  minima: Float32Array[];
  maxima: Float32Array[];
  gaps: Uint8Array[];
  /** Sum of absolute sample-to-sample changes inside each bucket. */
  variation?: Float32Array[];
  bucketDurationSec: number;
}
```

**EnvelopeReadOptions** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface EnvelopeReadOptions extends SignalReadOptions {
  /** Opt-in minimum delay between independently owned, complete-prefix previews. */
  overviewIntervalMs?: number;
  /** Preview data is exact only for its returned time range, never unread future data. */
  onOverview?: (window: EnvelopeWindowData) => void;
}
```

**SignalSource** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface SignalSource {
  readonly meta: RecordingMeta;
  /** Release an unopened/rejected worker-backed source. */
  dispose?(): void;
  /** Known recording-system labels; never implies machine versus human authorship. */
  readonly recordingLabels?: readonly RecordingLabel[];
  getWindow(
    startSec: number,
    durationSec: number,
    channelIndices?: readonly number[],
    options?: SignalReadOptions,
  ): Promise<WindowData>;
  getEnvelopeWindow?(
    startSec: number,
    durationSec: number,
    bucketCount: number,
    channelIndices?: readonly number[],
    options?: EnvelopeReadOptions,
  ): Promise<EnvelopeWindowData>;
}
```

**SourceEvent** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface SourceEvent {
  label: string;
  timeSec: number;
  durationSec?: number;
  source: "edf+" | "mat";
}
```

**SignalErrorCode** (type) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export type SignalErrorCode =
  | "UNSUPPORTED_FORMAT"
  | "INVALID_HEADER"
  | "TRUNCATED_FILE"
  | "INVALID_WINDOW"
  | "DECOMPRESSION_UNAVAILABLE"
  | "NO_SIGNAL_MATRIX";
```

**SignalFileError** (class) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export class SignalFileError extends Error {
  readonly code: SignalErrorCode;

  /** Initializes the instance from the supplied arguments. */
  constructor(code: SignalErrorCode, message: string, options?: ErrorOptions) ;
}
```

**NormalizedWindow** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
interface NormalizedWindow {
  startSec: number;
  endSec: number;
  durationSec: number;
  channelIndices: number[];
}
```

**DemoSourceOptions** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface DemoSourceOptions {
  name?: string;
  durationSec?: number;
  sampleRate?: number;
  channelLabels?: readonly string[];
  lineFrequency?: 50 | 60;
}
```

**DemoSource** (class) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export class DemoSource implements SignalSource {
  readonly meta: RecordingMeta;
  private readonly lineFrequency: 50 | 60;

  /** Initializes the instance from the supplied arguments. */
  constructor(options: DemoSourceOptions = {}) ;

  /** Returns the window. */
  async getWindow(
    startSec: number,
    durationSec: number,
    channelIndices?: readonly number[],
    options: SignalReadOptions = {},
  ): Promise<WindowData> ;
}
```

**EDFSignalHeader** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface EDFSignalHeader {
  index: number;
  label: string;
  transducer: string;
  physicalDimension: string;
  physicalMinimum: number;
  physicalMaximum: number;
  digitalMinimum: number;
  digitalMaximum: number;
  prefilter: string;
  samplesPerRecord: number;
  sampleRate: number;
  reserved: string;
  isAnnotation: boolean;
  byteOffsetInRecord: number;
}
```

**EDFHeader** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface EDFHeader {
  version: string;
  patientIdentification: string;
  recordingIdentification: string;
  startDateText: string;
  startTimeText: string;
  startedAt?: Date;
  headerBytes: number;
  reserved: string;
  declaredDataRecordCount: number;
  dataRecordCount: number;
  dataRecordDurationSec: number;
  signalCount: number;
  signals: EDFSignalHeader[];
  bytesPerDataRecord: number;
  isEDFPlus: boolean;
  isDiscontinuous: boolean;
  warnings: string[];
}
```

**EDFUnitNormalization** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface EDFUnitNormalization {
  /** Unit exposed to the display and exported window metadata. */
  unit: string;
  /** Multiplier applied after EDF digital-to-physical calibration. */
  scale: number;
  isVoltage: boolean;
}
```

**EDFSourceOptions** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface EDFSourceOptions {
  /** Defaults to true. Interactive imports can read the header before annotation metadata. */
  parseAnnotations?: boolean;
}
```

**EDFSource** (class) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export class EDFSource implements SignalSource {
  readonly meta: RecordingMeta;
  readonly header: EDFHeader;
  readonly events: SourceEvent[];
  private readonly file: File;
  private readonly displaySignals: EDFSignalHeader[];
  private readonly physicalUnitScaleBySignalIndex: number[];
  private annotationsLoaded: boolean;
  private annotationLoadPromise: Promise<readonly SourceEvent[]> | null = null;

  /** Initializes the instance from the supplied arguments. */
  private constructor(
    file: File,
    header: EDFHeader,
    events: SourceEvent[],
    annotationWarnings: string[],
    annotationsLoaded: boolean,
  ) ;

  /** Constructs the source using the supplied metadata. */
  static async create(file: File, options: EDFSourceOptions = {}): Promise<EDFSource> ;

  /**
   * Read-only access for the dedicated envelope worker. The browser still owns
   * the local File; passing it to a worker does not upload or duplicate the
   * recording and lets decoding stay off the UI thread.
   */
  get sourceBlob(): Blob ;

  /** Loads the annotations. */
  async loadAnnotations(options: SignalReadOptions = {}): Promise<readonly SourceEvent[]> ;

  /** Applies the verified annotations. */
  applyVerifiedAnnotations(events: readonly SourceEvent[], warnings: readonly string[] = []) ;

  /** Returns the window. */
  async getWindow(
    startSec: number,
    durationSec: number,
    channelIndices?: readonly number[],
    options: SignalReadOptions = {},
  ): Promise<WindowData> ;

  /** Returns the envelope window. */
  async getEnvelopeWindow(
    startSec: number,
    durationSec: number,
    bucketCount: number,
    channelIndices?: readonly number[],
    options: SignalReadOptions = {},
  ): Promise<EnvelopeWindowData> ;
}
```

**RawDatSourceOptions** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface RawDatSourceOptions {
  sampleRate: number;
  channelCount: number;
  channelLabels?: readonly string[];
  /** Physical units per digital count. May be scalar or one value per channel. */
  physicalScale?: number | readonly number[];
  /** Physical offset after scaling. May be scalar or one value per channel. */
  physicalOffset?: number | readonly number[];
  channelUnits?: string | readonly string[];
  name?: string;
  warnings?: readonly string[];
  assumptions?: readonly string[];
  recordingLabels?: readonly RecordingLabel[];
}
```

**RawDatSource** (class) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export class RawDatSource implements SignalSource {
  readonly meta: RecordingMeta;
  readonly recordingLabels: readonly RecordingLabel[];
  private readonly file: File;
  private readonly scale: number[];
  private readonly physicalOffset: number[];
  private readonly totalSamples: number;

  /** Initializes the instance from the supplied arguments. */
  private constructor(file: File, options: RawDatSourceOptions) ;

  /** Constructs the source using the supplied metadata. */
  static async create(file: File, options: RawDatSourceOptions): Promise<RawDatSource> ;

  /** Serializable inputs used by the dedicated DAT envelope worker. */
  get envelopeWorkerSource() ;

  /** Returns the window. */
  async getWindow(
    startSec: number,
    durationSec: number,
    channelIndices?: readonly number[],
    options: SignalReadOptions = {},
  ): Promise<WindowData> ;

  /** Returns the envelope window. */
  async getEnvelopeWindow(
    startSec: number,
    durationSec: number,
    bucketCount: number,
    channelIndices?: readonly number[],
    options: SignalReadOptions = {},
  ): Promise<EnvelopeWindowData> ;
}
```

**MatTag** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
interface MatTag {
  type: number;
  byteLength: number;
  data: Uint8Array;
  nextOffset: number;
  small: boolean;
}
```

**MatNumericDescriptor** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
interface MatNumericDescriptor {
  name: string;
  dimensions: number[];
  elementCount: number;
  dataType: number;
  bytes: Uint8Array;
  littleEndian: boolean;
  complex: boolean;
}
```

**MatStringDescriptor** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
interface MatStringDescriptor {
  name: string;
  dimensions: number[];
  values: string[];
}
```

**MatParseContext** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
interface MatParseContext {
  littleEndian: boolean;
  numeric: MatNumericDescriptor[];
  strings: MatStringDescriptor[];
  structures: Array<{ name: string; fieldNames: string[]; elementCount: number }>;
  warnings: string[];
}
```

**LegacyMatMetadata** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface LegacyMatMetadata {
  sampleRate?: number;
  channelCount?: number;
  /** Number of Channel struct entries, independent of the number of decoded text rows. */
  channelEntryCount?: number;
  channelLabels: string[];
  events: Array<{ label: string; timeSec: number }>;
  /** All occurrences, including non-seizure labels and extended intervals. */
  recordingLabels: RecordingLabel[];
  warnings: string[];
}
```

**MatSourceOptions** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface MatSourceOptions {
  /** Overrides a scalar Fs/sample_rate variable found in the file. */
  sampleRate?: number;
  channelLabels?: readonly string[];
  channelUnits?: string | readonly string[];
}
```

**Mat73Source** (class) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export class Mat73Source implements SignalSource {
  readonly meta: RecordingMeta;
  readonly matrixName: string;
  private readonly client: Mat73WorkerClient;
  private readonly sampleCount: number;

  /** Releases resources owned by this instance. */
  dispose(): void ;

  /** Initializes the instance from the supplied arguments. */
  private constructor(
    file: File,
    client: Mat73WorkerClient,
    opened: Awaited<ReturnType<typeof Mat73WorkerClient.create>>["metadata"],
    options: MatSourceOptions,
  ) ;

  /** Constructs the source using the supplied metadata. */
  static async create(file: File, options: MatSourceOptions = {}) ;

  /** Returns the window. */
  async getWindow(
    startSec: number,
    durationSec: number,
    channelIndices?: readonly number[],
    options: SignalReadOptions = {},
  ): Promise<WindowData> ;

  /** Returns the envelope window. */
  async getEnvelopeWindow(
    startSec: number,
    durationSec: number,
    bucketCount: number,
    channelIndices?: readonly number[],
    options: EnvelopeReadOptions = {},
  ): Promise<EnvelopeWindowData> ;
}
```

**MatSource** (class) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export class MatSource implements SignalSource {
  readonly meta: RecordingMeta;
  readonly recordingLabels: readonly RecordingLabel[];
  readonly matrixName: string;
  private readonly data: Float32Array[];

  /** Initializes the instance from the supplied arguments. */
  private constructor(
    file: File,
    descriptor: MatNumericDescriptor,
    decoded: ReturnType<typeof decodeMatSignalMatrix>,
    sampleRate: number,
    sampleRateSource: string,
    options: MatSourceOptions,
    parserWarnings: string[],
    recordingLabels: readonly RecordingLabel[],
  ) ;

  /** Constructs the source using the supplied metadata. */
  static async create(file: File, options: MatSourceOptions = {}): Promise<MatSource | Mat73Source> ;

  /** Identifies legacy metadata before choosing a waveform matrix, decoding Level-5 data only once. */
  static async inspectRecording(file: File, options: MatSourceOptions = {}): Promise<MatRecordingInspection> ;

  /** Constructs from the parsed context. */
  private static fromParsedContext(file: File, context: MatParseContext, options: MatSourceOptions): MatSource ;

  /** Returns the window. */
  async getWindow(
    startSec: number,
    durationSec: number,
    channelIndices?: readonly number[],
  ): Promise<WindowData> ;

  /**
   * Builds exact overview extrema directly from decoded MAT samples without
   * copying the full requested window. Bounded batches yield to navigation and
   * cancellation; only screen-resolution accumulators are allocated. Each time
   * chunk covers every selected channel before publishing a completed prefix.
   */
  async getEnvelopeWindow(
    startSec: number,
    durationSec: number,
    bucketCount: number,
    channelIndices?: readonly number[],
    options: EnvelopeReadOptions = {},
  ): Promise<EnvelopeWindowData> ;
}
```

**MatRecordingInspection** (type) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export type MatRecordingInspection =
  | { kind: "legacy"; metadata: LegacyMatMetadata }
  | { kind: "standalone"; source: MatSource | Mat73Source };
```

**ClinicalDecimationFactor** (type) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export type ClinicalDecimationFactor = 1 | 2;
```

**ClinicalDisplayTrace** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface ClinicalDisplayTrace {
  data: Float32Array;
  sampleRate: number;
  factor: ClinicalDecimationFactor;
  /** Local input offset retained first so factor-2 output stays on global even samples. */
  retainedInputSampleOffset: 0 | 1;
  /** Recording-global source sample represented by output sample zero. */
  outputStartSampleIndex: number;
  /** Output sample-zero offset relative to this input window's source origin. */
  outputStartOffsetSec: number;
  /** Fixed input-rate delay removed before the 2× output is retained. */
  compensatedGroupDelaySamples: number;
  /** Time correction for the retained filtered samples before pairing with source time. */
  retainedSampleTimeCorrectionSec: number;
}
```

**ClinicalDisplaySignals** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface ClinicalDisplaySignals {
  data: Float32Array[];
  sampleRates: number[];
  factors: number[];
  retainedInputSampleOffsets: Array<0 | 1>;
  outputStartSampleIndices: number[];
  outputStartOffsetSecs: number[];
  compensatedGroupDelaySamples: number[];
  retainedSampleTimeCorrectionSec: number[];
}
```

**EnvelopeAccumulator** (type) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
type EnvelopeAccumulator = {
  minima: Float32Array;
  maxima: Float32Array;
  gaps: Uint8Array;
  data: Float32Array;
  variation: Float32Array;
  counts: Uint32Array;
  previousBucket: number;
  previousValue: number;
};
```

**RawFlatlineInterval** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface RawFlatlineInterval {
  startSec: number;
  endSec: number;
  durationSec: number;
  minimumFlatChannelCount: number;
  totalChannelCount: number;
}
```

**FlatlineDisplayRegion** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface FlatlineDisplayRegion {
  startSec: number;
  endSec: number;
}
```

**RawFlatlineDetectionOptions** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface RawFlatlineDetectionOptions {
  startSec?: number;
  /** Optional absolute origin for each channel when raw windows are offset. */
  channelStartSecs?: readonly number[];
  thresholdFraction?: number;
  minimumDurationSec?: number;
  absoluteTolerance?: number;
}
```

**EnvelopeFlatlineDetectionOptions** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface EnvelopeFlatlineDetectionOptions {
  startSec?: number;
  thresholdFraction?: number;
  minimumDurationSec?: number;
  absoluteTolerance?: number;
}
```

**ChannelFlatlineInterval** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
interface ChannelFlatlineInterval {
  startSec: number;
  endSec: number;
}
```

**DisplayFilterSettings** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface DisplayFilterSettings {
  enabled: boolean;
  highPassHz: number;
  lowPassHz: number;
  /** Zero disables the line-frequency notch. */
  notchHz: 0 | 50 | 60;
  notchQ?: number;
  /** Forward-backward filtering removes display phase delay. Defaults to true. */
  zeroPhase?: boolean;
}
```

**BiquadCoefficients** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
interface BiquadCoefficients {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}
```

**MontageMode** (type) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export type MontageMode = "referential" | "average" | "average-reference" | "bipolar";
```

**SignalSamples** (type) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export type SignalSamples = Float32Array | Float64Array;
```

**MontageResult** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
export interface MontageResult<T extends SignalSamples = Float32Array> {
  data: T[];
  labels: string[];
  /** Optional compatibility field; callers may retain source window rates. */
  sampleRates?: number[];
  /** Absolute time represented by sample zero of each returned channel. */
  sampleStartSecs?: number[];
  /** Original zero-based source indices contributing to each derived channel. */
  sourceIndices: number[][];
  /** Source index represented by the row before any reference contribution. */
  primarySourceIndices: number[];
  mode: MontageMode;
  warnings: string[];
}
```

**ExcludedChannelSet** (type) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
type ExcludedChannelSet = ReadonlySet<number | string>;
```

**MatlabAnatomicalChannel** (interface) — [source](../src/infrastructure/recordings/eeg-core.ts)

```typescript
interface MatlabAnatomicalChannel {
  sourceIndex: number;
  actualLabel: string;
  group: string;
  contactText: string;
}
```

**FileWindowWorkerOptions** (interface) — [source](../src/infrastructure/recordings/file-window-worker-client.ts)

```typescript
export interface FileWindowWorkerOptions {
  signal?: AbortSignal;
  onProgress?: (progress: FileWindowProgress) => void;
  /** Defaults to true for compatibility when module workers are unavailable. */
  fallbackToMainThread?: boolean;
}
```

**FileWindowWorkerRequest** (type) — [source](../src/infrastructure/recordings/file-window-worker.ts)

```typescript
export type FileWindowWorkerRequest = {
  type: "build";
  requestId: number;
  request: FileWindowBuildRequest;
};
```

**FileWindowWorkerResponse** (type) — [source](../src/infrastructure/recordings/file-window-worker.ts)

```typescript
export type FileWindowWorkerResponse =
  | { type: "progress"; requestId: number; progress: FileWindowProgress }
  | { type: "complete"; requestId: number; result: FileWindowBuildResult }
  | {
    type: "error";
    requestId: number;
    name: string;
    message: string;
    code?: string;
  };
```

**FileWindowFormat** (type) — [source](../src/infrastructure/recordings/file-window.ts)

```typescript
export type FileWindowFormat = "edf" | "raw-dat";
```

**FileWindowProgressPhase** (type) — [source](../src/infrastructure/recordings/file-window.ts)

```typescript
export type FileWindowProgressPhase = "reading" | "decoding" | "complete";
```

**FileWindowDecoder** (type) — [source](../src/infrastructure/recordings/file-window.ts)

```typescript
export type FileWindowDecoder = "int16-array" | "data-view";
```

**FileWindowRequestBase** (interface) — [source](../src/infrastructure/recordings/file-window.ts)

```typescript
interface FileWindowRequestBase {
  blob: Blob;
  startSec: number;
  durationSec: number;
  channelIndices?: readonly number[];
  chunkSizeBytes?: number;
}
```

**EDFFileWindowRequest** (interface) — [source](../src/infrastructure/recordings/file-window.ts)

```typescript
export interface EDFFileWindowRequest extends FileWindowRequestBase {
  format: "edf";
  header: EDFHeader;
}
```

**RawDatFileWindowRequest** (interface) — [source](../src/infrastructure/recordings/file-window.ts)

```typescript
export interface RawDatFileWindowRequest extends FileWindowRequestBase {
  format: "raw-dat";
  sampleRate: number;
  channelCount: number;
  channelLabels: readonly string[];
  channelUnits: readonly string[];
  physicalScales: readonly number[];
  physicalOffsets: readonly number[];
}
```

**FileWindowBuildRequest** (type) — [source](../src/infrastructure/recordings/file-window.ts)

```typescript
export type FileWindowBuildRequest = EDFFileWindowRequest | RawDatFileWindowRequest;
```

**FileWindowProgress** (interface) — [source](../src/infrastructure/recordings/file-window.ts)

```typescript
export interface FileWindowProgress {
  phase: FileWindowProgressPhase;
  format: FileWindowFormat;
  bytesRead: number;
  totalBytes: number;
  samplesDecoded: number;
  totalSamples: number;
  chunksRead: number;
  elapsedMs: number;
  readMs: number;
  decodeMs: number;
}
```

**FileWindowMetrics** (interface) — [source](../src/infrastructure/recordings/file-window.ts)

```typescript
export interface FileWindowMetrics extends Omit<FileWindowProgress, "phase"> {
  backend: "worker" | "direct";
  decoder: FileWindowDecoder;
}
```

**FileWindowBuildResult** (interface) — [source](../src/infrastructure/recordings/file-window.ts)

```typescript
export interface FileWindowBuildResult {
  window: WindowData;
  metrics: FileWindowMetrics;
}
```

**FileWindowBuildHooks** (interface) — [source](../src/infrastructure/recordings/file-window.ts)

```typescript
export interface FileWindowBuildHooks {
  signal?: AbortSignal;
  onProgress?: (progress: FileWindowProgress) => void;
  backend?: "worker" | "direct";
  /** Test-only portability override for Raw DAT and EDF little-endian reads. */
  decoder?: "automatic" | "portable-data-view";
}
```

**NormalizedWindow** (interface) — [source](../src/infrastructure/recordings/file-window.ts)

```typescript
interface NormalizedWindow {
  startSec: number;
  endSec: number;
  durationSec: number;
  channelIndices: number[];
}
```

**OutputChannel** (interface) — [source](../src/infrastructure/recordings/file-window.ts)

```typescript
interface OutputChannel {
  sourceIndex: number;
  label: string;
  unit: string;
  sampleRate: number;
  firstSample: number;
  endSample: number;
  scale: number;
  offset: number;
  unitScale: number;
  data: Float32Array;
}
```

**LocalFile** (type) — [source](../src/infrastructure/recordings/local-recording-identity.ts)

```typescript
type LocalFile = Pick<File, "name" | "size" | "lastModified" | "webkitRelativePath">;
```

</details>

<details>
<summary>src/infrastructure/recordings/dat (12 declarations)</summary>

```mermaid
classDiagram
  class T0["RawDatEnvelopeWorkerOptions"]
  <<interface>> T0
  class T1["RawDatEnvelopeWorkerRequest"]
  <<type>> T1
  class T2["RawDatEnvelopeWorkerResponse"]
  <<type>> T2
  class T3["RawDatEnvelopeProgressPhase"]
  <<type>> T3
  class T4["RawDatEnvelopeProgress"]
  <<interface>> T4
  class T5["RawDatEnvelopeMetrics"]
  <<interface>> T5
  class T6["RawDatEnvelopeIntegrityRequest"]
  <<interface>> T6
  class T7["RawDatEnvelopeIntegrityResult"]
  <<interface>> T7
  class T8["RawDatEnvelopeBuildRequest"]
  <<interface>> T8
  class T9["RawDatEnvelopeBuildResult"]
  <<interface>> T9
  class T10["RawDatEnvelopeBuildHooks"]
  <<interface>> T10
  class T11["ChannelAccumulator"]
  <<type>> T11
  T0 ..> T4 : type reference
  T1 ..> T8 : type reference
  T2 ..> T4 : type reference
  T2 ..> T9 : type reference
  T4 ..> T3 : type reference
  T8 ..> T6 : type reference
  T9 ..> T5 : type reference
  T9 ..> T7 : type reference
  T10 ..> T4 : type reference
```

**RawDatEnvelopeWorkerOptions** (interface) — [source](../src/infrastructure/recordings/dat/raw-dat-envelope-worker-client.ts)

```typescript
export interface RawDatEnvelopeWorkerOptions {
  signal?: AbortSignal;
  onProgress?: (progress: RawDatEnvelopeProgress) => void;
  /** Independent exact prefixes when request.overviewIntervalMs is enabled. */
  onOverview?: (window: EnvelopeWindowData) => void;
  /** Defaults to true for compatibility when module workers are unavailable. */
  fallbackToMainThread?: boolean;
}
```

**RawDatEnvelopeWorkerRequest** (type) — [source](../src/infrastructure/recordings/dat/raw-dat-envelope-worker.ts)

```typescript
export type RawDatEnvelopeWorkerRequest = {
  type: "build";
  requestId: number;
  request: RawDatEnvelopeBuildRequest;
};
```

**RawDatEnvelopeWorkerResponse** (type) — [source](../src/infrastructure/recordings/dat/raw-dat-envelope-worker.ts)

```typescript
export type RawDatEnvelopeWorkerResponse =
  | { type: "progress"; requestId: number; progress: RawDatEnvelopeProgress }
  | { type: "overview"; requestId: number; window: EnvelopeWindowData }
  | { type: "complete"; requestId: number; result: RawDatEnvelopeBuildResult }
  | { type: "error"; requestId: number; name: string; message: string };
```

**RawDatEnvelopeProgressPhase** (type) — [source](../src/infrastructure/recordings/dat/raw-dat-envelope.ts)

```typescript
export type RawDatEnvelopeProgressPhase = "reading" | "decoding" | "complete";
```

**RawDatEnvelopeProgress** (interface) — [source](../src/infrastructure/recordings/dat/raw-dat-envelope.ts)

```typescript
export interface RawDatEnvelopeProgress {
  phase: RawDatEnvelopeProgressPhase;
  bytesRead: number;
  totalBytes: number;
  framesRead: number;
  totalFrames: number;
  samplesDecoded: number;
  chunksRead: number;
  elapsedMs: number;
  readMs: number;
  decodeMs: number;
  integrityMs: number;
}
```

**RawDatEnvelopeMetrics** (interface) — [source](../src/infrastructure/recordings/dat/raw-dat-envelope.ts)

```typescript
export interface RawDatEnvelopeMetrics {
  backend: "worker" | "direct";
  decoder: "int16-array" | "data-view";
  bytesRead: number;
  totalBytes: number;
  framesRead: number;
  totalFrames: number;
  samplesDecoded: number;
  chunksRead: number;
  elapsedMs: number;
  readMs: number;
  decodeMs: number;
  integrityMs: number;
}
```

**RawDatEnvelopeIntegrityRequest** (interface) — [source](../src/infrastructure/recordings/dat/raw-dat-envelope.ts)

```typescript
export interface RawDatEnvelopeIntegrityRequest {
  /** Compute exact SHA-256 over every byte, including incomplete trailing data. */
  sha256?: boolean;
}
```

**RawDatEnvelopeIntegrityResult** (interface) — [source](../src/infrastructure/recordings/dat/raw-dat-envelope.ts)

```typescript
export interface RawDatEnvelopeIntegrityResult {
  hash?: string;
}
```

**RawDatEnvelopeBuildRequest** (interface) — [source](../src/infrastructure/recordings/dat/raw-dat-envelope.ts)

```typescript
export interface RawDatEnvelopeBuildRequest {
  blob: Blob;
  sampleRate: number;
  channelCount: number;
  channelLabels: readonly string[];
  channelUnits: readonly string[];
  /** Physical units per signed digital count, one value per source channel. */
  physicalScales: readonly number[];
  /** Physical offset after scaling, one value per source channel. */
  physicalOffsets: readonly number[];
  startSec: number;
  durationSec: number;
  bucketCount: number;
  channelIndices?: readonly number[];
  chunkSizeBytes?: number;
  integrity?: RawDatEnvelopeIntegrityRequest;
  /** Publish exact, completed prefixes at this interval; omitted disables previews. */
  overviewIntervalMs?: number;
  /**
   * When set, build conservative full-coverage envelope levels down to this
   * approximate bucket count before returning from the worker.
   */
  pyramidMinimumBucketCount?: number;
}
```

**RawDatEnvelopeBuildResult** (interface) — [source](../src/infrastructure/recordings/dat/raw-dat-envelope.ts)

```typescript
export interface RawDatEnvelopeBuildResult {
  window: EnvelopeWindowData;
  /** Finest-to-coarsest levels, present only when a pyramid was requested. */
  pyramidLevels?: EnvelopeWindowData[];
  metrics: RawDatEnvelopeMetrics;
  integrity?: RawDatEnvelopeIntegrityResult;
}
```

**RawDatEnvelopeBuildHooks** (interface) — [source](../src/infrastructure/recordings/dat/raw-dat-envelope.ts)

```typescript
export interface RawDatEnvelopeBuildHooks {
  signal?: AbortSignal;
  onProgress?: (progress: RawDatEnvelopeProgress) => void;
  /** Independent snapshots containing completed prefix buckets only. */
  onOverview?: (window: EnvelopeWindowData) => void;
  backend?: "worker" | "direct";
  /** Retains the portable decoder for parity tests and unusual environments. */
  decoder?: "auto" | "portable-data-view";
  /** Caller-owned ordered hasher; permits CPU hashing to overlap sample decoding. */
  hashPipeline?: ScanHashPipeline;
}
```

**ChannelAccumulator** (type) — [source](../src/infrastructure/recordings/dat/raw-dat-envelope.ts)

```typescript
type ChannelAccumulator = {
  sourceIndex: number;
  byteOffset: number;
  scale: number;
  offset: number;
  data: Float32Array;
  minima: Float32Array;
  maxima: Float32Array;
  gaps: Uint8Array;
  variation: Float32Array;
  counts: Uint32Array;
  previousBucket: number;
  previousValue: number;
};
```

</details>

<details>
<summary>src/infrastructure/recordings/edf (15 declarations)</summary>

```mermaid
classDiagram
  class T0["EDFEnvelopeWorkerOptions"]
  <<interface>> T0
  class T1["EDFEnvelopeWorkerRequest"]
  <<type>> T1
  class T2["EDFEnvelopeWorkerResponse"]
  <<type>> T2
  class T3["EDFEnvelopeProgressPhase"]
  <<type>> T3
  class T4["EDFEnvelopeProgress"]
  <<interface>> T4
  class T5["EDFEnvelopeMetrics"]
  <<interface>> T5
  class T6["EDFEnvelopeIntegrityRequest"]
  <<interface>> T6
  class T7["EDFEnvelopeIntegrityResult"]
  <<interface>> T7
  class T8["EDFEnvelopeBuildRequest"]
  <<interface>> T8
  class T9["EDFEnvelopeBuildResult"]
  <<interface>> T9
  class T10["EDFEnvelopeChunkSection"]
  <<type>> T10
  class T11["EDFEnvelopeSourceChunk"]
  <<interface>> T11
  T0 ..> T4 : type reference
  T1 ..> T8 : type reference
  T2 ..> T4 : type reference
  T2 ..> T9 : type reference
  T4 ..> T3 : type reference
  T8 ..> T6 : type reference
  T9 ..> T5 : type reference
  T9 ..> T7 : type reference
  T11 ..> T10 : type reference
```

```mermaid
classDiagram
  class T0["EDFEnvelopeBuildHooks"]
  <<interface>> T0
  class T1["EnvelopeAccumulator"]
  <<type>> T1
  class T2["SelectedSignal"]
  <<type>> T2
  T2 ..> T1 : type reference
```

**EDFEnvelopeWorkerOptions** (interface) — [source](../src/infrastructure/recordings/edf/edf-envelope-worker-client.ts)

```typescript
export interface EDFEnvelopeWorkerOptions {
  signal?: AbortSignal;
  onProgress?: (progress: EDFEnvelopeProgress) => void;
  /** Independent exact prefixes when request.overviewIntervalMs is enabled. */
  onOverview?: (window: EnvelopeWindowData) => void;
  /** Defaults to true for compatibility when module workers are unavailable. */
  fallbackToMainThread?: boolean;
}
```

**EDFEnvelopeWorkerRequest** (type) — [source](../src/infrastructure/recordings/edf/edf-envelope-worker.ts)

```typescript
export type EDFEnvelopeWorkerRequest = {
  type: "build";
  requestId: number;
  request: EDFEnvelopeBuildRequest;
};
```

**EDFEnvelopeWorkerResponse** (type) — [source](../src/infrastructure/recordings/edf/edf-envelope-worker.ts)

```typescript
export type EDFEnvelopeWorkerResponse =
  | { type: "progress"; requestId: number; progress: EDFEnvelopeProgress }
  | { type: "overview"; requestId: number; window: EnvelopeWindowData }
  | { type: "complete"; requestId: number; result: EDFEnvelopeBuildResult }
  | { type: "error"; requestId: number; name: string; message: string };
```

**EDFEnvelopeProgressPhase** (type) — [source](../src/infrastructure/recordings/edf/edf-envelope.ts)

```typescript
export type EDFEnvelopeProgressPhase = "reading" | "decoding" | "complete";
```

**EDFEnvelopeProgress** (interface) — [source](../src/infrastructure/recordings/edf/edf-envelope.ts)

```typescript
export interface EDFEnvelopeProgress {
  phase: EDFEnvelopeProgressPhase;
  bytesRead: number;
  totalBytes: number;
  recordsRead: number;
  totalRecords: number;
  samplesDecoded: number;
  chunksRead: number;
  elapsedMs: number;
  readMs: number;
  decodeMs: number;
  integrityMs: number;
}
```

**EDFEnvelopeMetrics** (interface) — [source](../src/infrastructure/recordings/edf/edf-envelope.ts)

```typescript
export interface EDFEnvelopeMetrics {
  backend: "worker" | "direct";
  bytesRead: number;
  totalBytes: number;
  recordsRead: number;
  totalRecords: number;
  samplesDecoded: number;
  chunksRead: number;
  elapsedMs: number;
  readMs: number;
  decodeMs: number;
  integrityMs: number;
}
```

**EDFEnvelopeIntegrityRequest** (interface) — [source](../src/infrastructure/recordings/edf/edf-envelope.ts)

```typescript
export interface EDFEnvelopeIntegrityRequest {
  /** Compute an exact SHA-256 over every byte, including header and trailing bytes. */
  sha256?: boolean;
  /** Extract and de-duplicate EDF+ TAL annotations during the record pass. */
  edfAnnotations?: boolean;
}
```

**EDFEnvelopeIntegrityResult** (interface) — [source](../src/infrastructure/recordings/edf/edf-envelope.ts)

```typescript
export interface EDFEnvelopeIntegrityResult {
  hash?: string;
  edfAnnotations?: {
    events: SourceEvent[];
    warnings: string[];
  };
}
```

**EDFEnvelopeBuildRequest** (interface) — [source](../src/infrastructure/recordings/edf/edf-envelope.ts)

```typescript
export interface EDFEnvelopeBuildRequest {
  blob: Blob;
  header: EDFHeader;
  startSec: number;
  durationSec: number;
  bucketCount: number;
  /** Indices refer to display signals (annotation channels are excluded). */
  channelIndices?: readonly number[];
  chunkSizeBytes?: number;
  integrity?: EDFEnvelopeIntegrityRequest;
  /** Publish exact, completed prefixes at this interval; omitted disables previews. */
  overviewIntervalMs?: number;
  /**
   * When set, build conservative full-coverage envelope levels down to this
   * approximate bucket count before returning from the worker. The first
   * returned level is the exact `window`; later levels are progressively
   * coarser and retain exact extrema/gap coverage.
   */
  pyramidMinimumBucketCount?: number;
}
```

**EDFEnvelopeBuildResult** (interface) — [source](../src/infrastructure/recordings/edf/edf-envelope.ts)

```typescript
export interface EDFEnvelopeBuildResult {
  window: EnvelopeWindowData;
  /** Finest-to-coarsest levels, present only when a pyramid was requested. */
  pyramidLevels?: EnvelopeWindowData[];
  metrics: EDFEnvelopeMetrics;
  integrity?: EDFEnvelopeIntegrityResult;
}
```

**EDFEnvelopeChunkSection** (type) — [source](../src/infrastructure/recordings/edf/edf-envelope.ts)

```typescript
export type EDFEnvelopeChunkSection = "prefix" | "records" | "suffix";
```

**EDFEnvelopeSourceChunk** (interface) — [source](../src/infrastructure/recordings/edf/edf-envelope.ts)

```typescript
export interface EDFEnvelopeSourceChunk {
  bytes: Uint8Array;
  byteStart: number;
  byteEnd: number;
  section: EDFEnvelopeChunkSection;
  firstRecord?: number;
  recordCount?: number;
}
```

**EDFEnvelopeBuildHooks** (interface) — [source](../src/infrastructure/recordings/edf/edf-envelope.ts)

```typescript
export interface EDFEnvelopeBuildHooks {
  signal?: AbortSignal;
  onProgress?: (progress: EDFEnvelopeProgress) => void;
  /** Independent snapshots containing completed prefix buckets only. */
  onOverview?: (window: EnvelopeWindowData) => void;
  /** Allows hashing/indexing to piggyback on the exact same sequential reads. */
  onSourceChunk?: (chunk: EDFEnvelopeSourceChunk) => void | Promise<void>;
  /** Read every declared EDF record even if the display window is smaller. */
  scanAllRecords?: boolean;
  /** Read header and trailing bytes too. Implies `scanAllRecords`. */
  scanWholeBlob?: boolean;
  backend?: "worker" | "direct";
}
```

**EnvelopeAccumulator** (type) — [source](../src/infrastructure/recordings/edf/edf-envelope.ts)

```typescript
type EnvelopeAccumulator = {
  minima: Float32Array;
  maxima: Float32Array;
  gaps: Uint8Array;
  data: Float32Array;
  variation: Float32Array;
  counts: Uint32Array;
  previousBucket: number;
  previousValue: number;
};
```

**SelectedSignal** (type) — [source](../src/infrastructure/recordings/edf/edf-envelope.ts)

```typescript
type SelectedSignal = {
  signal: EDFSignalHeader;
  firstSample: number;
  endSample: number;
  requestStartSample: number;
  bucketScale: number;
  scale: number;
  offset: number;
  unitScale: number;
  unit: string;
  accumulator: EnvelopeAccumulator;
};
```

</details>

<details>
<summary>src/infrastructure/recordings/matlab (17 declarations)</summary>

```mermaid
classDiagram
  class T0["Reader"]
  <<interface>> T0
  class T1["BlobReader"]
  class T2["StreamReader"]
  class T3["WorkerResult"]
  <<type>> T3
  class T4["WithoutRequestId"]
  <<type>> T4
  class T5["ClientRequest"]
  <<type>> T5
  class T6["PendingRequest"]
  <<interface>> T6
  class T7["Mat73WorkerClient"]
  class T8["Mat73DatasetDescriptor"]
  <<interface>> T8
  class T9["Mat73OpenResult"]
  <<interface>> T9
  class T10["Mat73WindowResult"]
  <<interface>> T10
  class T11["Mat73EnvelopeResult"]
  <<interface>> T11
  T1 ..> T0 : type reference
  T2 ..> T0 : type reference
  T3 ..> T9 : type reference
  T3 ..> T10 : type reference
  T3 ..> T11 : type reference
  T5 ..> T4 : type reference
  T6 ..> T3 : type reference
  T6 ..> T11 : type reference
  T7 ..> T3 : type reference
  T7 ..> T5 : type reference
  T7 ..> T6 : type reference
  T7 ..> T9 : type reference
  T7 ..> T10 : type reference
  T7 ..> T11 : type reference
  T11 ..> T10 : type reference
```

```mermaid
classDiagram
  class T0["Mat73WorkerRequest"]
  <<type>> T0
  class T1["Mat73WorkerResponse"]
  <<type>> T1
  class T2["MatlabFileReaderOptions"]
  <<interface>> T2
  class T3["MatlabFileReader"]
  <<interface>> T3
  class T4["PendingRead"]
  <<interface>> T4
  T3 ..> T2 : type reference
  T4 ..> T2 : type reference
```

**Reader** (interface) — [source](../src/infrastructure/recordings/matlab/mat-event-reader.ts)

```typescript
interface Reader {
  position: number;
  read(size: number, short?: boolean): Promise<Uint8Array<ArrayBuffer>>;
  peek(size: number): Promise<Uint8Array>;
  skip(size: number): Promise<void>;
  stream(size: number): ReadableStream<Uint8Array<ArrayBuffer>>;
}
```

**BlobReader** (class) — [source](../src/infrastructure/recordings/matlab/mat-event-reader.ts)

```typescript
class BlobReader implements Reader {
  position = 0;
  private blob: Blob;
  private buffer = new Uint8Array();
  private bufferStart = 0;
  /** Initializes the instance from the supplied arguments. */
  constructor(blob: Blob) ;
  /** Consumes the requested metadata bytes and rejects unexpected truncation. */
  async read(size: number, short = false) ;
  /** Returns a cached entry without updating its position. */
  async peek(size: number) ;
  /** Advances over metadata bytes while enforcing the container boundary. */
  async skip(size: number) ;
  /** Exposes the requested container bytes as a bounded readable stream. */
  stream(size: number) ;
}
```

**StreamReader** (class) — [source](../src/infrastructure/recordings/matlab/mat-event-reader.ts)

```typescript
class StreamReader implements Reader {
  position = 0;
  private pending: Uint8Array = new Uint8Array();
  private done = false;
  private expanded = 0;
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  /** Initializes the instance from the supplied arguments. */
  constructor(stream: ReadableStream<Uint8Array>) ;
  /** Refills the decompressed input buffer within the background-search size limit. */
  private async fill() ;
  /** Consumes the requested metadata bytes and rejects unexpected truncation. */
  async read(size: number, short = false) ;
  /** Returns a cached entry without updating its position. */
  async peek(size: number) ;
  /** Advances over metadata bytes while enforcing the container boundary. */
  async skip(size: number) ;
  /** Exposes the requested container bytes as a bounded readable stream. */
  stream(size: number) ;
  /** Closes the owned resource. */
  async close() ;
}
```

**WorkerResult** (type) — [source](../src/infrastructure/recordings/matlab/mat73-worker-client.ts)

```typescript
type WorkerResult = Mat73OpenResult | Mat73WindowResult | Mat73EnvelopeResult | undefined;
```

**WithoutRequestId** (type) — [source](../src/infrastructure/recordings/matlab/mat73-worker-client.ts)

```typescript
type WithoutRequestId<T> = T extends { requestId: number } ? Omit<T, "requestId"> : never;
```

**ClientRequest** (type) — [source](../src/infrastructure/recordings/matlab/mat73-worker-client.ts)

```typescript
type ClientRequest = WithoutRequestId<Mat73WorkerRequest>;
```

**PendingRequest** (interface) — [source](../src/infrastructure/recordings/matlab/mat73-worker-client.ts)

```typescript
interface PendingRequest {
  resolve: (result: WorkerResult) => void;
  reject: (error: unknown) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
  onOverview?: (result: Mat73EnvelopeResult) => void;
}
```

**Mat73WorkerClient** (class) — [source](../src/infrastructure/recordings/matlab/mat73-worker-client.ts)

```typescript
export class Mat73WorkerClient {
  private readonly worker: Worker;
  private readonly pending = new Map<number, PendingRequest>();
  private failedError: Error | null = null;

  /** Initializes the instance from the supplied arguments. */
  private constructor(worker: Worker) ;

  /** Constructs the source using the supplied metadata. */
  static async create(file: File): Promise<{ client: Mat73WorkerClient; metadata: Mat73OpenResult }> ;

  /** Reads the window. */
  readWindow(
    firstSample: number,
    endSample: number,
    channelIndices: number[],
    signal?: AbortSignal,
  ) ;

  /** Reads the envelope. */
  readEnvelope(
    request: Omit<Extract<Mat73WorkerRequest, { type: "envelope" }>, "type" | "requestId">,
    signal?: AbortSignal,
    onOverview?: (result: Mat73EnvelopeResult) => void,
  ) ;

  /** Closes the owned resource. */
  close() ;

  /** Dispatches a cancellable HDF5 request and tracks its pending response. */
  private send<T extends WorkerResult>(
    request: ClientRequest,
    signal?: AbortSignal,
    onOverview?: (result: Mat73EnvelopeResult) => void,
  ): Promise<T> ;

  /** Finishes the request. */
  private finishRequest(id: number) ;

  /** Reports failure for the all. */
  private failAll(error: Error) ;
}
```

**Mat73DatasetDescriptor** (interface) — [source](../src/infrastructure/recordings/matlab/mat73.ts)

```typescript
export interface Mat73DatasetDescriptor {
  path: string;
  shape: number[];
  dtype: string;
  elementCount: number;
}
```

**Mat73OpenResult** (interface) — [source](../src/infrastructure/recordings/matlab/mat73.ts)

```typescript
export interface Mat73OpenResult {
  matrixPath: string;
  matrixShape: number[];
  sampleAxis: 0 | 1;
  sampleCount: number;
  channelCount: number;
  sampleRate: number;
  sampleRateSource: string;
  channelLabels: string[];
  warnings: string[];
}
```

**Mat73WindowResult** (interface) — [source](../src/infrastructure/recordings/matlab/mat73.ts)

```typescript
export interface Mat73WindowResult {
  data: Float32Array[];
  firstSample: number;
}
```

**Mat73EnvelopeResult** (interface) — [source](../src/infrastructure/recordings/matlab/mat73.ts)

```typescript
export interface Mat73EnvelopeResult extends Mat73WindowResult {
  minima: Float32Array[];
  maxima: Float32Array[];
  gaps: Uint8Array[];
  bucketDurationSec: number;
}
```

**Mat73WorkerRequest** (type) — [source](../src/infrastructure/recordings/matlab/mat73.ts)

```typescript
export type Mat73WorkerRequest =
  | { type: "open"; requestId: number; file: File }
  | {
    type: "window";
    requestId: number;
    firstSample: number;
    endSample: number;
    channelIndices: number[];
  }
  | {
    type: "envelope";
    requestId: number;
    firstSample: number;
    endSample: number;
    startSec: number;
    durationSec: number;
    bucketCount: number;
    channelIndices: number[];
    overviewIntervalMs?: number;
  }
  | { type: "cancel"; requestId: number }
  | { type: "close"; requestId: number };
```

**Mat73WorkerResponse** (type) — [source](../src/infrastructure/recordings/matlab/mat73.ts)

```typescript
export type Mat73WorkerResponse =
  | { type: "opened"; requestId: number; result: Mat73OpenResult }
  | { type: "window"; requestId: number; result: Mat73WindowResult }
  | { type: "envelope"; requestId: number; result: Mat73EnvelopeResult }
  | { type: "overview"; requestId: number; result: Mat73EnvelopeResult }
  | { type: "closed"; requestId: number }
  | {
    type: "error";
    requestId: number;
    name: string;
    message: string;
    code?: string;
  };
```

**MatlabFileReaderOptions** (interface) — [source](../src/infrastructure/recordings/matlab/matlab-file-reader.ts)

```typescript
export interface MatlabFileReaderOptions {
  signal?: AbortSignal;
  onProgress?: (progress: FileWindowProgress) => void;
  onComplete?: (metrics: FileWindowMetrics) => void;
}
```

**MatlabFileReader** (interface) — [source](../src/infrastructure/recordings/matlab/matlab-file-reader.ts)

```typescript
export interface MatlabFileReader {
  readWindow(startSec: number, durationSec: number, channelIndices?: readonly number[], options?: MatlabFileReaderOptions): Promise<WindowData>;
  dispose(): void;
}
```

**PendingRead** (interface) — [source](../src/infrastructure/recordings/matlab/matlab-file-reader.ts)

```typescript
interface PendingRead {
  id: number;
  startSec: number;
  durationSec: number;
  channelIndices?: readonly number[];
  options: MatlabFileReaderOptions;
  removeAbort(): void;
  resolve(value: WindowData): void;
  reject(error: unknown): void;
}
```

</details>

<details>
<summary>src/infrastructure/storage (18 declarations)</summary>

```mermaid
classDiagram
  class T0["BrowserReviewEntry"]
  <<interface>> T0
  class T1["NeurotraceCustomToolKind"]
  <<type>> T1
  class T2["NeurotraceCustomToolAsset"]
  <<type>> T2
  class T3["NeurotraceRecordingReference"]
  <<type>> T3
  class T4["NeurotraceProjectArchiveRequest"]
  <<type>> T4
  class T5["NeurotraceProjectManifest"]
  <<type>> T5
  class T6["ImportedNeurotraceProject"]
  <<type>> T6
  class T7["ZipContent"]
  <<type>> T7
  class T8["ZipArchiveEntry"]
  <<type>> T8
  class T9["CustomToolImportResult"]
  <<type>> T9
  class T10["StoredZipEntry"]
  <<type>> T10
  class T11["LabelAlias"]
  <<type>> T11
  T2 ..> T1 : type reference
  T4 ..> T2 : type reference
  T4 ..> T3 : type reference
  T5 ..> T3 : type reference
  T6 ..> T5 : type reference
  T8 ..> T7 : type reference
  T9 ..> T2 : type reference
```

```mermaid
classDiagram
  class T0["DictionaryLabel"]
  <<type>> T0
  class T1["LabelLibrary"]
  <<type>> T1
  class T2["ReviewRecording"]
  <<type>> T2
  class T3["ReviewWorkspace"]
  <<type>> T3
  class T4["ReviewFile"]
  <<type>> T4
  class T5["ReviewOutputDirectory"]
  <<type>> T5
  T1 ..> T0 : type reference
  T3 ..> T1 : type reference
  T3 ..> T2 : type reference
  T5 ..> T4 : type reference
```

**BrowserReviewEntry** (interface) — [source](../src/infrastructure/storage/legacy-browser-recovery.ts)

```typescript
export interface BrowserReviewEntry { key: string; savedAt: string; reviewer: string; labels: number; events: number; name: string }
```

**NeurotraceCustomToolKind** (type) — [source](../src/infrastructure/storage/neurotrace-project.ts)

```typescript
export type NeurotraceCustomToolKind =
  | "dictionary"
  | "equation"
  | "filter-method"
  | "label-definitions"
  | "channel-grouping";
```

**NeurotraceCustomToolAsset** (type) — [source](../src/infrastructure/storage/neurotrace-project.ts)

```typescript
export type NeurotraceCustomToolAsset = {
  id: string;
  kind: NeurotraceCustomToolKind;
  name: string;
  sourceName: string;
  mimeType: string;
  byteLength: number;
  importedAt: string;
  content: string;
};
```

**NeurotraceRecordingReference** (type) — [source](../src/infrastructure/storage/neurotrace-project.ts)

```typescript
export type NeurotraceRecordingReference = {
  name: string;
  format: string;
  byteLength: number;
  durationSec: number;
  channelCount: number;
  sourceContentSha256: string;
  sessionInterpretationSha256: string;
};
```

**NeurotraceProjectArchiveRequest** (type) — [source](../src/infrastructure/storage/neurotrace-project.ts)

```typescript
export type NeurotraceProjectArchiveRequest = {
  projectId: string;
  title: string;
  appVersion: string;
  createdAt?: string;
  recording: NeurotraceRecordingReference | null;
  review?: unknown;
  workspace?: unknown;
  labelDefinitions?: unknown;
  customTools?: readonly NeurotraceCustomToolAsset[];
  supportingFiles?: readonly File[];
  recordingFile?: File | null;
};
```

**NeurotraceProjectManifest** (type) — [source](../src/infrastructure/storage/neurotrace-project.ts)

```typescript
export type NeurotraceProjectManifest = {
  schema: typeof NEUROTRACE_PROJECT_SCHEMA;
  formatVersion: typeof NEUROTRACE_PROJECT_VERSION;
  appVersion: string;
  projectId: string;
  title: string;
  createdAt: string;
  recording: (NeurotraceRecordingReference & { included: boolean; archivePath: string | null }) | null;
  sections: {
    review: string | null;
    workspace: string | null;
    labelDefinitions: string | null;
    customTools: string | null;
    supportingFiles: string | null;
  };
  contents: Array<{ path: string; role: string; byteLength: number }>;
  security: {
    importedToolsAreExecutable: false;
    note: string;
  };
};
```

**ImportedNeurotraceProject** (type) — [source](../src/infrastructure/storage/neurotrace-project.ts)

```typescript
export type ImportedNeurotraceProject = {
  manifest: NeurotraceProjectManifest;
  recordingFile: File | null;
  supportingFiles: File[];
  customToolFiles: File[];
  review: unknown | null;
  workspace: unknown | null;
  /** Opt-in metadata for directory label search; definitions remain inert. */
  labelDefinitions?: unknown;
};
```

**ZipContent** (type) — [source](../src/infrastructure/storage/neurotrace-project.ts)

```typescript
type ZipContent = string | Uint8Array | Blob;
```

**ZipArchiveEntry** (type) — [source](../src/infrastructure/storage/neurotrace-project.ts)

```typescript
type ZipArchiveEntry = { path: string; content: ZipContent; role: string };
```

**CustomToolImportResult** (type) — [source](../src/infrastructure/storage/neurotrace-project.ts)

```typescript
export type CustomToolImportResult = {
  assets: NeurotraceCustomToolAsset[];
  remainingFiles: File[];
  errors: Array<{ fileName: string; message: string }>;
};
```

**StoredZipEntry** (type) — [source](../src/infrastructure/storage/neurotrace-project.ts)

```typescript
type StoredZipEntry = {
  path: string;
  size: number;
  localHeaderOffset: number;
  compressionMethod: number;
};
```

**LabelAlias** (type) — [source](../src/infrastructure/storage/review-workspace.ts)

```typescript
export type LabelAlias = { key: string; alias: string; description: string };
```

**DictionaryLabel** (type) — [source](../src/infrastructure/storage/review-workspace.ts)

```typescript
export type DictionaryLabel = { id: string; name: string; code: string; description: string };
```

**LabelLibrary** (type) — [source](../src/infrastructure/storage/review-workspace.ts)

```typescript
export type LabelLibrary = { aliases: LabelAlias[]; labels: DictionaryLabel[] };
```

**ReviewRecording** (type) — [source](../src/infrastructure/storage/review-workspace.ts)

```typescript
export type ReviewRecording = {
  visitedAt: string;
  completedAt?: string;
  review: Record<string, unknown>;
  view: Record<string, unknown>;
  csvRows: MatlabAnnotationRow[];
};
```

**ReviewWorkspace** (type) — [source](../src/infrastructure/storage/review-workspace.ts)

```typescript
export type ReviewWorkspace = {
  schema: "neurotrace-review/1";
  folderKey: string;
  reviewerId: string;
  reviewSessionId: number;
  instanceId: string;
  createdAt: string;
  updatedAt: string;
  blind: boolean;
  furthestIndex: number;
  position: string | null;
  recordings: Record<string, ReviewRecording>;
  settings: Record<string, unknown>;
  library: LabelLibrary;
  customTools: NeurotraceCustomToolAsset[];
};
```

**ReviewFile** (type) — [source](../src/infrastructure/storage/review-workspace.ts)

```typescript
type ReviewFile = MatlabCsvFileHandle;
```

**ReviewOutputDirectory** (type) — [source](../src/infrastructure/storage/review-workspace.ts)

```typescript
export type ReviewOutputDirectory = { getFileHandle(name: string, options?: { create: boolean }): Promise<ReviewFile> };
```

</details>

<details>
<summary>src/shared/diagnostics (20 declarations)</summary>

```mermaid
classDiagram
  class T0["DiagnosticsOperationKind"]
  <<type>> T0
  class T1["HeapMemorySample"]
  <<type>> T1
  class T2["DiagnosticsPerformanceEntry"]
  <<type>> T2
  class T3["DiagnosticsEntryObserver"]
  <<type>> T3
  class T4["PerformanceDiagnosticsOptions"]
  <<type>> T4
  class T5["OperationProgressUpdate"]
  <<type>> T5
  class T6["DiagnosticsOperationHandle"]
  <<type>> T6
  class T7["RenderSpan"]
  <<type>> T7
  class T8["ActiveDiagnosticsOperation"]
  <<type>> T8
  class T9["CanvasSurfaceSnapshot"]
  <<type>> T9
  class T10["PerformanceDiagnosticsSnapshot"]
  <<type>> T10
  class T11["OperationState"]
  <<type>> T11
  T3 ..> T2 : type reference
  T4 ..> T1 : type reference
  T4 ..> T3 : type reference
  T6 ..> T0 : type reference
  T6 ..> T5 : type reference
  T8 ..> T0 : type reference
  T10 ..> T8 : type reference
  T10 ..> T9 : type reference
  T11 ..> T0 : type reference
```

```mermaid
classDiagram
  class T0["OperationTotals"]
  <<type>> T0
  class T1["CanvasSurfaceState"]
  <<type>> T1
  class T2["FrameSample"]
  <<type>> T2
  class T3["TimedWorkSample"]
  <<type>> T3
  class T4["TimeoutHandle"]
  <<type>> T4
  class T5["IntervalHandle"]
  <<type>> T5
  class T6["PerformanceWithMemory"]
  <<type>> T6
  class T7["PerformanceDiagnosticsCollector"]
  T7 ..> T0 : type reference
  T7 ..> T1 : type reference
  T7 ..> T2 : type reference
  T7 ..> T3 : type reference
  T7 ..> T4 : type reference
  T7 ..> T5 : type reference
```

**DiagnosticsOperationKind** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
export type DiagnosticsOperationKind = "source-read" | "decode";
```

**HeapMemorySample** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
export type HeapMemorySample = {
  usedBytes: number;
  allocatedBytes?: number | null;
  limitBytes?: number | null;
};
```

**DiagnosticsPerformanceEntry** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
export type DiagnosticsPerformanceEntry = {
  entryType: string;
  startTime: number;
  duration: number;
  name?: string;
  detail?: unknown;
  kind?: unknown;
};
```

**DiagnosticsEntryObserver** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
export type DiagnosticsEntryObserver = (
  entryType: "longtask" | "gc",
  onEntries: (entries: readonly DiagnosticsPerformanceEntry[]) => void,
) => (() => void) | null;
```

**PerformanceDiagnosticsOptions** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
export type PerformanceDiagnosticsOptions = {
  /** Monotonic milliseconds. Defaults to performance.now(), then Date.now(). */
  now?: () => number;
  /** Subscriber updates are coalesced to this interval. Defaults to 200 ms. */
  notificationIntervalMs?: number;
  /** Event-loop lag probe interval. Set to zero to disable. Defaults to 250 ms. */
  eventLoopSampleIntervalMs?: number;
  /** Rolling interval used for the FPS result. Defaults to 2 seconds. */
  frameWindowMs?: number;
  /** Rolling interval used for the live main-thread headline. Defaults to 10 seconds. */
  mainThreadWindowMs?: number;
  /** Expected animation rate used to estimate dropped frames. Defaults to 60. */
  targetFrameRate?: number;
  /** Gaps beyond this value start a new frame sequence. Defaults to 1 second. */
  frameGapResetMs?: number;
  /** Starts browser observers immediately. Defaults to true only in a window. */
  autoStart?: boolean;
  /** Test/host override for the non-standard performance.memory API. */
  readHeapMemory?: () => HeapMemorySample | null;
  /** Test/host override for PerformanceObserver. */
  observeEntries?: DiagnosticsEntryObserver;
};
```

**OperationProgressUpdate** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
export type OperationProgressUpdate = {
  /** Absolute progress. Values lower than prior progress are ignored. */
  completedBytes?: number;
  totalBytes?: number | null;
  phase?: string;
  /** Known temporary allocations not retained by a cache. */
  transientAllocatedBytes?: number;
  /** Exact measured work time when read and decode overlap in one worker. */
  durationMs?: number;
};
```

**DiagnosticsOperationHandle** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
export type DiagnosticsOperationHandle = {
  readonly id: string;
  readonly kind: DiagnosticsOperationKind;
  /** Adds completed/read bytes to this operation. */
  advance(bytes: number, phase?: string): void;
  /** Updates absolute progress, phase, or an expected total. */
  update(update: OperationProgressUpdate): void;
  /** Completes the operation and returns its elapsed milliseconds. */
  finish(update?: OperationProgressUpdate): number;
  /** Records an unsuccessful operation and returns its elapsed milliseconds. */
  fail(update?: OperationProgressUpdate): number;
  /** Records a superseded operation and returns its elapsed milliseconds. */
  cancel(update?: OperationProgressUpdate): number;
};
```

**RenderSpan** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
export type RenderSpan = {
  /** Completes the timed render and returns its duration in milliseconds. */
  finish(): number;
};
```

**ActiveDiagnosticsOperation** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
export type ActiveDiagnosticsOperation = {
  id: string;
  kind: DiagnosticsOperationKind;
  label: string;
  phase: string;
  startedAtMs: number;
  elapsedMs: number;
  completedBytes: number;
  totalBytes: number | null;
  progress: number | null;
  throughputBytesPerSecond: number;
};
```

**CanvasSurfaceSnapshot** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
export type CanvasSurfaceSnapshot = {
  id: string;
  width: number;
  height: number;
  bytesPerPixel: number;
  gpuSurfaceCopies: number;
  backingBytes: number;
  estimatedGpuBytes: number;
};
```

**PerformanceDiagnosticsSnapshot** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
export type PerformanceDiagnosticsSnapshot = {
  capturedAtMs: number;
  capabilities: {
    heapMemory: boolean;
    longTaskObserver: boolean;
    gcObserver: boolean;
    eventLoopProbe: boolean;
  };
  sourceReads: {
    bytes: number;
    operationsStarted: number;
    operationsCompleted: number;
    operationsFailed: number;
    operationsCancelled: number;
    activeOperations: number;
    durationMs: number;
    throughputBytesPerSecond: number;
  };
  decoding: {
    bytes: number;
    operationsStarted: number;
    operationsCompleted: number;
    operationsFailed: number;
    operationsCancelled: number;
    activeOperations: number;
    durationMs: number;
    throughputBytesPerSecond: number;
  };
  activeOperations: ActiveDiagnosticsOperation[];
  mainThread: {
    observationWindowMs: number;
    eventLoopSamples: number;
    eventLoopDelayMs: number;
    utilizationEstimate: number;
    longTaskCount: number;
    longTaskDurationMs: number;
    longestLongTaskMs: number;
  };
  allocations: {
    /** Caller-reported temporary typed-array/ArrayBuffer allocation volume. */
    reportedTransientBytes: number;
    /** Positive deltas observed from performance.memory; a lower-bound proxy. */
    observedHeapGrowthBytes: number;
    /** Negative deltas observed from performance.memory. */
    observedHeapReleaseBytes: number;
    samples: number;
    currentHeapUsedBytes: number | null;
    currentHeapAllocatedBytes: number | null;
    heapLimitBytes: number | null;
    peakHeapUsedBytes: number | null;
  };
  garbageCollection: {
    supported: boolean;
    count: number;
    durationMs: number;
    longestDurationMs: number;
    byKind: Record<string, number>;
  };
  canvases: {
    count: number;
    backingBytes: number;
    estimatedGpuBytes: number;
    surfaces: CanvasSurfaceSnapshot[];
  };
  rendering: {
    renders: number;
    totalDurationMs: number;
    averageDurationMs: number;
    lastDurationMs: number;
    longestDurationMs: number;
    rollingFps: number;
    rollingFrameSamples: number;
    rollingDroppedFrames: number;
    totalDroppedFrames: number;
  };
};
```

**OperationState** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
type OperationState = {
  id: string;
  kind: DiagnosticsOperationKind;
  label: string;
  phase: string;
  startedAtMs: number;
  completedBytes: number;
  totalBytes: number | null;
};
```

**OperationTotals** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
type OperationTotals = {
  bytes: number;
  started: number;
  completed: number;
  failed: number;
  cancelled: number;
  finishedDurationMs: number;
};
```

**CanvasSurfaceState** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
type CanvasSurfaceState = Omit<CanvasSurfaceSnapshot, "backingBytes" | "estimatedGpuBytes">;
```

**FrameSample** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
type FrameSample = { atMs: number; droppedBefore: number };
```

**TimedWorkSample** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
type TimedWorkSample = { atMs: number; durationMs: number };
```

**TimeoutHandle** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
type TimeoutHandle = ReturnType<typeof setTimeout>;
```

**IntervalHandle** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
type IntervalHandle = ReturnType<typeof setInterval>;
```

**PerformanceWithMemory** (type) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
type PerformanceWithMemory = Performance & {
  memory?: {
    usedJSHeapSize?: number;
    totalJSHeapSize?: number;
    jsHeapSizeLimit?: number;
  };
};
```

**PerformanceDiagnosticsCollector** (class) — [source](../src/shared/diagnostics/performance-diagnostics.ts)

```typescript
export class PerformanceDiagnosticsCollector {
  private readonly now: () => number;
  private readonly notificationIntervalMs: number;
  private readonly eventLoopSampleIntervalMs: number;
  private readonly frameWindowMs: number;
  private readonly mainThreadWindowMs: number;
  private readonly targetFrameIntervalMs: number;
  private readonly frameGapResetMs: number;
  private readonly readHeapMemory: () => HeapMemorySample | null;
  private readonly observeEntries: DiagnosticsEntryObserver;
  private readonly subscribers = new Set<(snapshot: PerformanceDiagnosticsSnapshot) => void>();
  private readonly activeOperations = new Map<string, OperationState>();
  private readonly sourceTotals = EMPTY_TOTALS();
  private readonly decodeTotals = EMPTY_TOTALS();
  private readonly canvasSurfaces = new Map<string, CanvasSurfaceState>();
  private readonly gcByKind = new Map<string, number>();
  private readonly observerStops: Array<() => void> = [];
  private operationSequence = 0;
  private started = false;
  private disposed = false;
  private startedAtMs = 0;
  private lastNotificationAtMs = Number.NEGATIVE_INFINITY;
  private notificationTimer: TimeoutHandle | null = null;
  private eventLoopTimer: IntervalHandle | null = null;
  private lastEventLoopProbeAtMs = 0;
  private eventLoopSamples = 0;
  private eventLoopDelayMs = 0;
  private longTaskCount = 0;
  private longTaskDurationMs = 0;
  private longestLongTaskMs = 0;
  private reportedTransientBytes = 0;
  private heapSamples = 0;
  private lastHeapUsedBytes: number | null = null;
  private currentHeapUsedBytes: number | null = null;
  private currentHeapAllocatedBytes: number | null = null;
  private heapLimitBytes: number | null = null;
  private peakHeapUsedBytes: number | null = null;
  private observedHeapGrowthBytes = 0;
  private observedHeapReleaseBytes = 0;
  private gcCount = 0;
  private gcDurationMs = 0;
  private longestGcDurationMs = 0;
  private longTaskObserverSupported = false;
  private gcObserverSupported = false;
  private heapMemorySupported = false;
  private renderCount = 0;
  private renderDurationMs = 0;
  private lastRenderDurationMs = 0;
  private longestRenderDurationMs = 0;
  private frameSamples: FrameSample[] = [];
  private lastFrameAtMs: number | null = null;
  private totalDroppedFrames = 0;
  private eventLoopDelaySamples: TimedWorkSample[] = [];
  private longTaskSamples: TimedWorkSample[] = [];

  /** Initializes the instance from the supplied arguments. */
  constructor(options: PerformanceDiagnosticsOptions = {}) ;

  /** Starts observers and the low-frequency event-loop probe. Safe to call twice. */
  start() ;

  /** Releases resources owned by this instance. */
  dispose() ;

  /** Publishes the current snapshot to a new listener and returns its removal callback. */
  subscribe(listener: (snapshot: PerformanceDiagnosticsSnapshot) => void) ;

  /** Combines completed and active measurements into a resource snapshot. */
  snapshot(): PerformanceDiagnosticsSnapshot ;

  /** Begins the source read. */
  beginSourceRead(options: { label?: string; totalBytes?: number | null; phase?: string } = {}) ;

  /** Begins the decode. */
  beginDecode(options: { label?: string; totalBytes?: number | null; phase?: string } = {}) ;

  /** Measures the source read. */
  async measureSourceRead<T>(
    options: { label?: string; totalBytes?: number | null; phase?: string },
    operation: (progress: DiagnosticsOperationHandle) => Promise<T>,
  ) ;

  /** Measures the decode. */
  async measureDecode<T>(
    options: { label?: string; totalBytes?: number | null; phase?: string },
    operation: (progress: DiagnosticsOperationHandle) => Promise<T>,
  ) ;

  /** Records the source read. */
  recordSourceRead(bytes: number, durationMs: number) ;

  /** Records the decode. */
  recordDecode(bytes: number, durationMs: number) ;

  /** Records the transient allocation. */
  recordTransientAllocation(bytes: number) ;

  /** Samples performance.memory when available, or accepts an injected sample. */
  sampleHeapMemory(sample: HeapMemorySample | null = this.readHeapMemory()) ;

  /** Records the long task. */
  recordLongTask(durationMs: number) ;

  /** Records the garbage collection. */
  recordGarbageCollection(durationMs: number, kind = "unspecified") ;

  /** Times a synchronous canvas render. Set frame=true for FPS/drop estimates. */
  beginRender(options: { frame?: boolean; frameTimestampMs?: number } = {}): RenderSpan ;

  /** Records the render. */
  recordRender(durationMs: number) ;

  /** Records one animation-presented frame; render timing is recorded separately. */
  recordFrame(timestampMs = this.now()) ;

  /** Records the canvas surface. */
  recordCanvasSurface(
    id: string,
    surface: { width: number; height: number },
    options: { bytesPerPixel?: number; gpuSurfaceCopies?: number } = {},
  ) ;

  /** Removes the canvas surface. */
  removeCanvasSurface(id: string) ;

  /** Begins the operation. */
  private beginOperation(
    kind: DiagnosticsOperationKind,
    options: { label?: string; totalBytes?: number | null; phase?: string },
  ): DiagnosticsOperationHandle ;

  /** Updates the operation. */
  private updateOperation(operation: OperationState, update: OperationProgressUpdate) ;

  /** Records the completed operation. */
  private recordCompletedOperation(kind: DiagnosticsOperationKind, bytes: number, durationMs: number) ;

  /** Returns the aggregate counters for the requested operation category. */
  private totalsFor(kind: DiagnosticsOperationKind) ;

  /** Copies current operation measurements for diagnostics subscribers. */
  private activeOperationSnapshot(operation: OperationState, capturedAtMs: number): ActiveDiagnosticsOperation ;

  /** Copies aggregate measurements without exposing mutable counters. */
  private operationTotalsSnapshot(totals: OperationTotals, activeOperations: number, durationMs: number) ;

  /** Samples the event loop delay. */
  private sampleEventLoopDelay() ;

  /** Trims the frame samples. */
  private trimFrameSamples(nowMs: number) ;

  /** Trims the main thread samples. */
  private trimMainThreadSamples(nowMs: number) ;

  /** Publishes changed measurements immediately or schedules one throttled notification. */
  private markDirty(immediate = false) ;

  /** Emits the snapshot. */
  private emitSnapshot() ;
}
```

</details>

<details>
<summary>src/shared/time (2 declarations)</summary>

```mermaid
classDiagram
  class T0["AdaptiveTimeGridOptions"]
  <<interface>> T0
  class T1["TimeGridLineBudgetOptions"]
  <<interface>> T1
```

**AdaptiveTimeGridOptions** (interface) — [source](../src/shared/time/time-grid.ts)

```typescript
export interface AdaptiveTimeGridOptions {
  /** Event-relative review keeps sample-friendly one-second ticks when close in. */
  candidateRelative?: boolean;
  /** Approximate maximum grid intervals across a wide viewport. Defaults to 24. */
  targetGridLines?: number;
}
```

**TimeGridLineBudgetOptions** (interface) — [source](../src/shared/time/time-grid.ts)

```typescript
export interface TimeGridLineBudgetOptions {
  /** Minimum clear space between adjacent labels. Defaults to 12 CSS pixels. */
  minimumLabelGapPx?: number;
  /** Upper bound retained for very wide viewports. Defaults to 24. */
  maximumGridLines?: number;
}
```

</details>

<!-- END GENERATED TYPE MODELS -->
