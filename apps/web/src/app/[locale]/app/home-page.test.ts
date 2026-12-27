import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";

// The Today tab reads only the own rows of the signed in person, through their session. Every block has data and an
// empty state, and fails on its own with an error state. Only the profile stops the page. The one filled button is Start,
// Continue, or Continue for another workout that is open, never two. The weight is a value and a date, and not read at all
// when the person hides it (ADR 0017).

type Call = { method: string; args: unknown[] };
type Result = { data?: unknown; error?: unknown };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  redirect: vi.fn(),
  locale: "en",
  results: new Map<string, Result[]>(),
  recorded: [] as { table: string; calls: Call[] }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    from: (table: string) => {
      const calls: Call[] = [];
      mocks.recorded.push({ table, calls });
      const result = mocks.results.get(table)?.shift() ?? { data: [] };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "neq", "gte", "lte", "not", "is", "in", "order", "limit", "maybeSingle"]) {
        builder[method] = (...args: unknown[]) => {
          calls.push({ method, args });
          return builder;
        };
      }
      builder.then = (resolve: (value: unknown) => unknown) => resolve({ error: null, ...result });
      return builder;
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a", usePathname: () => "/app" }));
vi.mock("@/app/actions/workouts", () => ({ startPlannedWorkoutAction: () => undefined, discardWorkoutAction: () => undefined, finishWorkoutAction: () => undefined }));
// The counts the page hands to the finish control are read from its button, the control has its own tests
vi.mock("@/components/workout/finish-workout", async () => {
  const { createElement: element } = await import("react");
  return { FinishWorkout: ({ logId, summary }: { logId: string; summary: unknown }) => element("button", { "data-finish": logId, "data-summary": JSON.stringify(summary) }) };
});
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: mocks.locale, messages: mocks.locale === "es" ? es : en, namespace } as never) as unknown,
  };
});

import PrivateHomePage from "./page";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const user = id(1);
const squat = id(7);
const bench = id(8);
const programId = id(20);
const workoutA = id(30);
const workoutB = id(31);
const lineSquat = id(40);
const lineBench = id(41);
const todayLog = id(50);

const profile = (unit = "kg", name: string | null = "Alex") => ({ display_name: name, locale: "en", weight_unit: unit, distance_unit: "km", timezone: "UTC" });
const exerciseRow = (n: number, slug: string, en_: string, es_: string) => ({
  id: id(n),
  slug,
  category: "strength",
  default_bar_id: null,
  exercise_translations: [
    { locale: "en", name: en_ },
    { locale: "es", name: es_ },
  ],
});
const exercises = [exerciseRow(7, "back-squat", "Back squat", "Sentadilla trasera"), exerciseRow(8, "bench", "Bench press", "Press de banca")];

const line = (lineId: string, exerciseId: string, position: number, over: Record<string, unknown> = {}) => ({
  id: lineId,
  exercise_id: exerciseId,
  position,
  sets: 3,
  reps_min: 5,
  reps_max: 5,
  measure: "reps",
  per_side: false,
  load_rule: "total",
  load_type: "percent_1rm",
  percent_1rm: 75,
  fixed_kg: null,
  target_rpe: null,
  rest_seconds: null,
  tempo: null,
  notes: null,
  ...over,
});
const session = (workoutId: string, weekday: number, title: string, lines: ReturnType<typeof line>[], kind = "gym", position = 1) => ({
  id: workoutId,
  weekday,
  title,
  kind,
  workout_sections: [{ id: id(900 + (workoutId.endsWith("1") ? 1 : 0) + weekday), position, label: "Main", kind: "strength", duration_minutes: null, workout_exercises: lines }],
});
const plannedWeek = (workouts: ReturnType<typeof session>[]) => ({ id: id(60), week_number: 1, workouts });
const program = (over: Record<string, unknown> = {}) => ({
  id: programId,
  name: "Base block",
  goal: null,
  status: "active",
  origin: "manual",
  created_at: "2026-10-01T00:00:00Z",
  starts_on: "2026-11-02",
  program_weeks: [{ week_number: 1 }, { week_number: 2 }],
  ...over,
});
const maxRow = (n: number, exerciseId: string, kg: number, day: string) => ({
  id: id(400 + n),
  exercise_id: exerciseId,
  value_kg: kg,
  entered_value: kg,
  entered_unit: "kg",
  bar_id: null,
  measured_on: day,
  source: "test",
  created_at: `${day}T10:00:00Z`,
  corrects_id: null,
});
/** A log that is still open, with sets logged in the given lines of the plan */
const openLogRow = (over: Record<string, unknown> = {}, setLines: string[] = [lineSquat, lineBench]) => ({
  id: todayLog,
  workout_id: workoutA,
  performed_on: "2026-11-04",
  started_at: "2026-11-04T09:15:00Z",
  workouts: { title: "Strength A" },
  set_logs: setLines.map((workout_exercise_id) => ({ exercise_id: workout_exercise_id === lineBench ? bench : squat, workout_exercise_id })),
  ...over,
});
const finishedLogRow = (over: Record<string, unknown> = {}) => ({ id: id(80), performed_on: "2026-11-02", workouts: { title: "Strength B" }, ...over });
/** A log of the week: finished (with `ended_at`) or open */
const weekLog = (logId: string, workoutId: string, day: string, endedAt: string | null, sets = 0) => ({
  id: logId,
  workout_id: workoutId,
  performed_on: day,
  ended_at: endedAt,
  set_logs: Array.from({ length: sets }, (_, index) => ({
    id: id(300 + index),
    exercise_id: squat,
    workout_exercise_id: lineSquat,
    measure: "reps",
    set_number: index + 1,
    reps: 5,
    load_kg: 75,
    entered_value: 75,
    entered_unit: "kg",
  })),
});

function seed(tables: Record<string, Result[]>) {
  mocks.results.clear();
  for (const [table, list] of Object.entries(tables)) mocks.results.set(table, list);
}

/**
 * A person with a program, a Wednesday session with a squat and a bench line, an open log of that session with sets in both
 * lines, the Monday session finished, a check-in, a weight, a max and a finished workout. The order of the entries of
 * `workout_logs` is the order of the queries: the week, the last finished one, the one that is open.
 */
function fullSeed(over: Record<string, Result[]> = {}) {
  seed({
    profiles: [{ data: profile() }],
    programs: [{ data: [program()] }],
    daily_check_ins: [{ data: [{ checked_on: "2026-11-04" }, { checked_on: "2026-11-03" }] }],
    body_metrics: [{ data: [{ id: id(71), measured_on: "2026-10-27", weight_kg: "80.5" }] }],
    workout_logs: [{ data: [weekLog(todayLog, workoutA, "2026-11-04", null, 3), weekLog(id(51), workoutB, "2026-11-02", "2026-11-02T18:00:00Z")] }, { data: [finishedLogRow()] }, { data: [openLogRow()] }],
    // The line max of each exercise shown, then its corrections
    one_rep_maxes: [{ data: [maxRow(1, squat, 100, "2026-10-20"), maxRow(2, bench, 80, "2026-10-25")] }, { data: [] }],
    program_weeks: [
      {
        data: plannedWeek([
          session(workoutB, 1, "Strength B", [line(id(42), bench, 1)]),
          session(workoutA, 3, "Strength A", [line(lineSquat, squat, 1), line(lineBench, bench, 2, { load_type: "fixed_kg", percent_1rm: null, fixed_kg: 60 })]),
        ]),
      },
    ],
    exercises: [{ data: exercises }],
    ...over,
  });
}

/** The same person with nothing open and nothing finished today: the card offers Start */
const startSeed = (over: Record<string, Result[]> = {}) => fullSeed({ workout_logs: [{ data: [weekLog(id(51), workoutB, "2026-11-02", "2026-11-02T18:00:00Z")] }, { data: [finishedLogRow()] }, { data: [] }], ...over });

