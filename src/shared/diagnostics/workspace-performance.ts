/*
Purpose: Owns the diagnostics collector shared by the workspace and its rendering and reading modules.
File Dependencies: src/shared/diagnostics/performance-diagnostics.ts.
*/


import {
  PerformanceDiagnosticsCollector,
} from "./performance-diagnostics";

export const performanceDiagnostics = new PerformanceDiagnosticsCollector();
