import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

// A path with a dot must not reach data. The proxy matcher runs for it now, and the page still says 404 by itself,
// because no private page may rely only on the proxy, see docs/security.md

const readData = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    readData();
    return { auth: { getUser: async () => ({ data: { user: null } }) } };
  },
}));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn(), Link: "a" }));
vi.mock("@/app/actions/workouts", () => ({ startPlannedWorkoutAction: () => undefined, deleteSetAction: () => undefined, finishWorkoutAction: () => undefined, discardWorkoutAction: () => undefined }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import EditFoodPage from "./app/[locale]/app/nutrition/foods/[id]/page";
import MenuPage from "./app/[locale]/app/nutrition/menus/[id]/page";
import LogPage from "./app/[locale]/app/log/[id]/page";
import EditExercisePage from "./app/[locale]/app/programs/exercises/[id]/edit/page";
import ExerciseDetailPage from "./app/[locale]/app/programs/exercises/[id]/page";
import ProgramPage from "./app/[locale]/app/programs/[id]/page";
import SessionPage from "./app/[locale]/app/programs/[id]/sessions/[workoutId]/page";
import ProgressPage from "./app/[locale]/app/progress/[exerciseId]/page";

const dotted = ["x.y", "abc.def", "..", "1.2", "x.webmanifest"];

describe("private pages with a valid uuid", () => {
  const uuid = "11111111-1111-4111-8111-111111111111";
  it("do reach the database, so the 404 test above is not passing by accident", async () => {
    const searchParams = Promise.resolve({});
    readData.mockClear();
    await LogPage({ params: Promise.resolve({ locale: "es", id: uuid }), searchParams });
    expect(readData).toHaveBeenCalledTimes(1);
    await ProgramPage({ params: Promise.resolve({ locale: "es", id: uuid }), searchParams });
    expect(readData).toHaveBeenCalledTimes(2);
    await ProgressPage({ params: Promise.resolve({ locale: "es", exerciseId: uuid }) });
    expect(readData).toHaveBeenCalledTimes(3);
    await SessionPage({ params: Promise.resolve({ locale: "es", id: uuid, workoutId: uuid }) });
    expect(readData).toHaveBeenCalledTimes(4);
    await ExerciseDetailPage({ params: Promise.resolve({ locale: "es", id: uuid }), searchParams });
    expect(readData).toHaveBeenCalledTimes(5);
    await EditExercisePage({ params: Promise.resolve({ locale: "es", id: uuid }) });
    expect(readData).toHaveBeenCalledTimes(6);
    await EditFoodPage({ params: Promise.resolve({ locale: "es", id: uuid }) });
    expect(readData).toHaveBeenCalledTimes(7);
    await MenuPage({ params: Promise.resolve({ locale: "es", id: uuid }) });
    expect(readData).toHaveBeenCalledTimes(8);
  });
});

describe("private pages with a dotted or malformed id", () => {
  it.each(dotted)("answer 404 without opening the database for %s", async (value) => {
    readData.mockClear();
    const searchParams = Promise.resolve({});
    await expect(LogPage({ params: Promise.resolve({ locale: "es", id: value }), searchParams })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(ProgramPage({ params: Promise.resolve({ locale: "es", id: value }), searchParams })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(ProgressPage({ params: Promise.resolve({ locale: "es", exerciseId: value }) })).rejects.toThrow("NEXT_NOT_FOUND");
    const uuid = "11111111-1111-4111-8111-111111111111";
    await expect(SessionPage({ params: Promise.resolve({ locale: "es", id: value, workoutId: uuid }) })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(SessionPage({ params: Promise.resolve({ locale: "es", id: uuid, workoutId: value }) })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(ExerciseDetailPage({ params: Promise.resolve({ locale: "es", id: value }), searchParams })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(EditExercisePage({ params: Promise.resolve({ locale: "es", id: value }) })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(readData).not.toHaveBeenCalled();
  });
});

describe("the menu page with a dotted or malformed id", () => {
  it.each(dotted)("sends a signed out request to log in first and reads no table for %s", async (value) => {
    readData.mockClear();
    expect(await MenuPage({ params: Promise.resolve({ locale: "es", id: value }) })).toBeNull();
  });
});

describe("the edit food page with a dotted or malformed id", () => {
  it.each(dotted)("sends a signed out request to log in first (no 404 for a stranger) and reads no table for %s", async (value) => {
    readData.mockClear();
    expect(await EditFoodPage({ params: Promise.resolve({ locale: "es", id: value }) })).toBeNull();
    // Only the session was asked for: the client of this test has no table to read
  });
});

// Every folder with a [param] must validate it. A new dynamic folder fails here until it does

const appDir = fileURLToPath(new URL("./app", import.meta.url));

function dynamicFolders(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (!statSync(path).isDirectory()) continue;
    if (/^\[.+\]$/.test(name)) found.push(path);
    found.push(...dynamicFolders(path));
  }
  return found;
}

const folders = dynamicFolders(appDir);

describe("dynamic route folders", () => {
  it("finds the known ones, so the scan is not empty", () => {
    expect(folders.map((f) => relative(appDir, f).split(sep).join("/")).sort()).toEqual([
      "[locale]",
      "[locale]/app/log/[id]",
      "[locale]/app/nutrition/foods/[id]",
      "[locale]/app/nutrition/menus/[id]",
      "[locale]/app/programs/[id]",
      "[locale]/app/programs/[id]/sessions/[workoutId]",
      "[locale]/app/programs/exercises/[id]",
      "[locale]/app/progress/[exerciseId]",
    ]);
  });

  for (const folder of folders) {
    const name = relative(appDir, folder).split(sep).join("/");
    const param = /\[(.+)\]$/.exec(folder.split(sep).pop() ?? "")?.[1] ?? "";

    if (param === "locale") {
      it(`${name} is checked against the supported languages in its layout`, () => {
        const layout = readFileSync(join(folder, "layout.tsx"), "utf8");
        expect(layout).toMatch(/if \(!hasLocale\(routing\.locales, locale\)\) notFound\(\)/);
      });
      continue;
    }

    it(`${name} validates ${param} as a uuid and calls notFound before any read`, () => {
      const source = readFileSync(join(folder, "page.tsx"), "utf8");
      const check = new RegExp(`if \\(!z\\.uuid\\(\\)\\.safeParse\\(${param}\\)\\.success\\) notFound\\(\\)`).exec(source);
      expect(check, "uuid check with notFound").not.toBeNull();
      // The session check (createClient and getUser) may come first, on purpose: the login redirect and the consent gate go before the 404.
      // A DATA read is .from( or .rpc(, and the id is checked before every one of them
      const firstRead = source.search(/\.from\(|\.rpc\(/);
      expect(firstRead).toBeGreaterThan(-1);
      expect(check!.index).toBeLessThan(firstRead);
    });
  }
});