const page = async (locale = "en") => {
  mocks.locale = locale;
  const element = await PrivateHomePage({ params: Promise.resolve({ locale }) });
  return renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === "es" ? es : en,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: element,
    }),
  );
};

/** From the section titled by `labelledBy` to the next titled section of the page: a nested group frame (aria-label) does not end it */
const region = (html: string, labelledBy: string) => {
  const start = html.indexOf(`<section aria-labelledby="${labelledBy}"`);
  if (start < 0) return "";
  const rest = html.slice(start + 1).split("</main>")[0]!;
  const next = rest.indexOf("<section aria-labelledby=");
  return next < 0 ? rest : rest.slice(0, next);
};
const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const callsOf = (table: string) => mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls);
/** The links and buttons that are filled: the accent (on navy) and primary (on light) variants of the shared Button */
const filledButtons = (html: string) => [...html.matchAll(/<(?:a|button)\b[^>]*\bbg-(?:accent|primary)\b[^>]*>[\s\S]*?<\/(?:a|button)>/g)].map((match) => text(match[0]).trim());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // A Wednesday
  vi.setSystemTime(new Date("2026-11-04T12:00:00Z"));
  mocks.recorded.length = 0;
  mocks.redirect.mockClear();
  mocks.getUser.mockResolvedValue({ data: { user: { id: user } } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Today without a session", () => {
  it("redirects to the login and reads nothing", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    mocks.locale = "en";
    const result = await PrivateHomePage({ params: Promise.resolve({ locale: "en" }) });
    expect(result).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    expect(mocks.recorded).toEqual([]);
  });
});

describe("Today of a person with no data: an empty state with a next step in every block", () => {
  beforeEach(() => {
    seed({ profiles: [{ data: profile("kg", null) }] });
  });

  for (const [locale, copy] of [
    ["en", { program: "Create your first routine", create: "Create a routine", todo: "Do it", week: "Once you have a routine", weight: "Log your weight", workout: "None finished yet", checkIns: "No check-ins in the last 7 days", title: "Today" }],
    ["es", { program: "Crea tu primera rutina", create: "Crear una rutina", todo: "Hacer", week: "Cuando tengas una rutina", weight: "Anota tu peso", workout: "Aún ninguno", checkIns: "Sin check-ins en los últimos 7 días", title: "Hoy" }],
  ] as const) {
    it(`does not fail and says what to do next (${locale})`, async () => {
      const html = await page(locale);
      const today = region(html, "today-title");
      expect(text(today)).toContain(copy.program);
      expect(today).toContain('href="/app/programs"');
      expect(text(today)).toContain(copy.create);
      expect(text(region(html, "todo-title"))).toContain(copy.todo);
      expect(region(html, "todo-title")).toContain('href="/app/check-in"');
      expect(text(region(html, "week-title"))).toContain(copy.week);
      expect(region(html, "week-title")).toContain('href="/app/programs"');
      const key = text(region(html, "key-title"));
      expect(key).toContain(copy.weight);
      expect(key).toContain(copy.workout);
      expect(key).toContain(copy.checkIns);
      expect(key).toContain("0");
      expect(text(html)).toContain(copy.title);
      // With no program the only filled button is the one that creates it
      expect(filledButtons(html)).toEqual([copy.create]);
    });
  }

  it("has one main, one h1 and an h2 for each block, in order, and no h3 outside the cards", async () => {
    const html = await page();
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html).toMatch(/<main id="main-content" tabindex="-1"/);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    const headings = [...html.matchAll(/<h([1-3])\b[^>]*>/g)].map((match) => `h${match[1]}`);
    expect(headings).toEqual(["h1", "h2", "h3", "h2", "h2", "h2"]);
    const ids = [...html.matchAll(/<h2 id="([^"]+)"/g)].map((match) => match[1]);
    expect(ids).toEqual(["today-title", "todo-title", "week-title", "key-title"]);
    // Every region is named by its heading
    for (const heading of ids) expect(html).toContain(`<section aria-labelledby="${heading}"`);
  });

  it("shows today's date in the language of the person, in the one line under the title", async () => {
    expect(text(await page("en"))).toContain("Wednesday, November 4, 2026. Here is what is planned and what is still to do.");
    expect(text(await page("es"))).toContain("Miércoles, 4 de noviembre de 2026. Aquí está lo que toca y lo que falta.");
  });

  it("shows no maxes list and no weight chart: both moved to Progress", async () => {
    // No open workout here, so no discard control either: a details would be a real bug
    fullSeed({ workout_logs: [{ data: [weekLog(todayLog, workoutA, "2026-11-04", null, 3), weekLog(id(51), workoutB, "2026-11-02", "2026-11-02T18:00:00Z")] }, { data: [finishedLogRow()] }, { data: [] }] });
    const html = await page();
    expect(html).not.toContain("1RM)");
    expect(text(html)).not.toMatch(/Your maxes|Maxes|See all maxes/);
    expect(html).not.toContain('role="img"');
    expect(html).not.toContain("<table");
    expect(html).not.toContain("<details");
    expect(callsOf("set_logs")).toEqual([]);
  });
});

