/*
Purpose: Reproducible, browser-only GitHub Pages build.
File Dependencies: assets/, config/postcss.config.mjs, src/app/index.html.
*/


/*
This configuration deliberately excludes vinext, React Server Components,
Cloudflare adapters, and application-server bindings. Every runtime asset is
emitted beneath pages-dist with a document-relative URL.
*/

import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

/** Resolves local paths independently of the shell's working directory. */
const configPath = (relativePath: string) =>
  fileURLToPath(new URL(relativePath, import.meta.url));

export default defineConfig({
  root: configPath("../src/app"),
  envDir: configPath(".."),
  base: "./",
  plugins: [react()],
  publicDir: configPath("../assets"),
  css: { postcss: configPath(".") },
  build: {
    assetsDir: "assets",
    cssCodeSplit: true,
    emptyOutDir: true,
    outDir: configPath("../pages-dist"),
    sourcemap: false,
  },
});
