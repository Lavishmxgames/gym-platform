import { L, expectNoHorizontalScroll, signIn } from "./support/app";
import { msg } from "./support/env";
import { expect, test } from "./support/fixtures";

// Last on purpose: signing out ends every session of the account, including the one the other specs reuse
test.use({ storageState: { cookies: [], origins: [] } });

test("a wrong password is refused", async ({ page, creds }) => {
  await page.goto(`${L}/login`);
  await page.getByLabel(msg("Auth.email"), { exact: true }).fill(creds.email);
  await page.getByLabel(msg("Auth.password"), { exact: true }).fill(`${creds.password}-wrong`);
  await page.getByRole("button", { name: msg("Auth.loginSubmit") }).click();
  await expect(page.getByText(msg("Auth.errors.invalid_credentials"))).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("signs in and signs out", async ({ page, creds }) => {
  await page.goto(`${L}/app`);
  await expect(page).toHaveURL(/\/en\/login/);

  await signIn(page, creds);
  await expect(page.getByRole("heading", { level: 1, name: msg("Dashboard.title") })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.locator("summary", { hasText: msg("AppShell.menu.button") }).click();
  await page.getByRole("button", { name: msg("AppShell.menu.signOut") }).click();
  await expect(page).not.toHaveURL(/\/app/);

  await page.goto(`${L}/app`);
  await expect(page).toHaveURL(/\/en\/login/);
});