describe("the Today card: start, continue and another workout open", () => {
  it("offers Start in a form with the existing action, and that is the only filled button", async () => {
    startSeed();
    const html = await page();
    const form = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/)?.[0] ?? "";
    expect(form).toMatch(/<form[^>]*\saction=/);
    expect(form).toContain(`name="workoutId" value="${workoutA}"`);
    expect(form).toContain(`name="programId" value="${programId}"`);
    expect(text(form)).toContain("Start workout");
    expect(filledButtons(html)).toEqual(["Start workout"]);
    expect(text(html)).not.toContain("Continue");
    expect(text(html)).toContain("A new log opens. You close it when you finish.");
    expect(html.match(/<form\b/g)).toHaveLength(1);
  });

  it("says it in Spanish", async () => {
    startSeed();
    const html = await page("es");
    expect(filledButtons(html)).toEqual(["Empezar entrenamiento"]);
    expect(text(html)).toContain("Se abre un registro nuevo. Lo cierras cuando termines.");
  });

  it.each([["en", "bodyweight"], ["es", "peso corporal"]])("words no bodyweight on a line with no weight on an externally loaded exercise (issue 315, %s)", async (locale, word) => {
    const bare = { load_type: "bodyweight", percent_1rm: null };
    startSeed({
      program_weeks: [{ data: plannedWeek([session(workoutA, 3, "Strength A", [line(lineSquat, squat, 1, bare), line(lineBench, bench, 2, bare)])]) }],
      exercises: [{ data: [{ ...exercises[0]!, equipment: "barbell" }, { ...exercises[1]!, equipment: "bodyweight" }] }],
    });
    const card = region(await page(locale), "today-title");
    const rows = [...card.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => text(match[1]!));
    expect(rows[0]).not.toContain(word);
    expect(rows[1]).toContain(word);
  });

  it("shows the title, the phase and week, the prescription as the big number and the load as support text", async () => {
    startSeed();
    const card = region(await page(), "today-title");
    expect(text(card)).toContain("Base block, week 1");
    expect(card).toMatch(/<h3\b[^>]*>Strength A<\/h3>/);
    expect(text(card)).toContain("1 block and 2 exercises");
    const rows = [...card.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => match[1]!);
    expect(rows).toHaveLength(2);
    // The prescribed load comes from the 1RM, 75 percent of 100 kg, and a fixed one stays fixed
    expect(text(rows[0]!)).toContain("Back squat");
    expect(rows[0]).toMatch(/text-figure[^>]*>3 × 5</);
    expect(text(rows[0]!)).toContain("75% of 1RM, 75 kg");
    expect(text(rows[1]!)).toContain("Bench press");
    expect(text(rows[1]!)).toContain("60 kg");
    // Only what the program prescribes: nothing performed is mixed into the card
    expect(text(card)).not.toMatch(/Performed|No sets logged|Done|Pending/);
    // The link opens the session itself, not the program
    expect(card).toContain(`href="/app/programs/${programId}/sessions/${workoutA}"`);
    expect(text(card)).toContain("See the full session");
  });

  it("names the week and the program in Spanish", async () => {
    startSeed();
    expect(text(region(await page("es"), "today-title"))).toContain("Base block, semana 1");
  });

  it("shows up to three main lines and tells how many more there are", async () => {
    const lines = [1, 2, 3, 4, 5].map((n) => line(id(100 + n), n % 2 ? squat : bench, n));
    startSeed({ program_weeks: [{ data: plannedWeek([session(workoutA, 3, "Strength A", [...lines, line(id(110), squat, 6, { sets: null, reps_min: null, reps_max: null, load_type: "bodyweight", percent_1rm: null, prescription_text: "10 min easy bike" })])]) }] });
    const card = region(await page(), "today-title");
    const rows = [...card.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => text(match[1]!));
    expect(rows).toHaveLength(4);
    expect(rows[3]!.trim()).toBe("And 3 more lines in the full session");
    expect(text(card)).toContain("1 block, 5 exercises, and 1 free note");
    expect(text(card)).not.toContain("10 min easy bike");
  });

  describe("exercise groups done back to back (ADR 0022)", () => {
    const inGroup = (label: string, position: number, over: Record<string, unknown> = {}) => ({ group_label: label, group_position: position, group_rounds: 3, group_rest_seconds: 90, ...over });

    it("reads the four group columns of the lines, still under the own person", async () => {
      startSeed();
      await page();
      const selects = callsOf("program_weeks").filter((call) => call.method === "select").map((call) => String(call.args[0]));
      for (const column of ["group_label", "group_position", "group_rounds", "group_rest_seconds"]) expect(selects.join(" ")).toContain(column);
    });

    it("frames a superset with its rounds and rest and numbers its exercises", async () => {
      const lines = [line(id(101), squat, 1), line(id(102), bench, 2, inGroup("A", 1)), line(id(103), squat, 3, inGroup("A", 2))];
      startSeed({ program_weeks: [{ data: plannedWeek([session(workoutA, 3, "Strength A", lines)]) }] });
      const card = region(await page(), "today-title");
      expect(text(card)).toContain("Superset A, 3 rounds, rest 90 s");
      expect(text(card)).toContain("A1");
      expect(text(card)).toContain("A2");
      expect(text(card)).toContain("1 block, 3 exercises, and 1 group done back to back");
      expect(text(card)).not.toContain("more line");
    });

    it("says it in Spanish", async () => {
      const lines = [line(id(102), bench, 1, inGroup("A", 1)), line(id(103), squat, 2, inGroup("A", 2))];
      startSeed({ program_weeks: [{ data: plannedWeek([session(workoutA, 3, "Strength A", lines)]) }] });
      const card = region(await page("es"), "today-title");
      expect(text(card)).toContain("Biserie A, 3 rondas, descanso 90 s");
    });

    it("keeps a group whole and counts the lines left out of the card", async () => {
      const lines = [line(id(101), squat, 1), line(id(102), bench, 2), line(id(103), squat, 3, inGroup("A", 1)), line(id(104), bench, 4, inGroup("A", 2))];
      startSeed({ program_weeks: [{ data: plannedWeek([session(workoutA, 3, "Strength A", lines)]) }] });
      const card = region(await page(), "today-title");
      expect(text(card)).not.toContain("Superset A");
      expect(text(card)).toContain("And 2 more lines in the full session");
    });

    it("keeps the one filled button and loads the max of the lines of a group", async () => {
      const lines = [line(id(102), bench, 1, inGroup("A", 1)), line(id(103), squat, 2, inGroup("A", 2))];
      startSeed({ program_weeks: [{ data: plannedWeek([session(workoutA, 3, "Strength A", lines)]) }] });
      const html = await page();
      expect(filledButtons(html)).toEqual(["Start workout"]);
      expect(text(html)).toContain("75 kg");
    });

    const todayCard = async (lines: ReturnType<typeof line>[], locale = "en") => {
      startSeed({ program_weeks: [{ data: plannedWeek([session(workoutA, 3, "Strength A", lines)]) }] });
      return region(await page(locale), "today-title");
    };

    it("draws no tag and no frame for a group of one line", async () => {
      const card = await todayCard([line(id(101), squat, 1, inGroup("A", 1))]);
      expect(text(card)).toContain("Back squat");
      expect(text(card)).not.toContain("A1");
      expect(text(card)).not.toContain("Superset");
      expect(text(card)).not.toContain("group A");
      expect(text(card)).not.toContain("done back to back");
    });

    it("says no rest for a rest of 0 and in Spanish too", async () => {
      const lines = [line(id(102), bench, 1, inGroup("A", 1, { group_rest_seconds: 0 })), line(id(103), squat, 2, inGroup("A", 2, { group_rest_seconds: 0 }))];
      expect(text(await todayCard(lines))).toContain("Superset A, 3 rounds, no rest");
      expect(text(await todayCard(lines, "es"))).toContain("Biserie A, 3 rondas, sin descanso");
    });

    it("follows the order of the blocks and of the lines, not the numbers of the positions", async () => {
      const second = { id: id(902), position: 2, label: "Two", kind: "strength", duration_minutes: null, workout_exercises: [line(id(104), bench, 1)] };
      const first = { id: id(901), position: 1, label: "One", kind: "strength", duration_minutes: null, workout_exercises: [line(id(103), squat, 2, inGroup("A", 2)), line(id(102), bench, 1, inGroup("A", 1))] };
      startSeed({ program_weeks: [{ data: plannedWeek([{ ...session(workoutA, 3, "Strength A", []), workout_sections: [second, first] }]) }] });
      const html = region(await page(), "today-title");
      expect(text(html).indexOf("A1")).toBeGreaterThan(-1);
      expect(text(html).indexOf("A1")).toBeLessThan(text(html).indexOf("A2"));
      expect(text(html).indexOf("Superset A")).toBeLessThan(text(html).indexOf("Bench press", text(html).indexOf("A2")));
    });

    it("makes two groups of the same letter when a plain line separates their lines", async () => {
      const lines = [line(id(101), squat, 1, inGroup("A", 1)), line(id(102), bench, 2), line(id(103), squat, 3, inGroup("A", 2))];
      const card = await todayCard(lines);
      expect(text(card)).not.toContain("Superset");
      expect(text(card)).not.toContain("A1");
      expect(text(card)).not.toContain("A2");
    });

    it("falls back to plain lines when the group columns are missing or do not fit", async () => {
      const lines = [line(id(101), squat, 1, { group_label: "A" }), line(id(102), bench, 2, { group_label: "A", group_position: 2, group_rounds: null })];
      const card = await todayCard(lines);
      expect(text(card)).toContain("Back squat");
      expect(text(card)).toContain("Bench press");
      expect(text(card)).not.toContain("Superset");
    });

    it("does not merge the same letter of two blocks into one group", async () => {
      const two = { ...session(workoutA, 3, "Strength A", []), workout_sections: [
        { id: id(901), position: 1, label: "One", kind: "strength", duration_minutes: null, workout_exercises: [line(id(102), bench, 1, inGroup("A", 1)), line(id(103), squat, 2, inGroup("A", 2))] },
        { id: id(902), position: 2, label: "Two", kind: "strength", duration_minutes: null, workout_exercises: [line(id(104), bench, 1, inGroup("A", 1, { group_rounds: 2 })), line(id(105), squat, 2, inGroup("A", 2, { group_rounds: 2 }))] },
      ] };
      startSeed({ program_weeks: [{ data: plannedWeek([two]) }] });
      const card = region(await page(), "today-title");
      // One group per block: the second one does not fit the card, it is not glued to the first one
      expect(text(card)).toContain("Superset A, 3 rounds, rest 90 s");
      expect(text(card)).not.toContain("A3");
      expect(text(card)).not.toContain("2 rounds");
      expect(text(card)).toContain("And 2 more lines in the full session");
      expect(text(card)).toContain("2 blocks, 4 exercises, and 2 groups done back to back");
    });
  });

  it("shows a free text line as written, with no big number, when the session has nothing else", async () => {
    startSeed({
      program_weeks: [{ data: plannedWeek([session(workoutA, 3, "Strength A", [line(lineSquat, squat, 1, { sets: null, reps_min: null, reps_max: null, load_type: "bodyweight", percent_1rm: null, prescription_text: "10 min easy bike", unit_text: "zone 2" })])]) }],
    });
    const card = region(await page(), "today-title");
    expect(text(card)).toContain("10 min easy bike · zone 2");
    expect(card).not.toContain("text-figure");
    expect(text(card)).toContain("1 block and 1 free note");
    expect(text(card)).not.toContain("No prescription");
    const selects = callsOf("program_weeks").filter((call) => call.method === "select").map((call) => String(call.args[0]));
    for (const column of ["prescription_text", "unit_text", "equipment", "bar_kg"]) expect(selects.join(" ")).toContain(column);
  });

  it("says Continue, with the time it was opened and how many exercises have sets, when this workout is open", async () => {
    fullSeed({ workout_logs: [{ data: [weekLog(todayLog, workoutA, "2026-11-04", null, 3)] }, { data: [] }, { data: [openLogRow({}, [lineSquat])] }] });
    const html = await page();
    const card = region(html, "today-title");
    expect(filledButtons(html)).toEqual(["Continue workout"]);
    expect(card).toContain(`href="/app/log/${todayLog}"`);
    expect(text(card)).toContain("You opened this workout today at 9:15 AM. You have sets logged in 1 of 2 exercises.");
    // The only form is the discard one: the log and its confirmation, never a start
    expect(html.match(/<form\b/g)).toHaveLength(1);
    expect(html).toContain(`name="workoutLogId" value="${todayLog}"`);
    expect(html).toContain('name="confirm" value="yes"');
    expect(card).toContain('data-state="active"');
    expect(text(card)).toContain("In progress");
    expect(html).not.toContain('name="workoutId"');
    expect(text(html)).not.toContain("Start workout");
    // A set of a free exercise or of a line that is not listed does not count
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [openLogRow({}, [id(999)])] }] });
    expect(text(region(await page(), "today-title"))).toContain("You have sets logged in 0 of 2 exercises.");
  });

  it("counts every set of the open log for the discard question, completed or not, while started counts completed ones", async () => {
    const sets = [
      { exercise_id: squat, workout_exercise_id: lineSquat, completed: true },
      { exercise_id: bench, workout_exercise_id: lineBench, completed: false },
      { exercise_id: squat, workout_exercise_id: null, completed: true },
    ];
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [openLogRow({ set_logs: sets })] }] });
    const card = text(region(await page(), "today-title"));
    expect(card).toContain("Discard this log? 3 logged sets are lost");
    expect(card).toContain("You have sets logged in 1 of 2 exercises.");
  });

  const finishOf = (html: string) => {
    const found = html.match(/data-finish="([^"]+)" data-summary="([^"]+)"/);
    return found ? { id: found[1], summary: JSON.parse(found[2]!.replace(/&quot;/g, '"')) as unknown } : null;
  };

  it("gives the finish control of the open workout the counts of its own sets, and says them on the card (issue 327)", async () => {
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [openLogRow({}, [lineSquat, lineSquat])] }] });
    const html = await page();
    expect(finishOf(region(html, "today-title"))).toEqual({ id: todayLog, summary: { sets: 2, exercises: 1, planned: { lines: 2, pending: 1 } } });
    expect(text(region(html, "today-title"))).toContain("In progress · 2 sets");
    expect(callsOf("workout_logs").some((call) => call.method === "select" && String(call.args[0]).includes("set_logs(exercise_id, workout_exercise_id, completed)"))).toBe(true);
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [openLogRow({}, [])] }] });
    expect(finishOf(await page())).toEqual({ id: todayLog, summary: { sets: 0, exercises: 0, planned: { lines: 2, pending: 2 } } });
  });

  it("offers no finish when another workout is open, or when the open workout cannot be read", async () => {
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [openLogRow({ id: id(77), workout_id: workoutB })] }] });
    expect(finishOf(await page())).toBeNull();
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { error: { code: "57P01" } }] });
    const html = await page();
    expect(finishOf(html)).toBeNull();
    expect(text(html)).not.toMatch(/In progress|logged no sets/);
  });

  it("says it in Spanish and names the day when it was opened on another day", async () => {
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [openLogRow({ performed_on: "2026-11-03", started_at: "2026-11-03T18:42:00Z" })] }] });
    const card = text(region(await page("es"), "today-title"));
    expect(card).toContain("Abriste este entrenamiento el 3 nov 2026 a las 18:42. Llevas series registradas en 2 de 2 ejercicios.");
    expect(card).toContain("Continuar entrenamiento");
    expect(card).toContain("En curso");
  });

  it("says plainly that another workout is open and offers Continue for that one, never a second start button", async () => {
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [openLogRow({ id: id(77), workout_id: workoutB, workouts: { title: "Strength B" } })] }] });
    const html = await page();
    const card = region(html, "today-title");
    expect(text(card)).toContain("You have another workout open: Strength B. Continue it or finish it before starting this one.");
    expect(filledButtons(html)).toEqual(["Continue the open workout"]);
    expect(card).toContain(`href="/app/log/${id(77)}"`);
    expect(html.match(/<form\b/g)).toHaveLength(1);
    expect(html).toContain(`name="workoutLogId" value="${id(77)}"`);
    expect(html).toContain('name="confirm" value="yes"');
    expect(html).not.toContain('name="workoutId"');
    expect(text(html)).not.toContain("Start workout");
    expect(card).not.toContain('data-state="active"');
    // The session of today is still described, with a way to read it
    expect(card).toMatch(/<h3\b[^>]*>Strength A<\/h3>/);
    expect(card).toContain(`href="/app/programs/${programId}/sessions/${workoutA}"`);
  });

  it("does the same for a free workout that is open, in both languages", async () => {
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [openLogRow({ id: id(78), workout_id: null, workouts: null })] }] });
    expect(text(region(await page("en"), "today-title"))).toContain("You have another workout open, a free one.");
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [openLogRow({ id: id(78), workout_id: null, workouts: null })] }] });
    const html = await page("es");
    expect(text(region(html, "today-title"))).toContain("Tienes otro entrenamiento abierto, uno libre.");
    expect(filledButtons(html)).toEqual(["Continuar el entrenamiento abierto"]);
  });

  it("shows Done with a link to the log and no button when the session is already finished", async () => {
    startSeed({ workout_logs: [{ data: [weekLog(id(51), workoutB, "2026-11-02", "2026-11-02T18:00:00Z"), weekLog(id(52), workoutA, "2026-11-04", "2026-11-04T10:00:00Z", 3)] }, { data: [finishedLogRow({ id: id(52) })] }, { data: [] }] });
    const html = await page();
    const card = region(html, "today-title");
    expect(card).toContain('data-state="done"');
    expect(text(card)).toContain("You already finished this workout.");
    expect(card).toContain(`href="/app/log/${id(52)}"`);
    expect(filledButtons(html)).toEqual([]);
    expect(html).not.toContain("<form");
  });

  it("does not offer a start for a session that is not a gym session, and has no filled button", async () => {
    startSeed({ program_weeks: [{ data: plannedWeek([session(workoutA, 3, "Easy run", [line(lineSquat, squat, 1)], "run")]) }] });
    const html = await page();
    expect(html).not.toContain("<form");
    expect(filledButtons(html)).toEqual([]);
    expect(text(html)).toContain("This kind of session is not logged here yet.");
  });

  it("tells the open workout on a rest day, with Continue as the one filled button", async () => {
    fullSeed({
      program_weeks: [{ data: plannedWeek([session(workoutB, 1, "Strength B", [line(id(42), bench, 1)])]) }],
      workout_logs: [{ data: [] }, { data: [] }, { data: [openLogRow({ id: id(79), workout_id: workoutB, performed_on: "2026-11-02" })] }],
    });
    const html = await page();
    const card = region(html, "today-title");
    expect(text(card)).toContain("Today is a rest day");
    expect(text(card)).toContain("You have a workout open: Strength A.");
    expect(filledButtons(html)).toEqual(["Continue the open workout"]);
    expect(card).toContain(`href="/app/log/${id(79)}"`);
    expect(card).toContain(`href="/app/programs/${programId}"`);
  });

  it("says it is a rest day when the program has no session today, with a way to see the program", async () => {
    startSeed({ program_weeks: [{ data: plannedWeek([session(workoutB, 1, "Strength B", [line(id(42), bench, 1)])]) }] });
    const html = await page();
    expect(text(region(html, "today-title"))).toContain("Today is a rest day");
    expect(region(html, "today-title")).toContain(`href="/app/programs/${programId}"`);
    expect(filledButtons(html)).toEqual([]);
  });

  it("shows the first week and says why when the program has no start date, and does not name a week", async () => {
    startSeed({ programs: [{ data: [program({ starts_on: null })] }] });
    const card = text(region(await page(), "today-title"));
    expect(card).toContain("This routine has no start date, so its first week is shown.");
    expect(card).not.toContain("week 1");
    expect(card).toContain("Base block");
  });

  it("follows a draft program when none is active, and none when all are finished", async () => {
    startSeed({ programs: [{ data: [program({ status: "draft" })] }] });
    expect(text(region(await page(), "today-title"))).toContain("Strength A");
    startSeed({ programs: [{ data: [] }] });
    expect(text(region(await page(), "today-title"))).toContain("Create your first routine");
  });

  it("says when the weeks of the program are over, or when it has no weeks", async () => {
    startSeed({ programs: [{ data: [program({ starts_on: "2026-09-01" })] }] });
    expect(text(region(await page(), "today-title"))).toContain("gone through all its weeks");
    startSeed({ programs: [{ data: [program({ program_weeks: [] })] }] });
    expect(text(region(await page(), "today-title"))).toContain("no weeks yet");
  });

  it("says when the program starts and shows no workout of today as if it had begun", async () => {
    startSeed({ programs: [{ data: [program({ starts_on: "2026-11-09" })] }] });
    const html = await page();
    expect(text(region(html, "today-title"))).toContain("Starts on Nov 9, 2026");
    expect(html).not.toContain("Strength A");
    expect(html).not.toContain("<form");
    expect(text(region(html, "week-title"))).toContain("Starts on Nov 9, 2026");
    startSeed({ programs: [{ data: [program({ starts_on: "2026-11-09" })] }] });
    expect(text(region(await page("es"), "today-title"))).toContain("Empieza el 9 nov 2026");
  });

  it("starts the program on the start day itself", async () => {
    startSeed({ programs: [{ data: [program({ starts_on: "2026-11-04" })] }] });
    expect(text(region(await page(), "today-title"))).toContain("Strength A");
  });

  it("puts the session by its place in the plan, not by title, and tells the other one in a line with no button", async () => {
    const second = id(32);
    startSeed({
      program_weeks: [
        {
          data: plannedWeek([
            session(workoutA, 3, "Alpha", [line(lineSquat, squat, 1)], "gym", 2),
            session(second, 3, "Zeta", [line(id(43), bench, 1)], "gym", 1),
          ]),
        },
      ],
    });
    const html = await page();
    const card = region(html, "today-title");
    expect(card).toMatch(/<h3\b[^>]*>Zeta<\/h3>/);
    expect(text(card)).toContain("Also today: Alpha");
    expect(card).toContain(`name="workoutId" value="${second}"`);
    expect(filledButtons(html)).toEqual(["Start workout"]);
  });

  it("goes to the next session of the day once the first one is finished", async () => {
    const second = id(32);
    startSeed({
      program_weeks: [{ data: plannedWeek([session(workoutA, 3, "Alpha", [line(lineSquat, squat, 1)], "gym", 1), session(second, 3, "Zeta", [line(id(43), bench, 1)], "gym", 2)]) }],
      workout_logs: [{ data: [weekLog(id(52), workoutA, "2026-11-04", "2026-11-04T10:00:00Z")] }, { data: [] }, { data: [] }],
    });
    const card = region(await page(), "today-title");
    expect(card).toMatch(/<h3\b[^>]*>Zeta<\/h3>/);
    expect(card).toContain(`name="workoutId" value="${second}"`);
  });
});

