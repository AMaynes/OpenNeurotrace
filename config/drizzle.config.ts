/*
Purpose: Configures optional SQLite-compatible Drizzle migration generation.
File Dependencies: config/drizzle/, src/infrastructure/d1/schema.ts.
*/


import { defineConfig } from "drizzle-kit";

export default defineConfig({
  out: "./config/drizzle",
  schema: "./src/infrastructure/d1/schema.ts",
  dialect: "sqlite",
});
