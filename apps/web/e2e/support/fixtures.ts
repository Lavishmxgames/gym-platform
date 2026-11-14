import { test as base, expect } from "@playwright/test";
import type { AccountName, Credentials } from "../guard";
import { credentialsFor } from "./env";

export type TestOptions = { account: AccountName };
type Fixtures = { creds: Credentials; noConsentCreds: Credentials; qaeOnly: void };

const SUPABASE_HOST = /(^|\.)supabase\.(co|com|in|net)$/i;

/**
 * The test. Besides the account of the project it adds a second guard to the one of the configuration: if the BROWSER ever asks any
 * Supabase host other than gym-QAE, the request is stopped and the test fails. (The server side calls are covered by the guard of the
 * configuration, which points the server at gym-QAE, and by the accounts, which exist only there.)
 */
export const test = base.extend<TestOptions & Fixtures>({
  account: ["desktop", { option: true }],
  creds: async ({ account }, use) => {
    await use(credentialsFor(account));
  },
  // The account of the same run (desktop or 320 px) that has no privacy consent recorded
  noConsentCreds: async ({ account }, use) => {
    await use(credentialsFor(account === "mobile" ? "mobileNoConsent" : "desktopNoConsent"));
  },
  qaeOnly: [
    async ({ context }, use) => {
      const { e2eConfig } = await import("./env");
      const allowed = new URL(e2eConfig.supabaseUrl).hostname;
      const refused: string[] = [];
      await context.route(
        (url) => SUPABASE_HOST.test(url.hostname) && url.hostname !== allowed,
        async (route) => {
          refused.push(new URL(route.request().url()).hostname);
          await route.abort();
        },
      );
      await use();
      expect(refused, "the browser asked a Supabase project that is not gym-QAE").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