describe("a profile with an invalid time zone", () => {
  it("falls back to UTC without an error", async () => {
    fullSeed({ profiles: [{ data: { ...profile(), timezone: "Not/AZone" } }] });
    const html = await page();
    expect(text(html)).toContain("Wednesday, November 4, 2026");
    const checkIn = callsOf("daily_check_ins");
    expect(checkIn.find((call) => call.method === "lte" && call.args[0] === "checked_on")?.args[1]).toBe("2026-11-04");
  });

  it("also falls back when the profile row cannot be read as a profile", async () => {
    fullSeed({ profiles: [{ data: { timezone: 42 } }] });
    expect(text(await page())).toContain("Wednesday, November 4, 2026");
  });

  it("asks for the check-ins up to today in the time zone of the person", async () => {
    fullSeed({ profiles: [{ data: { ...profile(), timezone: "Pacific/Auckland" } }] });
    await page();
    const checkIn = callsOf("daily_check_ins");
    // 12:00 UTC on the 4th is already the 5th in Auckland
    expect(checkIn.find((call) => call.method === "lte" && call.args[0] === "checked_on")?.args[1]).toBe("2026-11-05");
    expect(checkIn.find((call) => call.method === "gte" && call.args[0] === "checked_on")?.args[1]).toBe("2026-10-30");
  });

  it("tells the time an open workout was opened in the time zone of the person", async () => {
    // 09:15 UTC is 04:15 in New York in November, and it is still Wednesday there at 12:00 UTC
    fullSeed({ profiles: [{ data: { ...profile(), timezone: "America/New_York" } }] });
    expect(text(region(await page(), "today-title"))).toContain("today at 4:15 AM");
  });
});

