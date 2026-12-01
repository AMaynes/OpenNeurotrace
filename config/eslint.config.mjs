/*
Purpose: Configures static analysis for the NeuroTrace TypeScript and React source.
File Dependencies: None.
*/


import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Keep generated output and local probes out of linting.
  globalIgnores([
    ".next/**",
    "out/**",
    "dist/**",
    "pages-dist/**",
    "work/**",
    "outputs/**",
    ".wrangler/**",
    ".npm-cache/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
