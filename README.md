# OpenNeurotrace

OpenNeurotrace opens local EEG recordings for waveform review and annotation. Recording samples stay in the browser. It is a research tool, not a validated diagnostic system.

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

[Open the viewer](https://amaynes.github.io/OpenNeurotrace/) · [Documentation](#documentation)

## Desktop launchers

Install Node.js 22.13 or newer with npm, then download or clone the full repository. If you downloaded a ZIP, extract it before launching.

1. Double-click the launcher for your system. [Windows](Launch%20OpenNeurotrace.cmd) · [macOS](Launch%20OpenNeurotrace.command)
2. Accept port **4173** or enter another available port. The launcher installs any required dependencies on the first run, builds the local viewer, and opens it in your browser.
3. Keep the terminal window open while using the viewer. Press **Ctrl+C** in that window to stop it.

The first installation needs internet access. The viewer serves on `127.0.0.1` and opens in your regular browser.

## Use

Choose **Load a recording** and pick **EDF / EDF+**, **MAT + DAT**, or **MAT**. Use **Files** or **Folder**, or drop files or a folder onto the loader. The first recording opens automatically. Use **Info** for file and performance details, **Viewing Tools** for display controls, and **Labels** for review. **Save** writes portable review files.

For folders, click the folder name above the session tabs to browse batches of 50. Use **Previous**, **Next**, or enter a batch number to jump farther. Waveforms load as you open recordings.

## Documentation

- **Project reference** covers setup, viewer workflows, recording and export formats, signal processing, architecture, and validation. It includes screenshots, numerical assumptions, and differences from MATLAB. [Project reference](docs/PROJECT_DOC.md) · [Feature index](docs/PROJECT_DOC.md#feature-index)
- **Repository map** lists each directory's purpose and links to the source, tests, and configuration files it contains. [Repository map](docs/Repo-Structure.md)

## Development workflow

Define the expected behavior and checks for each change. Implement it in the owning feature or infrastructure directory, run the relevant checks, and update the project reference when behavior changes. Regenerate the repository map after moving files.

## Development standards

Follow [Unvibe Coding a Codebase](https://github.com/AMaynes/A-Guide-on-Anti-Slop-Vibe-Coding/blob/main/Unvibe-Coding-a-Codebase.md). Cleanup preserves outputs, interactions, stored data, errors, and ordering. Behavior changes need their own scope and verification.

- Use descriptive names and cohesive modules. Preserve external names, persisted keys, and format contracts.
- Begin authored code with **Purpose:** and **File Dependencies:**, then exactly two blank lines. Use project-relative paths or **None**. Launchers may start with their shell directive. JSON, binary assets, generated output, and vendored code retain their required formats.
- Document function contracts with complete sentences. Explain units, ownership, cancellation, and non-obvious boundaries. Source checks enforce comments on named application functions and declared test helpers. A test title or surrounding operation supplies context for short inline callbacks. See the [cleanup audit](docs/PROJECT_DOC.md#cleanup-verification) for scope.
- Consolidate only equivalent behavior. Keep distinct error contracts separate. Check callers, dynamic imports, build configuration, and compatibility use before deleting code.
- Keep commands and standards here, contracts in the technical reference, and file paths in the repository map.
- Match verification to risk. Do not change expected results to conceal behavior differences. Use synthetic data in committed fixtures and screenshots.
- Do not commit recordings, credentials, browser caches, generated builds, or local investigation files.

The layout follows the guide. `src/app/` holds the entry points, `src/features/` groups the product code, `src/shared/` holds reused utilities, and `src/infrastructure/` owns file access, storage, and hosting. Tests are grouped under `tests/`. Tracked tool configuration lives in `config/`.

## Publishing

`main` is the routine push and GitHub Pages deployment branch. The workflow runs `npm run check`, then publishes `pages-dist/`. Never edit deployed bundles directly.

`pre-unvibecode-backup` preserves cleanup's starting commit, `83d566e468b7a9fbab6198ae1fcd738bc5845a0a`. It is not a development branch. The older `backup` branch is a separate point-in-time copy. Ordinary publishing does not change either backup.
