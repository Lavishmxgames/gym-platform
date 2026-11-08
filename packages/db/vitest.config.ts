import { defineConfig } from "vitest/config";

// Every test file starts its own in memory PostgreSQL and applies all the migrations in its hooks, and that time grows with
// each new migration. 60 seconds leaves room on a slow runner, the tests themselves keep 30 (issue 109).
export default defineConfig({ test: { include: ["src/**/*.test.ts"], testTimeout: 30000, hookTimeout: 60000 } });
