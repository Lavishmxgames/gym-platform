import type { Page } from "@playwright/test";
import type { Credentials } from "../guard";
import { expect } from "./fixtures";
import { msg } from "./env";

/** Every path in the suite is English, the words come from messages/en.json */
export const L = "/en";

/** A page never scrolls sideways: the check of the 320 px pass, it also runs at desktop width where it is trivially true */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `the page scrolls sideways by ${overflow} px`).toBeLessThanOrEqual(1);
}

/** Opens a page of the app (a path without the locale, such as /app/check-in), waits for its main heading and checks the width */
export async function open(page: Page, path: string, heading?: string | RegExp): Promise<void> {
  await page.goto(`${L}${path}`);
  if (heading !== undefined) await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  await expectNoHorizontalScroll(page);
}

/** Signs in through the form, the way a person does. The last step waits for the private area */
export async function signIn(page: Page, creds: Credentials): Promise<void> {
  await page.goto(`${L}/login`);
  await expect(page.getByRole("heading", { level: 1, name: msg("Auth.loginTitle") })).toBeVisible();
  await page.getByLabel(msg("Auth.email"), { exact: true }).fill(creds.email);
  await page.getByLabel(msg("Auth.password"), { exact: true }).fill(creds.password);
  await page.getByRole("button", { name: msg("Auth.loginSubmit") }).click();
  await page.waitForURL(/\/en\/app(\/|$)/);
}

/**
 * A calendar day (YYYY-MM-DD) counted back from today in UTC. The profile time zone can put "today" up to one calendar day away from the
 * UTC day, so the suite only asks for days well inside the window (today to 14 days back): 2 to 12 days back is never in the future
 * and never past the window, whatever the zone is
 */
export function dayAgo(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}
