import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadE2eConfig, type AccountName } from "./e2e/guard";
import type { TestOptions } from "./e2e/support/fixtures";

// End to end suite (issue 56, docs/e2e.md). It runs ONLY against a local Next.js server pointed at the gym-QAE Supabase project.
// The values come from environment variables. For a local run they are read from apps/web/.env.e2e.local, which git ignores.
// A variable that is already in the environment wins over the file (that is how the manual workflow passes its secrets).
const envFile = join(import.meta.dirname, ".env.e2e.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Throws, naming the variables and never a value, unless the project is gym-QAE and the accounts are the synthetic ones
const config = loadE2eConfig(process.env);

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${PORT}`;
// Always next dev. A production build is not supported on purpose: its public values are baked in at build time and could not be proved to be QAE
const command = `pnpm exec next dev --port ${PORT}`;

const storage = (name: AccountName) => join(import.meta.dirname, "e2e", ".auth", `${name}.json`);

export default defineConfig<TestOptions>({
  testDir: "./e2e",
  testMatch: /.*\.(spec|setup)\.ts$/,
  outputDir: "./test-results",
  // One worker and file order: the flows build on each other (import, then train, then history) and write to one shared project
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]] : [["list"]],
  use: {
    baseURL,
    locale: "en-US",
    // A service worker could answer requests outside the guard of the fixtures
    serviceWorkers: "block",
    timezoneId: "UTC",
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
    // Traces can hold what was typed and the session, so they are off. A screenshot of a failure holds only synthetic data
    trace: "off",
    screenshot: "only-on-failure",
  },
  webServer: {
    command,
    url: `${baseURL}/en/login`,
    // NEVER reuse a server that is already running: it could be pointed at gym-dev
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: "ignore",
    stderr: "pipe",
    env: {
      // These win over apps/web/.env.local (Next.js never overrides a variable that is already set), so the app talks to gym-QAE
      NEXT_PUBLIC_SUPABASE_URL: config.supabaseUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: config.publishableKey,
      // No CAPTCHA widget: the QAE project must have CAPTCHA protection off (docs/e2e.md)
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: "",
      // A made up value for the local run against gym-QAE, it keys the attempt limit hashes only (docs/bots-abuse.md). Needs migration 0049 on gym-QAE
      AUTH_THROTTLE_SECRET: "e2e-only-attempt-limit-secret-0123456789",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts$/, use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    {
      // Compiles every route of the specs once (next dev compiles on the first request), so no flow pays for a cold compile. Read only
      name: "warmup",
      testMatch: /warmup\.setup\.ts$/,
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, storageState: storage("desktop"), account: "desktop" },
    },
    {
      name: "desktop",
      testIgnore: /\.setup\.ts$/,
      dependencies: ["setup", "warmup"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, storageState: storage("desktop"), account: "desktop" },
    },
    {
      // The same flows at 320 px, with their own account and their own data
      name: "mobile-320",
      testIgnore: /\.setup\.ts$/,
      dependencies: ["setup", "warmup", "desktop"],
      use: { ...devices["Pixel 5"], viewport: { width: 320, height: 640 }, storageState: storage("mobile"), account: "mobile" },
    },
  ],
});
