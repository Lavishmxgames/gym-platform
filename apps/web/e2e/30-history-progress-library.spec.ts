import { expectNoHorizontalScroll, open } from "./support/app";
import { msg } from "./support/env";
import { expect, test } from "./support/fixtures";

test("History lists the finished workout and opens its detail", async ({ page }) => {
  await open(page, "/app/programs/history", msg("History.title"));
  const first = page.locator('a[href*="/app/log/"]').first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page).toHaveURL(/\/en\/app\/log\/[0-9a-f-]{36}$/);
  await expect(page.getByText(msg("Finished.performed.label"), { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/100 kg/).first()).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("Progress loads with the data of the finished workout", async ({ page }) => {
  await open(page, "/app/progress", msg("Progress.title"));
  await expect(page.getByRole("heading", { name: msg("Progress.weeks.title") })).toBeVisible();
  await expect(page.getByRole("heading", { name: msg("Progress.loads.title") })).toBeVisible();
  await expect(page.getByRole("heading", { name: msg("Progress.sleep.title") })).toBeVisible();
  await expect(page.getByText(msg("Progress.weeks.emptyTitle"), { exact: true })).toHaveCount(0);
});

test("the one rep max page loads", async ({ page }) => {
  await open(page, "/app/maxes", msg("Maxes.title"));
});

test("Exercises: search by name and filter by muscle", async ({ page }) => {
  const results = page.locator('a[href*="/app/programs/exercises/"]:not([href$="/new"])');
  await open(page, "/app/programs/exercises", msg("Exercises.title"));
  await page.getByLabel(msg("Exercises.search.label"), { exact: true }).fill("squat");
  await page.getByRole("button", { name: msg("Exercises.search.button"), exact: true }).click();
  await expect(page).toHaveURL(/q=squat/);
  await expect(results.first()).toBeVisible();
  await expectNoHorizontalScroll(page);

  await open(page, "/app/programs/exercises");
  await page.locator("#exercise-muscle").selectOption({ label: msg("Exercises.muscle.chest") });
  await page.getByRole("button", { name: msg("Exercises.search.button"), exact: true }).click();
  await expect(page).toHaveURL(/muscle=chest/);
  await expect(results.first()).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("the account page loads", async ({ page }) => {
  await open(page, "/app/account", msg("Account.title"));
  await expect(page.getByRole("heading", { name: msg("Account.profileTitle") })).toBeVisible();
  await expect(page.getByRole("heading", { name: msg("Account.securityTitle") })).toBeVisible();
  await expect(page.getByRole("heading", { name: msg("Account.privacyDataTitle") })).toBeVisible();
});