describe("Still to do", () => {
  const todo = (html: string) => region(html, "todo-title");

  it("lists the check-in as Pending with a link to do it, and as Done with a link to see it", async () => {
    startSeed({ daily_check_ins: [{ data: [] }] });
    const pending = todo(await page());
    expect(text(pending)).toContain("Today's check-in");
    expect(pending).toMatch(/<span data-state="pending"[^>]*><svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>Pending<\/span>/);
    expect(pending).toContain('href="/app/check-in"');
    expect(text(pending)).toContain("Do it");
    startSeed();
    const done = todo(await page());
    expect(done).toMatch(/<span data-state="done"[^>]*><svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>Done<\/span>/);
    expect(text(done)).toContain("See it");
    startSeed({ daily_check_ins: [{ data: [] }] });
    expect(text(todo(await page("es")))).toContain("Pendiente");
  });

  it("adds the weight reminder only when it is due, with the date of the last weight", async () => {
    startSeed();
    const due = text(todo(await page()));
    expect(due).toContain("Log your weight");
    expect(due).toContain("Your last weight was on Oct 27, 2026, 8 days ago.");
    // The same rule as the check-in page: a weight of six days ago is not due
    startSeed({ body_metrics: [{ data: [{ id: id(71), measured_on: "2026-10-29", weight_kg: 80 }] }] });
    expect(text(todo(await page()))).not.toContain("Log your weight");
    startSeed({ body_metrics: [{ data: [] }] });
    expect(text(todo(await page()))).toContain("You have not entered your weight yet.");
    startSeed();
    expect(text(todo(await page("es")))).toContain("Anota tu peso");
  });
});

