import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expectNoHorizontalScroll, L, open } from "./support/app";
import { fmt, msg, pattern } from "./support/env";
import { expect, test } from "./support/fixtures";

// The fictitious example of docs/examples, never a personal routine. The flows build on each other, so they run in order
const example = join(import.meta.dirname, "..", "..", "..", "docs", "examples", "program-import.example.json");
const parsed = JSON.parse(readFileSync(example, "utf8")) as { name: string; sessions: { weekday: number; title: string }[] };
const EXAMPLE_NAME = parsed.name;
const firstSession = parsed.sessions[0]!;
const SESSION_TITLE = firstSession.title;
const UUID = "[0-9a-f-]{36}";

test.describe.configure({ mode: "serial" });

let programPath = "";
let sessionPath = "";

test("imports the example routine, saves it as a draft and activates it", async ({ page }) => {
  await open(page, "/app/programs/import", msg("Programs.import.title"));
  await page.locator('input[type="file"]').setInputFiles(example);
  await page.getByRole("button", { name: msg("Programs.import.check"), exact: true }).click();
  await expect(page.getByRole("heading", { name: msg("Programs.import.previewTitle") })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Exercises that the library does not know are created as own exercises. The preview and the confirm button render together,
  // so waiting for the confirm button makes the check for "create all" exact
  const createAll = page.getByRole("button", { name: msg("Programs.import.createAll"), exact: true });
  const confirm = page.getByRole("button", { name: msg("Programs.import.confirm"), exact: true });
  await expect(confirm).toBeVisible();
  if ((await createAll.count()) > 0) {
    await createAll.click();
    await expect(createAll).toHaveCount(0);
  }

  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page).toHaveURL(new RegExp(`/en/app/programs/${UUID}$`));
  programPath = new URL(page.url()).pathname.replace(L, "");
  await expect(page.getByRole("heading", { level: 1, name: EXAMPLE_NAME })).toBeVisible();

  await page.getByRole("button", { name: msg("Programs.activation.activate"), exact: true }).click();
  // The result that lasts is the active state. The "Routine activated" line (Programs.activation.activated) is a status in a live
  // region outside the closed "Change start date" section (issue 230). It can still race with the page refresh (issue 56), so the
  // active state is what this step asserts
  await expect(page.getByRole("heading", { level: 2, name: msg("Programs.activation.startTitle") })).toBeVisible();
  await expect(page.getByText(pattern(msg("Programs.activation.startedOn")))).toBeVisible();
  await expect(page.getByRole("button", { name: msg("Programs.activation.activate"), exact: true })).toHaveCount(0);
});

test("views the program and one session", async ({ page }) => {
  await open(page, `${programPath}?week=1&day=${firstSession.weekday}`, EXAMPLE_NAME);
  await expect(page.getByText(SESSION_TITLE).first()).toBeVisible();
  await page.getByRole("link", { name: msg("Programs.program.openSession") }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: SESSION_TITLE })).toBeVisible();
  await expectNoHorizontalScroll(page);
  sessionPath = new URL(page.url()).pathname.replace(L, "");
});

test("starts the workout, adds a set in total and in plates mode and finishes it", async ({ page }) => {
  await open(page, sessionPath, SESSION_TITLE);
  await page.getByRole("button", { name: msg("Programs.session.start"), exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/en/app/log/${UUID}$`));
  await expectNoHorizontalScroll(page);

  // The free form (an exercise outside the routine) is folded behind its button. The squat is the library exercise the example routine uses first
  await page.locator("summary", { hasText: msg("Log.extraExerciseOpen") }).click();
  const form = page.locator("form", { has: page.locator("select[name=exerciseId]") });
  const removeButtons = page.getByRole("button", { name: pattern(msg("Log.deleteSetNamed")) });
  const olympicBar = new RegExp(`${msg("BarSelector.names.olympic")}\\s+20\\s*kg`);
  const total = fmt(msg("BarSelector.summary"), { total: "100 kg", plates: "80 kg", bar: "20 kg" });

  async function addSet(mode: "total" | "plates", typed: string, expectedSets: number) {
    const exercise = form.locator("select[name=exerciseId] option", { hasText: /back squat/i }).first();
    await form.locator("select[name=exerciseId]").selectOption({ label: (await exercise.textContent()) ?? "" });
    await form.locator("label", { hasText: msg(`BarSelector.mode.${mode}`) }).click();
    await form.locator("label", { hasText: olympicBar }).click();
    await form.getByLabel(msg("Log.measures.reps"), { exact: true }).fill("5");
    await form.getByLabel(msg(mode === "plates" ? "BarSelector.weightPlates" : "Log.weight"), { exact: true }).fill(typed);
    // Both modes end in the same stored total: 100 kg with a 20 kg bar
    await expect(form.getByText(total)).toBeVisible();
    await form.getByRole("button", { name: msg("Log.addSet"), exact: true }).click();
    await expect(removeButtons).toHaveCount(expectedSets);
  }

  await addSet("total", "100", 1);
  await addSet("plates", "80", 2);

  // Finishing asks first. The control is at the top and at the bottom: cancelling the first one leaves the workout open
  const finish = page.getByRole("button", { name: msg("Log.finish"), exact: true });
  const dialog = page.getByRole("dialog", { name: msg("FinishWorkout.question") });
  await finish.first().click();
  await dialog.getByRole("button", { name: msg("FinishWorkout.keep"), exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(removeButtons).toHaveCount(2);
  await finish.last().click();
  // A Yes right after opening is ignored, as the second tap of a double tap would be
  await page.waitForTimeout(600);
  await dialog.getByRole("button", { name: msg("FinishWorkout.confirm"), exact: true }).click();
  await expect(page).toHaveURL(/\/en\/app\/log$/);
});
