import type { Page } from "@playwright/test";
import { dayAgo, open } from "./support/app";
import { msg, pattern } from "./support/env";
import { expect, test } from "./support/fixtures";

test.describe.configure({ mode: "serial" });

const hoursField = (page: Page) => page.getByLabel(msg("CheckIn.sleepHours"), { exact: true });
const chip = (page: Page, text: string) => page.locator("label", { hasText: text }).first();

test("Today shows the day and what is still to do", async ({ page }) => {
  await open(page, "/app", msg("Dashboard.title"));
  await expect(page.getByRole("heading", { name: msg("Dashboard.todo.title") })).toBeVisible();
  await expect(page.getByRole("heading", { name: msg("Dashboard.today.title") })).toBeVisible();
});

test("saves the check-in of today", async ({ page }) => {
  await open(page, "/app/check-in", msg("CheckIn.title"));
  await hoursField(page).fill("7.5");
  await chip(page, `4 · ${msg("CheckIn.quality.4")}`).click();
  await page.getByRole("button", { name: msg("CheckIn.save"), exact: true }).click();
  await expect(page.getByText(msg("CheckIn.saved"), { exact: true })).toBeVisible();
});

test("Today knows the check-in of the day is done", async ({ page }) => {
  await open(page, "/app", msg("Dashboard.title"));
  await expect(page.getByText(msg("Dashboard.todo.checkInDone"), { exact: true }).first()).toBeVisible();
});

test("saves and then edits the check-in of a past day", async ({ page }) => {
  const past = `/app/check-in?day=${dayAgo(4)}`;
  await open(page, past, msg("CheckIn.title"));
  await expect(page.getByRole("heading", { name: pattern(msg("CheckIn.dayTitle")) })).toBeVisible();
  await hoursField(page).fill("6");
  await page.getByRole("button", { name: msg("CheckIn.save"), exact: true }).click();
  await expect(page.getByText(msg("CheckIn.saved"), { exact: true })).toBeVisible();

  // It is a saved day now: the form opens in edit mode with the saved answer
  await open(page, past, msg("CheckIn.title"));
  await expect(page.getByRole("heading", { name: pattern(msg("CheckIn.editDayTitle")) })).toBeVisible();
  await expect(hoursField(page)).toHaveValue("6");

  await hoursField(page).fill("8");
  await page.getByRole("button", { name: msg("CheckIn.update"), exact: true }).click();
  await expect(page.getByText(msg("CheckIn.saved"), { exact: true })).toBeVisible();

  await open(page, past, msg("CheckIn.title"));
  await expect(hoursField(page)).toHaveValue("8");
});