describe("the week strip", () => {
  const week = (html: string) => region(html, "week-title");

  it("lists seven days with a dot and a word for the state of each, today marked and named", async () => {
    fullSeed();
    const html = week(await page());
    const cells = [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => match[0]);
    expect(cells).toHaveLength(7);
    expect(html.match(/aria-current="date"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Week"');
    // Every cell has a dot and a word that assistive technology reads
    for (const cell of cells) {
      expect(cell).toContain("size-5 rounded-full");
      expect(cell).toContain('class="sr-only"');
    }
    const spoken = cells.map((cell) => text(cell).replace(/^\s*\S+\s+/, "").replace(/\s+([,.])/g, "$1").trim());
    expect(spoken[0]).toBe("Monday 2, Done, Strength B");
    expect(spoken[2]).toBe("Wednesday 4, Partial, Strength A");
    expect(spoken[1]).toBe("Tuesday 3, Rest");
    expect(spoken[6]).toBe("Sunday 8, Rest");
    // Shape (proposal B): a filled royal dot for a done day, a ring for the rest, and a bar that counts the done days
    expect(cells[0]).toContain("bg-royal");
    expect(html).toContain('aria-valuenow="1"');
    expect(text(html)).toContain("1 of 2 training days done");
    expect(text(html)).toContain("Monday Strength B, done. Today Strength A.");
  });

  it("shows Missed with another dot than Pending, and Today as a pending day", async () => {
    startSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [] }] });
    const html = week(await page());
    const cells = [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => match[1]!);
    expect(text(cells[0]!)).toContain("Not done");
    expect(text(cells[2]!)).toContain("Today");
    expect(cells[0]!.match(/size-5 rounded-full ([^"]*)"/)?.[1]).not.toBe(cells[2]!.match(/size-5 rounded-full ([^"]*)"/)?.[1]);
    startSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [] }] });
    expect(text(week(await page("es")))).toContain("Sin hacer");
  });

  it("names the days in Spanish and keeps a link to the program", async () => {
    fullSeed();
    const html = week(await page("es"));
    const spoken = text(html).replace(/\s+([,.])/g, "$1");
    expect(spoken).toContain("Lunes 2, Hecho, Strength B");
    expect(spoken).toContain("Miércoles 4, Parcial");
    expect(text(html)).toContain("Descanso");
    expect(html).toContain(`href="/app/programs/${programId}"`);
    expect(text(html)).toContain("Ver rutina");
  });

  it("has an empty state with a link when there is no program", async () => {
    startSeed({ programs: [{ data: [] }] });
    const html = week(await page());
    expect(html).not.toContain("<ol");
    expect(text(html)).toContain("Once you have a routine");
    expect(html).toContain('href="/app/programs"');
  });
});

describe("the three key data tiles", () => {
  const key = (html: string) => region(html, "key-title");
  const tileHtml = (html: string) => [...key(html).matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => match[1]!);
  const tiles = (html: string) => tileHtml(html).map(text);

  it("has a name, one h2 and three tiles, with a line that says the chart lives in Progress", async () => {
    fullSeed();
    const html = await page();
    expect(key(html).match(/<h2\b/g)).toHaveLength(1);
    expect(tiles(html)).toHaveLength(3);
    expect(text(key(html))).toContain("Only the figure and its date. The weight chart lives in Progress.");
    startSeed();
    expect(text(key(await page("es")))).toContain("Datos clave");
  });

  it("shows the latest weight as a value and its date with a link to Progress, in kg", async () => {
    fullSeed();
    const html = await page();
    const [weight] = tiles(html);
    expect(weight).toContain("Latest weight");
    expect(weight).toContain("80.5 kg");
    expect(weight).toContain("Oct 27, 2026, 8 days ago");
    expect(tileHtml(html)[0]).toContain('href="/app/progress"');
  });

  it("shows the weight in lb for a person who uses lb, and the date in Spanish", async () => {
    fullSeed({ profiles: [{ data: profile("lb") }] });
    expect(tiles(await page())[0]).toContain("177.5 lb");
    fullSeed();
    const spanish = tiles(await page("es"))[0]!;
    expect(spanish).toContain("Peso más reciente");
    expect(spanish).toContain("27 oct 2026, hace 8 días");
    fullSeed({ body_metrics: [{ data: [{ id: id(71), measured_on: "2026-11-04", weight_kg: 80 }] }] });
    expect(tiles(await page())[0]).toContain("Nov 4, 2026, today");
    fullSeed({ body_metrics: [{ data: [{ id: id(71), measured_on: "2026-11-03", weight_kg: 80 }] }] });
    expect(tiles(await page("es"))[0]).toContain("ayer");
  });

  it("says Log your weight with a link and shows no number when there is none", async () => {
    fullSeed({ body_metrics: [{ data: [] }] });
    const html = await page();
    expect(tiles(html)[0]).toContain("Log your weight");
    expect(tiles(html)[0]).not.toMatch(/\d/);
    expect(tileHtml(html)[0]).toContain('href="/app/check-in"');
    fullSeed({ body_metrics: [{ data: [] }] });
    expect(tiles(await page("es"))[0]).toContain("Anota tu peso");
  });

  it("shows the weight as a value and a date only: no chart, no arrow, no change, no goal, no colour of judgment", async () => {
    fullSeed({ body_metrics: [{ data: [{ id: id(71), measured_on: "2026-11-03", weight_kg: 79 }] }] });
    const html = await page();
    const weight = tileHtml(html)[0]!;
    expect(weight).not.toContain('role="img"');
    expect(weight).not.toContain("<table");
    expect(weight).not.toMatch(/[↑↓▲▼↗↘+%]/);
    expect(text(weight)).not.toMatch(/\b(arrow|since|change|goal|target|lost|gained|better|worse|up|down)\b/i);
    expect(weight).not.toMatch(/\b(?:text|bg|fill|stroke|border)-(?:red|green|amber|yellow|emerald|rose|orange|lime|teal|danger|success)/);
    fullSeed({ body_metrics: [{ data: [{ id: id(71), measured_on: "2026-11-03", weight_kg: 79 }] }] });
    expect(text(tileHtml(await page("es"))[0]!)).not.toMatch(/\b(flecha|desde|cambio|meta|objetivo|bajaste|subiste|mejor|peor)\b/i);
  });

  it("reads only the latest weight, newest first with a tie break by id, and never the 90 day window", async () => {
    fullSeed();
    await page();
    const lists = mocks.recorded.filter((entry) => entry.table === "body_metrics").map((entry) => entry.calls);
    expect(lists).toHaveLength(1);
    expect(lists[0]!.filter((call) => call.method === "order").map((call) => call.args)).toEqual([
      ["measured_on", { ascending: false }],
      ["id", { ascending: false }],
    ]);
    expect(lists[0]!.find((call) => call.method === "limit")?.args).toEqual([1]);
    expect(lists[0]!.some((call) => call.method === "gte")).toBe(false);
  });

  it("shows the last finished workout with its date and title, and a link to it", async () => {
    fullSeed();
    const html = await page();
    expect(tiles(html)[1]).toContain("Last workout");
    expect(tiles(html)[1]).toContain("Strength B");
    expect(tiles(html)[1]).toContain("Nov 2, 2026, 2 days ago");
    expect(tileHtml(html)[1]).toContain(`href="/app/log/${id(80)}"`);
    fullSeed();
    expect(tiles(await page("es"))[1]).toContain("2 nov 2026, hace 2 días");
    fullSeed({ workout_logs: [{ data: [] }, { data: [finishedLogRow({ workouts: null })] }, { data: [] }] });
    expect(tiles(await page())[1]).toContain("Free workout");
  });

  it("has a useful empty state for the workout, with a link to the programs", async () => {
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [] }] });
    const html = await page();
    expect(tiles(html)[1]).toContain("Your first finished workout will show here.");
    expect(tileHtml(html)[1]).toContain('href="/app/programs"');
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [] }] });
    expect(tiles(await page("es"))[1]).toContain("Tu primer entrenamiento terminado aparecerá aquí.");
  });

  it("counts the days with a check-in out of seven as text", async () => {
    fullSeed({ daily_check_ins: [{ data: ["2026-11-04", "2026-11-03", "2026-11-01", "2026-10-29"].map((checked_on) => ({ checked_on })) }] });
    const html = await page();
    expect(tiles(html)[2]).toContain("Check-ins, 7 days");
    expect(tiles(html)[2]).toContain("4 of 7");
    expect(tiles(html)[2]).toContain("days with a check-in, today included");
    fullSeed({ daily_check_ins: [{ data: [{ checked_on: "2026-11-04" }] }] });
    expect(tiles(await page("es"))[2]).toContain("1 de 7");
  });

  it("counts across a time zone boundary: the window follows the day of the person", async () => {
    // 12:00 UTC on the 4th is the 5th in Auckland: the window is the 30th to the 5th and the 29th is out
    fullSeed({ profiles: [{ data: { ...profile(), timezone: "Pacific/Auckland" } }], daily_check_ins: [{ data: ["2026-11-05", "2026-10-30", "2026-10-29"].map((checked_on) => ({ checked_on })) }] });
    expect(tiles(await page())[2]).toContain("2 of 7");
  });

  it("has an honest empty state for the check-ins, with a link", async () => {
    fullSeed({ daily_check_ins: [{ data: [] }] });
    const html = await page();
    expect(tiles(html)[2]).toContain("0 of 7");
    expect(tiles(html)[2]).toContain("No check-ins in the last 7 days");
    expect(tileHtml(html)[2]).toContain('href="/app/check-in"');
  });
});

