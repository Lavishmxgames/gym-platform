import { expectNoHorizontalScroll, L, signIn } from "./support/app";
import { msg } from "./support/env";
import { expect, test } from "./support/fixtures";

// An account made in the Supabase dashboard has no privacy consent (ADR 0021): the app sends it to /app/consent until it accepts.
// This account is used once per seed. Run pnpm --filter @gym/db e2e:seed before running the suite again.
test.use({ storageState: { cookies: [], origins: [] } });

test("an account without consent is sent to the consent screen, accepts and lands in the app", async ({ page, noConsentCreds }) => {
  await signIn(page, noConsentCreds);
  await expect(page).toHaveURL(/\/en\/app\/consent$/);
  await expect(page.getByRole("heading", { level: 1, name: msg("Consent.title") })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Nothing else of the private area opens without it
  await page.goto(`${L}/app/check-in`);
  await expect(page).toHaveURL(/\/en\/app\/consent$/);

  // The box is required, the server says so
  await page.getByRole("button", { name: msg("Consent.submit") }).click();
  await expect(page.getByText(msg("Consent.errors.consent_required"))).toBeVisible();
  await expect(page).toHaveURL(/\/en\/app\/consent$/);

  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: msg("Consent.submit") }).click();
  await expect(page).toHaveURL(/\/en\/app$/);
  await expect(page.getByRole("heading", { level: 1, name: msg("Dashboard.title") })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // And the gate stays open afterwards
  await page.goto(`${L}/app/check-in`);
  await expect(page).toHaveURL(/\/en\/app\/check-in$/);
});
