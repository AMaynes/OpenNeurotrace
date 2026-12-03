/*
Purpose: Protects the static GitHub Pages artifact contract.
File Dependencies: Launch OpenNeurotrace.cmd, Launch OpenNeurotrace.command, config/launch-windows.mjs, config/package.json, pages-dist/.
*/


import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, readFile, readdir, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const releaseRoot = new URL("../../pages-dist/", import.meta.url);

test("GitHub Pages output is self-contained and uses relative runtime assets", async () => {
  const html = await readFile(new URL("index.html", releaseRoot), "utf8");

  assert.match(html, /<title>OpenNeurotrace<\/title>/i);
  assert.match(html, /<link rel="icon" href="\.\/favicon\.png" type="image\/png" sizes="64x64"/i);
  assert.match(
    html,
    /<link rel="canonical" href="https:\/\/amaynes\.github\.io\/OpenNeurotrace\/"/i,
  );
  assert.match(
    html,
    /(?:src|href)="\.\/assets\/[^"/]+-[A-Za-z0-9_-]{8,}\.(?:js|css)"/i,
  );
  assert.doesNotMatch(html, /(?:src|href)="\/(?:_next|assets)\//i);
  assert.doesNotMatch(html, /__next_f|react-server-dom|\/api\//i);

  const localReferences = [...html.matchAll(/(?:src|href)="([^"]+)"/gi)]
    .map((match) => match[1])
    .filter((reference) => !/^(?:https?:|data:|#)/i.test(reference));

  assert.ok(localReferences.length >= 2, "the release links its JavaScript and CSS assets");
  for (const reference of localReferences) {
    assert.match(reference, /^\.\//, `${reference} must remain relative for a project Pages path`);
    await access(new URL(reference.slice(2), releaseRoot));
  }

  await access(new URL("og.png", releaseRoot));
  await assert.rejects(access(new URL("server/", releaseRoot)));

  const assetNames = await readdir(new URL("assets/", releaseRoot));
  const scripts = assetNames.filter((name) => /\.js$/i.test(name));
  assert.ok(scripts.length > 0, "the release contains a hashed JavaScript bundle");
  assert.ok(
    assetNames.some((name) => /\.css$/i.test(name)),
    "the release contains a hashed stylesheet",
  );

  const javascript = (
    await Promise.all(
      scripts.map((name) => readFile(new URL(`assets/${name}`, releaseRoot), "utf8")),
    )
  ).join("\n");
  assert.doesNotMatch(javascript, /next\/headers|react-server-dom|dist\/server|\/_next\//i);
});

test("macOS launcher hosts the static viewer on a chosen loopback port", async () => {
  const launcherUrl = new URL("../../Launch OpenNeurotrace.command", import.meta.url);
  const [launcher, launcherStats, packageSource] = await Promise.all([
    readFile(launcherUrl, "utf8"),
    stat(launcherUrl),
    readFile(new URL("../../config/package.json", import.meta.url), "utf8"),
  ]);
  const packageJson = JSON.parse(packageSource);

  if (process.platform !== "win32") {
    assert.notEqual(launcherStats.mode & 0o111, 0, "the Finder launcher is executable");
  }
  assert.match(launcher, /^#!\/bin\/zsh/);
  assert.match(launcher, /display dialog[\s\S]*default answer defaultPort[\s\S]*buttons \{"Cancel", "Start"\}/);
  assert.match(launcher, /numeric_port < 1024 \|\| numeric_port > 65535/);
  assert.match(launcher, /lsof -nP -iTCP:"\$PORT" -sTCP:LISTEN/);
  assert.match(launcher, /node config\/setup\.mjs[\s\S]*npm ci/);
  assert.match(launcher, /npm ci/);
  assert.match(launcher, /npm run build:pages/);
  assert.match(launcher, /LOCAL_URL="http:\/\/127\.0\.0\.1:\$PORT\/"/);
  assert.match(launcher, /\/usr\/bin\/open "\$LOCAL_URL"/);
  assert.match(launcher, /npm run preview:local -- --port "\$PORT"/);
  assert.equal(
    packageJson.scripts["preview:local"],
    "vite preview --config config/vite.pages.config.ts --host 127.0.0.1 --strictPort",
  );
});

test("Windows launcher resolves its helper and rejects a port outside the launcher range", async () => {
  const batch = await readFile(new URL("../../Launch OpenNeurotrace.cmd", import.meta.url), "utf8");
  assert.match(batch, /where node\.exe/);
  assert.match(batch, /where npm\.cmd/);
  assert.match(batch, /node "%~dp0config\\launch-windows\.mjs"/);

  const helper = fileURLToPath(new URL("../../config/launch-windows.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [helper], {
    encoding: "utf8",
    env: { ...process.env, NEUROTRACE_PORT: "65536", NEUROTRACE_NO_OPEN: "1" },
    timeout: 5000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /NEUROTRACE_PORT must be a number from 1024 through 65535/);
});

test("MATLAB processing workers are bundled and resolve under a GitHub Pages project path", async () => {
  const assetNames = await readdir(new URL("assets/", releaseRoot));
  const entryNames = assetNames.filter((name) => /^index-.*\.js$/.test(name));
  const entrySource = (await Promise.all(entryNames.map((name) =>
    readFile(new URL(`assets/${name}`, releaseRoot), "utf8")))).join("\n");
  const relativeUrlReferences = [...entrySource.matchAll(/new URL\(\s*["'`]([^"'`]+)["'`]\s*,\s*import\.meta\.url/g)]
    .map((match) => match[1]);
  for (const stem of ["matlab-display-worker", "full-window-spectrogram-worker", "file-window-worker", "directory-event-worker"]) {
    const matches = assetNames.filter((name) => name.startsWith(`${stem}-`) && name.endsWith(".js"));
    assert.equal(matches.length, 1, `${stem} must be emitted exactly once`);
    const name = matches[0];
    const reference = relativeUrlReferences.find((value) => value.endsWith(name));
    assert.ok(reference === name || reference === `./${name}`, `${stem} is loaded relative to its importing bundle`);
    // The Pages base is a project subdirectory, not the web origin root.
    const workerUrl = new URL(reference, "https://amaynes.github.io/OpenNeurotrace/assets/index-test.js");
    assert.equal(workerUrl.pathname, `/OpenNeurotrace/assets/${name}`);
    const worker = await readFile(new URL(`assets/${name}`, releaseRoot), "utf8");
    assert.ok(worker.length > 1024, `${stem} contains its computation, not a missing-asset shell`);
    assert.match(worker, /\.onmessage\s*=/, `${stem} registers its message handler`);
    assert.doesNotMatch(worker, /(?:from|import\s*\()\s*["'`][^"'`]+\.tsx?["'`]/,
      `${stem} must not import uncompiled TypeScript at runtime`);
    assert.doesNotMatch(worker, /<!doctype|<html/i, `${stem} must be JavaScript, never an HTML fallback`);
  }
});