describe("words of judgment", () => {
  const values = (tree: Record<string, unknown>): string[] => Object.values(tree).flatMap((value) => (typeof value === "string" ? [value] : values(value as Record<string, unknown>)));
  // Letter aware boundaries: the word boundary of regular expressions does not see an accented letter as a letter
  const verdict = (words: string) => new RegExp(`(?<!\\p{L})(${words})(?!\\p{L})`, "iu");
  const verdicts = {
    en: verdict("went up|went down|gained|lost|since|change|goal|target|ideal|healthy|unhealthy|too much|too little|better|worse|well done|on track|arrow"),
    es: verdict("subió|bajó|subiste|bajaste|ganaste|perdiste|desde|cambio|meta|objetivo|ideal|saludable|demasiado|mejor|peor|genial|excelente|flecha"),
  };

  it("uses none in any text of the key data and the weight reminder, in English and in Spanish", () => {
    const english = [...values(en.Dashboard.keyData), ...values({ ...en.Dashboard.todo })];
    const spanish = [...values(es.Dashboard.keyData), ...values({ ...es.Dashboard.todo })];
    expect(english.length).toBeGreaterThan(20);
    expect(spanish).toHaveLength(english.length);
    for (const text_ of english) expect(text_, text_).not.toMatch(verdicts.en);
    for (const text_ of spanish) expect(text_, text_).not.toMatch(verdicts.es);
  });

  it("uses none in the rendered key data either", async () => {
    for (const locale of ["en", "es"] as const) {
      fullSeed({ body_metrics: [{ data: [{ id: id(601), measured_on: "2026-11-03", weight_kg: 79 }] }] });
      expect(text(region(await page(locale), "key-title"))).not.toMatch(verdicts[locale]);
    }
  });
});

describe("a person who hides their weight (issues 132 and 136, ADR 0017)", () => {
  const hidden = { data: { ...profile(), hide_weight: true } };
  const weights = [{ data: [{ id: id(71), measured_on: "2026-10-27", weight_kg: "71.3" }] }];
  const key = (html: string) => region(html, "key-title");

  it("shows the weight and its reminder when the setting is off or missing", async () => {
    fullSeed({ body_metrics: [{ data: [{ id: id(71), measured_on: "2026-11-03", weight_kg: 79 }] }] });
    const html = await page();
    expect(text(key(html))).toContain("79 kg");
    fullSeed({ profiles: [{ data: { ...profile(), hide_weight: false } }] });
    expect(text(await page())).toContain("Latest weight");
  });

  it("shows no weight value, no tile and no reminder, in both languages", async () => {
    for (const locale of ["en", "es"]) {
      fullSeed({ profiles: [hidden], body_metrics: weights });
      const html = await page(locale);
      expect(html).not.toMatch(/71[.,]3|157[.,]2/);
      expect(text(key(html))).not.toMatch(/\b(Weight|Peso)\b/i);
      expect(text(html)).not.toMatch(/Latest weight|Peso más reciente|Log your weight|Anota tu peso|last weight|último peso/i);
      expect(html).not.toContain('href="/app/progress"');
    }
  });

  it("keeps two tiles, the check-in and every other block", async () => {
    fullSeed({ profiles: [hidden] });
    const html = await page();
    expect([...key(html).matchAll(/<li\b/g)]).toHaveLength(2);
    expect(key(html)).toContain("sm:grid-cols-2");
    expect(text(key(html))).toContain("Only the figure and its date.");
    expect(text(key(html))).not.toContain("chart");
    expect(text(key(html))).toContain("Last workout");
    expect(text(key(html))).toContain("Check-ins");
    expect(region(html, "todo-title")).toContain('href="/app/check-in"');
    for (const heading of ["today-title", "todo-title", "week-title", "key-title"]) expect(html).toContain(`id="${heading}"`);
  });

  it("shows no weight in pounds either, and fails closed when the profile row cannot be parsed", async () => {
    // 71.3 kg is 157.2 lb
    fullSeed({ profiles: [{ data: { ...profile("lb"), hide_weight: true } }], body_metrics: weights });
    expect(await page()).not.toMatch(/157[.,]2|71[.,]3/);
    // The row says hide_weight true but a field is invalid, so it cannot be parsed: nothing about the weight shows
    for (const locale of ["en", "es"]) {
      fullSeed({ profiles: [{ data: { ...profile(), locale: "xx", hide_weight: true } }], body_metrics: weights });
      const html = await page(locale);
      expect(html).not.toMatch(/71[.,]3|157[.,]2/);
      expect(text(key(html))).not.toMatch(/\b(Weight|Peso)\b/i);
      expect(html).not.toMatch(/Log your weight|Anota tu peso/);
      expect(callsOf("body_metrics")).toEqual([]);
    }
  });

  it("does not even read the weights", async () => {
    fullSeed({ profiles: [hidden] });
    await page();
    expect(callsOf("body_metrics")).toEqual([]);
    expect(callsOf("profiles").some((call) => call.method === "select" && String(call.args[0]).includes("hide_weight"))).toBe(true);
  });
});

