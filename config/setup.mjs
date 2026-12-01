/*
Purpose: Creates the local root files that npm, TypeScript, and vinext discover.
File Dependencies: config/package.json, config/package-lock.json, config/tsconfig.json, config/vite.config.ts.
*/


import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const files = [
  ["package.json", readFileSync(new URL("./package.json", import.meta.url))],
  ["package-lock.json", readFileSync(new URL("./package-lock.json", import.meta.url))],
  ["tsconfig.json", '{ "extends": "./config/tsconfig.json" }\n'],
  ["vite.config.ts", 'export { default } from "./config/vite.config";\n'],
];

// Prepare every file before publishing it. A reader sees either complete version.
const work = join(root, "work");
mkdirSync(work, { recursive: true });
const staging = mkdtempSync(join(work, "tool-config-"));
try {
  for (const [name, contents] of files) writeFileSync(join(staging, name), contents);
  for (const [name] of files) renameSync(join(staging, name), join(root, name));
} finally {
  rmSync(staging, { recursive: true, force: true });
}
