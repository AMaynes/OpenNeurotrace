# NeuroTrace

NeuroTrace opens local EEG recordings for waveform review and annotation. Recording samples stay in the browser. It is a research tool, not a validated diagnostic system.

## Run and check

Requires Node.js 22.13 or newer and npm. Install locked dependencies:

```sh
node config/setup.mjs
npm ci
npm run dev
```

Setup creates local tool entry files. Run it again after pulling changes to the tracked configs. Update dependencies with `npm --prefix config install --package-lock-only <package>`, then rerun setup and `npm ci`.

For the static browser build:

```sh
npm run build:pages
npm run preview:local -- --port 4173
```

Run `npm run check` before publishing. It checks source conventions, TypeScript, lint, both build targets, and the test suite. `npm test` also builds both targets. `npm run test:pages` checks the static release. `npm run docs:check` checks documentation inventories and local links; `npm run docs:generate` refreshes source/type inventories after structural edits.

On macOS, **Launch NeuroTrace.command** prepares the static build, asks for a port, and opens the viewer. Keep its Terminal window open; Control-C stops it. Initial dependency installation needs internet access. This launcher was not executed during the Windows cleanup audit.

[Open the viewer](https://amaynes.github.io/neurotrace-eeg-studio/) · [Technical reference](docs/PROJECT_DOC.md) · [Repository map](STRUCTURE.md) · [Open work](TODO.md)

## Use

Choose **Load a recording**, then **Files** or **Folder**. Select EDF/EDF+, MAT, or matching MAT + DAT files. Confirm the preview to open a recording. Use **Info** for file/performance details, **Viewing Tools** for display controls, and **Labels** for review. **Save** writes portable review files; browser recovery is separate.

The [feature index](docs/PROJECT_DOC.md#feature-index) covers ingestion, directories, navigation, labels, montages, filtering, spectrograms, timing, controls, tutorials, recovery, exports, and diagnostics. Numerical assumptions and deliberate differences from MATLAB are documented there.

## Development workflow

Choose an item from [TODO](TODO.md) and define its behavior and checks. Implement it in the owning feature or infrastructure directory, run the relevant checks, and update the project reference and TODO when the work is verified. Regenerate the repository map after moving files.

## Development standards

Follow [Unvibe Coding a Codebase](https://github.com/AMaynes/A-Guide-on-Anti-Slop-Vibe-Coding/blob/main/Unvibe-Coding-a-Codebase.md). Cleanup preserves outputs, interactions, stored data, errors, and ordering. Behavior changes need their own scope and verification.

- Use descriptive names and cohesive modules. Preserve external names, persisted keys, and format contracts.
- Begin authored code with **Purpose:** and **File Dependencies:**, then exactly two blank lines. Use project-relative paths or **None**. A required shell shebang precedes the header. JSON, binary assets, generated output, and vendored code retain their required formats.
- Document function contracts with complete sentences. Explain units, ownership, cancellation, and non-obvious boundaries. Source checks enforce comments on named application functions and declared test helpers. A test title or surrounding operation supplies context for short inline callbacks. See the [cleanup audit](docs/PROJECT_DOC.md#cleanup-verification) for scope.
- Consolidate only equivalent behavior. Keep distinct error contracts separate. Check callers, dynamic imports, build configuration, and compatibility use before deleting code.
- Keep facts in one authoritative location: commands/standards here, contracts in the technical reference, paths in STRUCTURE, outstanding work in TODO.
- Match verification to risk. Do not change expected results to conceal behavior differences. Use synthetic data in committed fixtures and screenshots.
- Do not commit recordings, credentials, browser caches, generated builds, or local investigation files.

The layout follows the guide. `src/app/` holds the entry points, `src/features/` groups the product code, `src/shared/` holds reused utilities, and `src/infrastructure/` owns file access, storage, and hosting. Tests are grouped under `tests/`. Tracked tool configuration lives in `config/`. [STRUCTURE](STRUCTURE.md) lists the owning files.

## Publishing

`main` is the routine push and GitHub Pages deployment branch. The workflow runs `npm run check`, then publishes `pages-dist/`. Never edit deployed bundles directly.

`pre-unvibecode-backup` preserves cleanup's starting commit, `83d566e468b7a9fbab6198ae1fcd738bc5845a0a`. It is not a development branch. The older `backup` branch is a separate point-in-time copy. Ordinary publishing does not change either backup.