describe("each block fails on its own", () => {
  const errorText = (locale: string) => (locale === "es" ? "No pudimos cargar este bloque" : "We could not load this block");

  it("turns the check-ins into error states in the list and the tile, and keeps the rest", async () => {
    fullSeed({ daily_check_ins: [{ error: { message: "boom" } }] });
    const html = await page();
    expect(text(region(html, "todo-title"))).toContain(errorText("en"));
    expect(region(html, "todo-title")).toContain('href="/app"');
    expect(text(region(html, "key-title"))).toContain(errorText("en"));
    expect(text(region(html, "today-title"))).toContain("Strength A");
    expect(text(region(html, "key-title"))).toContain("80.5 kg");
    expect(text(region(html, "key-title"))).toContain("Last workout");
    fullSeed({ daily_check_ins: [{ error: { message: "boom" } }] });
    expect(text(region(await page("es"), "todo-title"))).toContain(errorText("es"));
  });

  it("turns the weight into an error tile and an error row, keeps the check-in row and the other tiles", async () => {
    fullSeed({ body_metrics: [{ error: { message: "boom" } }] });
    const html = await page();
    const tiles = [...region(html, "key-title").matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => text(match[1]!));
    expect(tiles[0]).toContain(errorText("en"));
    expect(tiles[1]).toContain("Strength B");
    expect(tiles[2]).toContain("2 of 7");
    const todo = text(region(html, "todo-title"));
    expect(todo).toContain("Today's check-in");
    expect(todo).toContain("Done");
    expect(todo.match(/We could not load this block/g)).toHaveLength(1);
    expect(text(region(html, "week-title"))).toContain("Monday");
  });

  it("turns the last workout into an error tile only", async () => {
    fullSeed({ workout_logs: [{ data: [] }, { error: { message: "boom" } }, { data: [] }] });
    const tiles = [...region(await page(), "key-title").matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => text(match[1]!));
    expect(tiles[1]).toContain(errorText("en"));
    expect(tiles[0]).toContain("80.5 kg");
    expect(tiles[2]).toContain("2 of 7");
  });

  it("turns the card and the week into errors when the program, the week or the logs fail, never into an empty state", async () => {
    for (const failing of [{ programs: [{ error: { message: "boom" } }] }, { program_weeks: [{ error: { message: "boom" } }] }, { workout_logs: [{ error: { message: "boom" } }] }]) {
      fullSeed(failing);
      const html = await page();
      expect(text(region(html, "today-title"))).toContain(errorText("en"));
      expect(text(region(html, "week-title"))).toContain(errorText("en"));
      expect(text(region(html, "today-title"))).not.toContain("Create your first routine");
      expect(text(region(html, "week-title"))).not.toContain("Once you have a routine");
      expect(filledButtons(html)).toEqual([]);
      // The blocks that do not depend on it still work
      expect(text(region(html, "key-title"))).toContain("80.5 kg");
    }
  });

  it("turns the card into an error when the open workout, the exercises or the maxes fail", async () => {
    for (const failing of [{ exercises: [{ error: { message: "boom" } }] }, { one_rep_maxes: [{ error: { message: "boom" } }] }, { workout_logs: [{ data: [] }, { data: [] }, { error: { message: "boom" } }] }]) {
      fullSeed(failing);
      const html = await page();
      expect(text(region(html, "today-title"))).toContain(errorText("en"));
      expect(text(region(html, "week-title"))).toContain("Monday");
    }
  });

  it("treats a malformed planned week as a failed block: the card and the week fail, the rest of the page works", async () => {
    fullSeed({ program_weeks: [{ data: { id: "not a uuid", week_number: "x", workouts: [] } }] });
    const html = await page();
    expect(text(region(html, "today-title"))).toContain(errorText("en"));
    expect(text(region(html, "week-title"))).toContain(errorText("en"));
    expect(text(region(html, "todo-title"))).toContain("Today's check-in");
    expect(text(region(html, "key-title"))).toContain("80.5 kg");
    expect(filledButtons(html)).toEqual([]);
  });

  it("stops the page only when the profile fails, because the choice to hide the weight would be unknown", async () => {
    fullSeed({ profiles: [{ error: { message: "boom" } }] });
    await expect(page()).rejects.toThrow("dashboard unavailable");
  });

  it("shows no load, and never kilograms, when the profile cannot be read for a person who uses pounds", async () => {
    // The row has pounds but an invalid field, so it cannot be parsed: the unit is unknown
    startSeed({ profiles: [{ data: { ...profile("lb"), locale: "xx" } }] });
    const card = region(await page(), "today-title");
    expect(text(card)).toContain("Back squat");
    expect(card).toMatch(/text-figure[^>]*>3 × 5</);
    expect(text(card)).not.toMatch(/\d\s?(kg|lb)\b/);
    expect(text(card)).not.toContain("1RM");
    // With a readable profile the same card shows the load in the unit of the person
    startSeed({ profiles: [{ data: profile("lb") }] });
    expect(text(region(await page(), "today-title"))).toContain("165 lb");
  });

  it("traces a failed block with its name and error code only, and nothing else", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const others = (["log", "info", "warn", "debug"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
    fullSeed({ body_metrics: [{ error: { code: "42501", message: "row level security secret 80.5", details: "weight_kg 80.5" } }], daily_check_ins: [{ error: { message: "no code here" } }] });
    await page();
    expect(spy.mock.calls).toEqual([
      ["block failed", { block: "check-ins", code: "unknown" }],
      ["block failed", { block: "weight", code: "42501" }],
    ]);
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/secret|80\.5|weight_kg|0000/);
    for (const other of others) expect(other).not.toHaveBeenCalled();
    spy.mockClear();
    fullSeed();
    await page();
    expect(spy).not.toHaveBeenCalled();
  });

  it("stops the page on a program row of an unexpected shape", async () => {
    fullSeed({ programs: [{ data: [{ id: "not a uuid" }] }] });
    await expect(page()).rejects.toThrow();
  });
});

describe("privacy and safety of the reads", () => {
  it("names the own person in every query of personal data", async () => {
    fullSeed();
    await page();
    for (const table of ["programs", "daily_check_ins", "body_metrics", "workout_logs", "one_rep_maxes"]) {
      const eqs = callsOf(table).filter((call) => call.method === "eq" && call.args[0] === "user_id");
      expect(eqs.length, table).toBeGreaterThan(0);
      for (const call of eqs) expect(call.args[1]).toBe(user);
    }
    expect(callsOf("profiles").some((call) => call.method === "eq" && call.args[0] === "id" && call.args[1] === user)).toBe(true);
    // Only these tables are read: no coach table, no other person, and no sets: the card shows the prescription only
    expect(new Set(mocks.recorded.map((entry) => entry.table))).toEqual(new Set(["profiles", "programs", "daily_check_ins", "body_metrics", "workout_logs", "one_rep_maxes", "program_weeks", "exercises"]));
    // Every one of the three log queries names the person, and the open one asks for the logs that are not finished
    const logQueries = mocks.recorded.filter((entry) => entry.table === "workout_logs");
    expect(logQueries).toHaveLength(3);
    for (const entry of logQueries) expect(entry.calls.find((call) => call.method === "eq" && call.args[0] === "user_id")?.args[1]).toBe(user);
    expect(logQueries[2]!.calls.some((call) => call.method === "is" && call.args[0] === "ended_at" && call.args[1] === null)).toBe(true);
  });

  it("never follows a finished program", async () => {
    fullSeed();
    await page();
    expect(callsOf("programs").some((call) => call.method === "neq" && call.args[0] === "status" && call.args[1] === "finished")).toBe(true);
  });

  it("writes nothing to the console", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
    fullSeed();
    await page();
    seed({});
    await page("es");
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("holds no health data in links or in the markup that scripts could read, and no style attribute or motion", async () => {
    fullSeed();
    const html = await page();
    // Links carry ids only, never a weight, a date of birth or a note
    for (const href of html.matchAll(/href="([^"]*)"/g)) expect(href[1]).toMatch(/^\/app(\/[a-z-]+)?(\/history)?(\/[0-9a-f-]{36}(\/sessions\/[0-9a-f-]{36})?)?$/);
    // The only script allowed is the one React adds for any form with an action, it replays a submit made before hydration
    // The allowlist is anchored to React's own form replay script only (it starts with the submit listener and holds $$reactFormReplay). Any other script still fails.
    // Its nonce: React writes it with the nonce Next.js reads from the Content-Security-Policy header that proxy.ts sets on the request (ADR 0008)
    expect(html.replace(/<script>addEventListener\("submit"(?:(?!<\/script>)[\s\S])*?\$\$reactFormReplay[\s\S]*?<\/script>/, "")).not.toContain("<script");
    expect(html).not.toMatch(/\sstyle=/);
    // The only transition is the colour change of the shared Button on hover plus its press (`scale`, ADR 0014 addendum of 2026-12-26)
    expect(html).not.toMatch(/animate|card-lift|transition-(?!\[color,background-color,border-color,scale\]|duration:|timing-function:)/);
  });
});
