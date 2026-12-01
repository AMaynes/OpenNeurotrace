/*
Purpose: Prepares and serves the OpenNeurotrace static viewer from the Windows launcher.
File Dependencies: config/package.json, config/setup.mjs, config/vite.pages.config.ts.
*/


import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { createInterface } from "node:readline/promises";
import { setTimeout as delay } from "node:timers/promises";

const projectRoot = new URL("../", import.meta.url);
const host = "127.0.0.1";
const defaultPort = 4173;

/** Accepts a decimal port in the same range as the macOS launcher. */
function parsePort(value) {
  if (!/^\d+$/.test(value)) return null;
  const port = Number(value);
  return port >= 1024 && port <= 65535 ? port : null;
}

/** Waits for a loopback bind check to release its socket before returning. */
function canListen(port) {
  return new Promise((resolve) => {
    const socket = createServer();
    socket.once("error", () => resolve(false));
    socket.listen(port, host, () => socket.close((error) => resolve(!error)));
  });
}

/** Uses a preset port or prompts until a port is available or the user cancels. */
async function choosePort() {
  const preset = process.env.NEUROTRACE_PORT;
  if (preset) {
    const port = parsePort(preset);
    if (port === null) throw new Error("NEUROTRACE_PORT must be a number from 1024 through 65535.");
    if (!await canListen(port)) throw new Error(`Port ${port} is unavailable.`);
    return port;
  }

  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    while (true) {
      const input = (await prompt.question(`Port [${defaultPort}], or Q to cancel: `)).trim();
      if (/^q(?:uit)?$/i.test(input)) return null;
      const port = input ? parsePort(input) : defaultPort;
      if (port === null) {
        console.error("Enter a whole-number port from 1024 through 65535.");
        continue;
      }
      if (await canListen(port)) return port;
      console.error(`Port ${port} is unavailable.`);
    }
  } finally {
    prompt.close();
  }
}

/** Runs a fixed npm command in the repository. The only variable argument is a validated port. */
async function runNpm(command, failureMessage) {
  const child = spawn(`npm ${command}`, {
    cwd: projectRoot,
    shell: true,
    stdio: "inherit",
  });
  const [code, signal] = await once(child, "exit");
  if (signal === "SIGINT" || signal === "SIGTERM" || [130, 143, 0xc000013a, -1073741510].includes(code)) return false;
  if (code !== 0) throw new Error(failureMessage);
  return true;
}

/** Opens the default Windows browser after the local preview responds. */
async function openWhenReady(url, signal) {
  const deadline = Date.now() + 20_000;
  while (!signal.aborted && Date.now() < deadline) {
    const response = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]),
    }).catch(() => null);
    await response?.body?.cancel();
    if (response?.ok && !signal.aborted) {
      const opener = spawn(`start "" ${url}`, { shell: true, stdio: "ignore", windowsHide: true });
      const [code] = await once(opener, "exit");
      if (code !== 0) throw new Error(`Open ${url} in your browser.`);
      return;
    }
    await delay(250, undefined, { signal }).catch(() => {});
  }
}

/** Builds the same static release as the macOS launcher and keeps the preview in this console. */
async function launch() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 13)) throw new Error("OpenNeurotrace requires Node.js 22.13 or newer.");

  const port = await choosePort();
  if (port === null) return;
  await import("./setup.mjs");

  if (!existsSync(new URL("node_modules/vite", projectRoot))) {
    console.log("Preparing OpenNeurotrace for its first local launch...");
    if (!await runNpm("ci", "Could not install the local components. Check your internet connection and try again.")) return;
  }
  console.log("Building the local viewer...");
  if (!await runNpm("run build:pages", "Could not build the local viewer.")) return;

  const url = `http://${host}:${port}/`;
  console.log(`\nOpenNeurotrace is starting at ${url}\nKeep this window open. Press Ctrl+C to stop the viewer.\n`);
  const readiness = new AbortController();
  const opener = process.platform === "win32" && process.env.NEUROTRACE_NO_OPEN !== "1"
    ? openWhenReady(url, readiness.signal).catch((error) => console.error(error.message))
    : undefined;
  try {
    await runNpm(`run preview:local -- --port ${port}`, "The local preview stopped unexpectedly.");
  } finally {
    readiness.abort();
    await opener;
  }
}

try {
  await launch();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
