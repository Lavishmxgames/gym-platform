import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";

// The dashboard reads only the own rows of the signed in person, through their session, and shows an empty state with
// a next step when there is nothing. A failed query stops the page, it never shows an empty box.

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
vi.mock("@/app/actions/workouts", () => ({ startPlannedWorkoutAction: () => undefined }));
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
const setRow = (n: number, lineId: string | null, exerciseId: string, setNumber: number, loadKg: number, reps = 5) => ({
  id: id(300 + n),
  exercise_id: exerciseId,
  workout_exercise_id: lineId,
  measure: "reps",
  set_number: setNumber,
  reps,
  load_kg: loadKg,
  entered_value: loadKg,
  entered_unit: "kg",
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
const historyRow = (n: number, loadKg: number, day: string) => ({
  id: id(500 + n),
  exercise_id: squat,
  measure: "reps",
  set_number: 1,
  reps: 5,
  load_kg: loadKg,
  entered_value: loadKg,
  entered_unit: "kg",
  rpe: null,
  created_at: `${day}T10:00:00Z`,
  workout_logs: { performed_on: day },
  load_rule: "total",
  per_side: false,
});
const sessionsHistory = [
  historyRow(6, 90, "2026-11-04"),
  historyRow(5, 87.5, "2026-11-02"),
  historyRow(4, 85, "2026-10-30"),
  historyRow(3, 85, "2026-10-28"),
  historyRow(2, 82.5, "2026-10-26"),
  historyRow(1, 80, "2026-10-24"),
];

function seed(tables: Record<string, Result[]>) {
  mocks.results.clear();
  for (const [table, list] of Object.entries(tables)) mocks.results.set(table, list);
}

/** A person with a program, a squat and a bench line today, a log with some sets, maxes and history */
function fullSeed(over: Record<string, Result[]> = {}) {
  seed({
    profiles: [{ data: profile() }],
    programs: [{ data: [program()] }],
    daily_check_ins: [{ data: [{ checked_on: "2026-11-04" }] }],
    body_metrics: [{ data: [{ id: id(71), measured_on: "2026-10-27", weight_kg: "80.5" }] }],
    workout_logs: [
      {
        data: [
          {
            id: todayLog,
            workout_id: workoutA,
            performed_on: "2026-11-04",
            ended_at: null,
            set_logs: [setRow(1, lineSquat, squat, 1, 75), setRow(2, lineSquat, squat, 2, 75), setRow(3, lineSquat, squat, 3, 75), setRow(4, lineBench, bench, 1, 60), setRow(5, null, bench, 1, 20)],
          },
          { id: id(51), workout_id: workoutB, performed_on: "2026-11-02", ended_at: "2026-11-02T18:00:00Z", set_logs: [] },
        ],
      },
    ],
    one_rep_maxes: [
      { data: [maxRow(1, squat, 100, "2026-10-20"), maxRow(2, bench, 80, "2026-10-25")] },
      { data: [] },
      { data: [maxRow(1, squat, 100, "2026-10-20"), maxRow(2, bench, 80, "2026-10-25")] },
      { data: [] },
    ],
    set_logs: [{ data: [{ exercise_id: squat, workout_logs: { performed_on: "2026-11-04" } }] }, { data: sessionsHistory }],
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

const region = (html: string, labelledBy: string) => html.match(new RegExp(`<section aria-labelledby="${labelledBy}"[^>]*>([\\s\\S]*?)</section>`))?.[1] ?? "";
const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const callsOf = (table: string) => mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls);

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

describe("dashboard without a session", () => {
  it("redirects to the login and reads nothing", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    mocks.locale = "en";
    const result = await PrivateHomePage({ params: Promise.resolve({ locale: "en" }) });
    expect(result).toBeNull();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "en" });
    expect(mocks.recorded).toEqual([]);
  });
});

describe("dashboard of a person with no data", () => {
  beforeEach(() => {
    seed({ profiles: [{ data: profile("kg", null) }] });
  });

  for (const [locale, copy] of [
    ["en", { program: "Create your first program", max: "You have not logged any max yet", progress: "Once you log workouts", week: "Once you have a program", never: "You have not entered your weight yet", pending: "Do the check-in", hello: "Hello" }],
    ["es", { program: "Crea tu primer programa", max: "Todavía no has registrado ningún máximo", progress: "Cuando registres entrenamientos", week: "Cuando tengas un programa", never: "Todavía no has anotado tu peso", pending: "Hacer el check-in", hello: "Hola" }],
  ] as const) {
    it(`does not fail and shows a next step in every section (${locale})`, async () => {
      const html = await page(locale);
      expect(text(region(html, "today-title"))).toContain(copy.program);
      expect(region(html, "today-title")).toContain('href="/app/programs"');
      expect(text(region(html, "maxes-title"))).toContain(copy.max);
      expect(region(html, "maxes-title")).toContain('href="/app/maxes"');
      expect(text(region(html, "progress-title"))).toContain(copy.progress);
      expect(text(region(html, "week-title"))).toContain(copy.week);
      expect(text(region(html, "weight-title"))).toContain(copy.never);
      expect(text(region(html, "checkin-title"))).toContain(copy.pending);
      expect(html).toContain(`<h1`);
      expect(text(html)).toContain(copy.hello);
      expect(html).not.toContain("svg role=\"img\"");
    });
  }

  it("has one main, one h1 and a heading for each section", async () => {
    const html = await page();
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html).toMatch(/<main id="main-content" tabindex="-1"/);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    for (const heading of ["keydata-title", "today-title", "checkin-title", "weight-title", "maxes-title", "progress-title", "week-title"]) {
      expect(html).toMatch(new RegExp(`<h2 id="${heading}"`));
    }
  });

  it("greets without a name when there is none", async () => {
    expect(text(await page())).toMatch(/Hello(?!,)/);
  });

  it("shows today's date in the language of the person", async () => {
    expect(text(await page("en"))).toContain("Wednesday, November 4, 2026");
    expect(text(await page("es"))).toContain("miércoles, 4 de noviembre de 2026");
  });
});

describe("dashboard of a person with a program", () => {
  it("greets by the display name", async () => {
    fullSeed();
    expect(text(await page())).toContain("Hello, Alex");
  });

  it("keeps prescribed and performed in separate labelled regions, never in one line", async () => {
    fullSeed();
    const html = await page();
    const prescribed = text(region(html, `prescribed-${workoutA}`));
    const performed = text(region(html, `performed-${workoutA}`));
    // Prescribed: the program, with the load from the 1RM (75 percent of 100 kg) and a fixed one
    expect(prescribed).toContain("Prescribed");
    expect(prescribed).toContain("Back squat");
    expect(prescribed).toContain("3 sets of 5 · 75% of 1RM, 75 kg");
    expect(prescribed).toContain("Bench press");
    expect(prescribed).toContain("60 kg");
    expect(prescribed).not.toContain("Done");
    expect(prescribed).not.toContain("Pending");
    expect(prescribed).not.toContain("5 × 75 kg");
    // Performed: only the sets that were logged
    expect(performed).toContain("Performed");
    expect(performed).toContain("5 × 75 kg · 5 × 75 kg · 5 × 75 kg");
    expect(performed).not.toContain("75% of 1RM");
    expect(performed).not.toContain("3 sets of 5");
    // A free set (no line of the plan) is not counted into the bench line
    expect(performed).not.toContain("5 × 20 kg");
  });

  it("tells each line Done or Pending with an icon and a word", async () => {
    fullSeed();
    const performed = region(await page(), `performed-${workoutA}`);
    const pills = [...performed.matchAll(/<span data-state="(done|pending)"[^>]*><svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>([^<]*)<\/span>/g)].map((match) => [match[1], match[2]]);
    expect(pills).toEqual([
      ["done", "Done"],
      ["pending", "Pending, 1 of 3 sets"],
    ]);
  });

  it("points the log button at the existing log of today when there is one", async () => {
    fullSeed();
    const html = await page();
    expect(html).toContain(`href="/app/log/${todayLog}"`);
    expect(text(html)).toContain("Open today's log");
  });

  it("offers the existing start action in a form with an action when nothing was logged yet", async () => {
    fullSeed({ workout_logs: [{ data: [] }] });
    const html = await page();
    const form = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/)?.[0] ?? "";
    expect(form).toMatch(/<form[^>]*\saction=/);
    expect(form).toContain(`name="workoutId" value="${workoutA}"`);
    expect(form).toContain(`name="programId" value="${programId}"`);
    expect(text(form)).toContain("Log sets");
    // Nothing performed: every line is pending and says so
    expect(region(html, `performed-${workoutA}`).match(/data-state="pending"/g)).toHaveLength(2);
    expect(text(region(html, `performed-${workoutA}`))).toContain("No sets logged");
  });

  it("does not offer sets for a session that is not a gym session", async () => {
    fullSeed({
      workout_logs: [{ data: [] }],
      program_weeks: [{ data: plannedWeek([session(workoutA, 3, "Easy run", [line(lineSquat, squat, 1)], "run")]) }],
    });
    const html = await page();
    expect(html).not.toContain("<form");
    expect(text(html)).toContain("This kind of session is not logged here yet");
  });

  it("says it is a rest day when the program has no session today", async () => {
    fullSeed({ program_weeks: [{ data: plannedWeek([session(workoutB, 1, "Strength B", [line(id(42), bench, 1)])]) }] });
    const html = await page();
    expect(text(region(html, "today-title"))).toContain("Today is a rest day");
    expect(region(html, "today-title")).toContain(`href="/app/programs/${programId}"`);
  });

  it("shows the first week and says why when the program has no start date", async () => {
    fullSeed({ programs: [{ data: [program({ starts_on: null })] }] });
    const html = await page();
    expect(text(html)).toContain("This program has no start date, so its first week is shown.");
    expect(text(html)).not.toContain("Week 1 of 2");
  });

  it("names the week of the program when it has a start date", async () => {
    fullSeed();
    expect(text(await page())).toContain("Week 1 of 2");
  });

  it("follows a draft program when none is active, and none when all are finished", async () => {
    fullSeed({ programs: [{ data: [program({ status: "draft" })] }] });
    expect(text(region(await page(), "today-title"))).toContain("Strength A");
    fullSeed({ programs: [{ data: [] }] });
    expect(text(region(await page(), "today-title"))).toContain("Create your first program");
  });

  it("says when the weeks of the program are over", async () => {
    fullSeed({ programs: [{ data: [program({ starts_on: "2026-09-01" })] }] });
    expect(text(region(await page(), "today-title"))).toContain("gone through all its weeks");
  });
});

describe("programs that have not started, missed days and the order of sessions", () => {
  it("says when the program starts and shows no workout of today as if it had begun", async () => {
    fullSeed({ programs: [{ data: [program({ starts_on: "2026-11-09" })] }] });
    const html = await page();
    expect(text(region(html, "today-title"))).toContain("Starts on Nov 9, 2026");
    expect(html).not.toContain("Strength A");
    expect(html).not.toContain("<form");
    expect(text(region(html, "week-title"))).toContain("Starts on Nov 9, 2026");
    expect(text(html)).not.toContain("Week 1 of 2");
  });

  it("says it in Spanish", async () => {
    fullSeed({ programs: [{ data: [program({ starts_on: "2026-11-09" })] }] });
    expect(text(region(await page("es"), "today-title"))).toContain("Empieza el 9 nov 2026");
  });

  it("starts the program on the start day itself", async () => {
    fullSeed({ programs: [{ data: [program({ starts_on: "2026-11-04" })] }] });
    expect(text(region(await page(), "today-title"))).toContain("Strength A");
  });

  it("marks a past day with a session and no workout as Missed, with another icon than Pending", async () => {
    fullSeed({ workout_logs: [{ data: [] }] });
    const html = region(await page(), "week-title");
    const states = [...html.matchAll(/<span data-state="(\w+)"[^>]*><svg[^>]*><path d="([^"]*)"><\/path><\/svg>([^<]*)<\/span>/g)].map((match) => [match[1], match[3], match[2]]);
    expect(states.map((state) => state.slice(0, 2))).toEqual([
      ["missed", "Missed"],
      ["pending", "Today"],
    ]);
    expect(new Set(states.map((state) => state[2])).size).toBe(2);
    fullSeed({ workout_logs: [{ data: [] }] });
    expect(text(region(await page("es"), "week-title"))).toContain("Sin hacer");
  });

  it("shows Partial for a session with sets and no finished workout, and one Today label without brackets", async () => {
    fullSeed();
    const body = text(region(await page(), "week-title"));
    expect(body).toContain("Partial");
    expect(body).toContain("Wednesday · Today");
    expect(body).not.toContain("(today)");
    fullSeed({ program_weeks: [{ data: plannedWeek([session(workoutB, 1, "Strength B", [line(id(42), bench, 1)])]) }] });
    expect(text(region(await page("es"), "week-title"))).toContain("Miércoles · Hoy");
  });

  it("lists two sessions of the same day by their place in the plan, not by title", async () => {
    const second = id(32);
    fullSeed({
      program_weeks: [
        {
          data: plannedWeek([
            session(workoutA, 3, "Alpha", [line(lineSquat, squat, 1)], "gym", 2),
            session(second, 3, "Zeta", [line(id(43), bench, 1)], "gym", 1),
          ]),
        },
      ],
    });
    const body = text(await page());
    expect(body.indexOf("Zeta")).toBeGreaterThan(-1);
    expect(body.indexOf("Zeta")).toBeLessThan(body.indexOf("Alpha"));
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
});

describe("check-in and weight", () => {
  it("shows Done for a check-in of today and the reminder when the last weight is 8 days old", async () => {
    fullSeed();
    const html = await page();
    expect(text(region(html, "checkin-title"))).toContain("Done");
    expect(text(region(html, "weight-title"))).toContain("Time to weigh yourself this week");
    expect(text(region(html, "weight-title"))).toContain("8 days ago");
  });

  it("uses the shared reminder rule: a weight of 6 days ago shows the last weight, not a reminder", async () => {
    fullSeed({ body_metrics: [{ data: [{ id: id(71), measured_on: "2026-10-29", weight_kg: 80 }] }] });
    const html = await page();
    expect(text(region(html, "weight-title"))).toContain("Last weight: 80 kg");
    expect(region(html, "weight-title")).not.toContain("<a");
  });

  it("asks for the check-ins up to today in the time zone of the person", async () => {
    fullSeed({ profiles: [{ data: { ...profile(), timezone: "Pacific/Auckland" } }] });
    await page();
    const checkIn = callsOf("daily_check_ins");
    // 12:00 UTC on the 4th is already the 5th in Auckland
    expect(checkIn.find((call) => call.method === "lte" && call.args[0] === "checked_on")?.args[1]).toBe("2026-11-05");
    expect(checkIn.find((call) => call.method === "gte" && call.args[0] === "checked_on")?.args[1]).toBe("2026-10-30");
  });
});

describe("maxes", () => {
  it("lists at most three, the newest first", async () => {
    const more = [maxRow(1, squat, 100, "2026-10-20"), maxRow(2, bench, 80, "2026-10-25"), maxRow(3, id(9), 60, "2026-10-30"), maxRow(4, id(10), 50, "2026-09-01")];
    fullSeed({
      one_rep_maxes: [{ data: more }, { data: [] }, { data: [] }, { data: [] }],
      exercises: [{ data: [...exercises, exerciseRow(9, "row", "Barbell row", "Remo"), exerciseRow(10, "dead", "Deadlift", "Peso muerto")] }],
    });
    const html = region(await page(), "maxes-title");
    expect(html.match(/<li\b/g)).toHaveLength(3);
    const body = text(html);
    expect(body).toContain("Barbell row");
    expect(body).toContain("Bench press");
    expect(body).toContain("Back squat");
    expect(body).not.toContain("Deadlift");
    expect(body.indexOf("Barbell row")).toBeLessThan(body.indexOf("Bench press"));
  });

  it("shows the unit of the person, kg or lb", async () => {
    fullSeed({ profiles: [{ data: profile("lb") }], one_rep_maxes: [{ data: [{ ...maxRow(1, squat, 100, "2026-10-20"), entered_value: null, entered_unit: null }] }, { data: [] }, { data: [] }, { data: [] }] });
    const body = text(region(await page(), "maxes-title"));
    expect(body).toContain("220.5 lb");
    expect(body).not.toContain("100 kg");
  });

  it("keeps what was typed in its own unit with the equivalent in brackets", async () => {
    fullSeed({ one_rep_maxes: [{ data: [{ ...maxRow(1, squat, 45.36, "2026-10-20"), entered_value: 100, entered_unit: "lb" }] }, { data: [] }, { data: [] }, { data: [] }] });
    expect(text(region(await page(), "maxes-title"))).toContain("100 lb (45.25 kg)");
  });
});

describe("progress chart", () => {
  it("is an image with a name, and the same values are written as text", async () => {
    fullSeed();
    const html = region(await page(), "progress-title");
    const svg = html.match(/<svg\b[^>]*>/)?.[0] ?? "";
    expect(svg).toContain('role="img"');
    const label = svg.match(/aria-label="([^"]*)"/)?.[1] ?? "";
    expect(label).toContain("Back squat");
    // The last five sessions, oldest first: 82.5 85 85 87.5 90, and not the sixth one
    const values = ["82.5 kg", "85 kg", "85 kg", "87.5 kg", "90 kg"];
    for (const value of values) {
      expect(label).toContain(value);
      expect(text(html)).toContain(value);
    }
    expect(label).not.toContain("80 kg");
    expect(html.match(/<circle\b/g)).toHaveLength(5);
    expect([...html.matchAll(/<li[^>]*><span[^>]*>[^<]*<\/span><span[^>]*>([^<]*)<\/span><\/li>/g)].map((match) => match[1])).toEqual(values);
    expect(text(html)).toContain("Last 5 sessions");
    expect(html).toContain(`href="/app/progress/${squat}"`);
  });

  it("draws the best value when the exercise has no load", async () => {
    const plank = historyRow(1, 0, "2026-11-04");
    fullSeed({
      set_logs: [
        { data: [{ exercise_id: squat, workout_logs: { performed_on: "2026-11-04" } }] },
        { data: [{ ...plank, measure: "seconds", reps: 45, load_kg: null, entered_value: null, entered_unit: null }, { ...historyRow(2, 0, "2026-11-02"), measure: "seconds", reps: 40, load_kg: null, entered_value: null, entered_unit: null }] },
      ],
    });
    const html = region(await page(), "progress-title");
    expect(text(html)).toContain("best mark per session");
    expect(text(html)).toContain("45 s");
  });

  it("converts the loads to lb for a person who uses lb", async () => {
    fullSeed({ profiles: [{ data: profile("lb") }], set_logs: [{ data: [{ exercise_id: squat, workout_logs: { performed_on: "2026-11-04" } }] }, { data: [{ ...historyRow(1, 100, "2026-11-04"), entered_value: null, entered_unit: null }] }] });
    expect(text(region(await page(), "progress-title"))).toContain("220.5 lb");
  });
});

describe("week", () => {
  it("lists seven days with a word for the state of each", async () => {
    fullSeed();
    const html = region(await page(), "week-title");
    expect(html.match(/<li\b/g)).toHaveLength(7);
    const body = text(html);
    expect(body).toContain("Monday");
    expect(body).toContain("Strength B");
    expect(body).toContain("Done");
    expect(body).toContain("Today");
    expect(body).toContain("Rest");
    expect(html.match(/aria-current="date"/g)).toHaveLength(1);
    expect(html.match(/data-state="/g)).toHaveLength(2);
  });

  it("names the days in Spanish", async () => {
    fullSeed();
    const body = text(region(await page("es"), "week-title"));
    expect(body).toContain("Lunes");
    expect(body).toContain("Hecho");
    expect(body).toContain("Descanso");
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
    const setLogs = callsOf("set_logs").filter((call) => call.method === "eq" && call.args[0] === "workout_logs.user_id");
    expect(setLogs).toHaveLength(2);
    expect(callsOf("profiles").some((call) => call.method === "eq" && call.args[0] === "id" && call.args[1] === user)).toBe(true);
    // Only these tables are read: no coach table, no other person
    expect(new Set(mocks.recorded.map((entry) => entry.table))).toEqual(
      new Set(["profiles", "programs", "daily_check_ins", "body_metrics", "workout_logs", "one_rep_maxes", "set_logs", "program_weeks", "exercises"]),
    );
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

  it("holds no health data in links or in the markup that scripts could read", async () => {
    fullSeed();
    const html = await page();
    // Links carry ids only, never a weight, a date of birth or a note
    for (const href of html.matchAll(/href="([^"]*)"/g)) expect(href[1]).toMatch(/^\/app(\/[a-z-]+)?(\/[0-9a-f-]{36})?$/);
    expect(html).not.toContain("<script");
    expect(html).not.toMatch(/\sstyle=/);
  });
});

describe("a failed query is an outage, not an empty dashboard", () => {
  for (const table of ["profiles", "programs", "daily_check_ins", "body_metrics", "workout_logs", "one_rep_maxes", "set_logs", "program_weeks", "exercises"]) {
    it(`stops the page when ${table} fails`, async () => {
      fullSeed({ [table]: [{ error: { message: "boom" } }, { error: { message: "boom" } }] });
      await expect(page()).rejects.toThrow("dashboard unavailable");
    });
  }

  it("stops the page when the weight chart or the workout queries fail", async () => {
    fullSeed({ body_metrics: [{ data: [] }, { error: { message: "boom" } }] });
    await expect(page()).rejects.toThrow("dashboard unavailable");
    fullSeed({ workout_logs: [{ data: [] }, { error: { message: "boom" } }] });
    await expect(page()).rejects.toThrow("dashboard unavailable");
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { error: { message: "boom" } }] });
    await expect(page()).rejects.toThrow("dashboard unavailable");
  });

  it("stops the page on a row of an unexpected shape", async () => {
    fullSeed({ programs: [{ data: [{ id: "not a uuid" }] }] });
    await expect(page()).rejects.toThrow();
  });
});

describe("key data at the top", () => {
  const key = (html: string) => region(html, "keydata-title");
  const tileHtml = (html: string) => [...key(html).matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => match[1]!);
  const tiles = (html: string) => tileHtml(html).map(text);
  const finished = (over: Record<string, unknown> = {}) => ({ id: id(80), performed_on: "2026-11-02", workouts: { title: "Strength B" }, ...over });
  const trend = (...rows: [string, number][]) => rows.map(([measured_on, weight_kg], index) => ({ id: id(600 + index), measured_on, weight_kg }));

  it("is the first region after the h1, with a name and one h2, and the order of headings stays", async () => {
    fullSeed();
    const html = await page();
    expect(html.indexOf('id="keydata-title"')).toBeGreaterThan(html.indexOf("<h1"));
    expect(html.indexOf('id="keydata-title"')).toBeLessThan(html.indexOf('id="today-title"'));
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(text(key(html))).toContain("Key data");
    expect(key(html).match(/<h2\b/g)).toHaveLength(1);
    expect(tiles(html)).toHaveLength(3);
    fullSeed();
    expect(text(await page("es"))).toContain("Datos clave");
  });

  it("shows the latest weight with its date and a link to enter it, in kg", async () => {
    fullSeed();
    const html = await page();
    const [weight] = tiles(html);
    expect(weight).toContain("Weight");
    expect(weight).toContain("80.5 kg");
    expect(weight).toContain("Oct 27, 2026, 8 days ago");
    expect(tileHtml(html)[0]).toContain('href="/app/check-in"');
  });

  it("shows the weight in lb for a person who uses lb, and the date in Spanish", async () => {
    fullSeed({ profiles: [{ data: profile("lb") }] });
    expect(tiles(await page())[0]).toContain("177.5 lb");
    fullSeed();
    const spanish = tiles(await page("es"))[0]!;
    expect(spanish).toContain("Peso");
    expect(spanish).toContain("27 oct 2026, hace 8 días");
    fullSeed({ body_metrics: [{ data: [{ id: id(71), measured_on: "2026-11-04", weight_kg: 80 }] }] });
    expect(tiles(await page())[0]).toContain("Nov 4, 2026, today");
    fullSeed({ body_metrics: [{ data: [{ id: id(71), measured_on: "2026-11-03", weight_kg: 80 }] }] });
    expect(tiles(await page("es"))[0]).toContain("ayer");
  });

  it("says Log your weight with a link and shows no number when there is none", async () => {
    fullSeed({ body_metrics: [{ data: [] }, { data: [] }] });
    const html = await page();
    expect(tiles(html)[0]).toContain("Log your weight");
    expect(tiles(html)[0]).not.toMatch(/\d/);
    expect(tileHtml(html)[0]).toContain('href="/app/check-in"');
    fullSeed({ body_metrics: [{ data: [] }, { data: [] }] });
    expect(tiles(await page("es"))[0]).toContain("Anota tu peso");
  });

  it("shows the weight as a data point: no arrow, no change, no goal, no percentage and no colour of judgment", async () => {
    fullSeed({ body_metrics: [{ data: [{ id: id(71), measured_on: "2026-11-03", weight_kg: 79 }] }, { data: trend(["2026-10-01", 85], ["2026-11-03", 79]) }] });
    const html = await page();
    const weight = tileHtml(html)[0]!;
    expect(weight).toContain("<svg");
    expect(weight).not.toMatch(/[↑↓▲▼↗↘+%]/);
    expect(text(weight)).not.toMatch(/\b(arrow|since|change|goal|target|lost|gained|better|worse|up|down)\b/i);
    expect(weight).not.toMatch(/\b(?:text|bg|fill|stroke|border)-(?:red|green|amber|yellow|emerald|rose|orange|lime|teal)/);
    for (const cls of (weight.match(/class="[^"]*"/g) ?? []).join(" ").match(/\b(?:stroke|fill)-[a-z0-9/-]+/g) ?? []) expect(cls).toMatch(/^(stroke|fill)-(royal|gray\/40)$/);
    fullSeed({ body_metrics: [{ data: [{ id: id(71), measured_on: "2026-11-03", weight_kg: 79 }] }, { data: trend(["2026-10-01", 85], ["2026-11-03", 79]) }] });
    expect(text(tileHtml(await page("es"))[0]!)).not.toMatch(/\b(flecha|desde|cambio|meta|objetivo|bajaste|subiste|mejor|peor)\b/i);
  });

  it("draws no chart with none or one weight, only the value and its date", async () => {
    fullSeed({ body_metrics: [{ data: [{ id: id(71), measured_on: "2026-11-03", weight_kg: 79 }] }, { data: trend(["2026-11-03", 79]) }] });
    const one = key(await page());
    expect(one).not.toContain("<svg");
    expect(one).not.toContain("<details");
    fullSeed({ body_metrics: [{ data: [] }, { data: [] }] });
    expect(key(await page())).not.toContain("<svg");
  });

  it("draws one royal line with dots, an aria-label, a visible range and the same values as a table", async () => {
    const rows = trend(["2026-09-10", 82], ["2026-10-10", 80.1], ["2026-11-03", 79]);
    fullSeed({ body_metrics: [{ data: [rows[2]!] }, { data: rows }] });
    const weight = tileHtml(await page())[0]!;
    const svg = weight.match(/<svg\b[^>]*>/)![0];
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="Weight over the last 90 days: 3 records, from 79 kg to 82 kg"');
    expect(weight.match(/<circle\b/g)).toHaveLength(3);
    expect(weight.match(/<path\b/g)).toHaveLength(1);
    expect(weight).toContain("stroke-royal");
    expect(text(weight)).toContain("Last 90 days, 3 records, from 79 kg to 82 kg");
    const table = [...weight.matchAll(/<tr[^>]*><td[^>]*>([^<]*)<\/td><td[^>]*>([^<]*)<\/td><\/tr>/g)].map((match) => [match[1], match[2]]);
    expect(table).toEqual([
      ["Sep 10, 2026", "82 kg"],
      ["Oct 10, 2026", "80 kg"],
      ["Nov 3, 2026", "79 kg"],
    ]);
    // The text and the drawing say the same: one dot per row
    expect(table).toHaveLength(weight.match(/<circle\b/g)!.length);
    // No goal line and no area: the only line element is the baseline and the path is not filled
    expect(weight.match(/<line\b/g)).toHaveLength(1);
    expect(weight).toMatch(/<path[^>]*fill="none"/);
    fullSeed({ body_metrics: [{ data: [rows[2]!] }, { data: rows }] });
    expect(text(tileHtml(await page("es"))[0]!)).toContain("Últimos 90 días, 3 registros, de 79 kg a 82 kg");
  });

  it("uses the last weight of a day when there are two, and the unit of the person", async () => {
    const rows = trend(["2026-10-10", 80], ["2026-10-10", 81], ["2026-11-03", 79]);
    fullSeed({ profiles: [{ data: profile("lb") }], body_metrics: [{ data: [rows[2]!] }, { data: rows }] });
    const weight = tileHtml(await page())[0]!;
    expect(weight.match(/<circle\b/g)).toHaveLength(2);
    expect(text(weight)).toContain("Oct 10, 2026 178.5 lb");
    expect(text(weight)).not.toContain("176.5 lb");
  });

  it("draws only the line past forty records", async () => {
    const rows = Array.from({ length: 45 }, (_, index) => ({
      id: id(700 + index),
      measured_on: new Date(Date.UTC(2026, 8, 20 + index)).toISOString().slice(0, 10),
      weight_kg: 80 + (index % 2),
    }));
    fullSeed({ body_metrics: [{ data: [rows[44]!] }, { data: rows }] });
    const weight = tileHtml(await page())[0]!;
    expect(weight).toContain("<path");
    expect(weight).not.toContain("<circle");
    // Every record is still written as text: a header row and 45 values
    expect(weight.match(/<tr\b/g)).toHaveLength(46);
  });

  it("asks for 90 days of weights ending today, in the day of the person, with the own id", async () => {
    fullSeed({ profiles: [{ data: { ...profile(), timezone: "Pacific/Auckland" } }] });
    await page();
    const lists = mocks.recorded.filter((entry) => entry.table === "body_metrics").map((entry) => entry.calls);
    const trendCalls = lists.find((list) => list.some((call) => call.method === "gte"))!;
    // 12:00 UTC on the 4th is the 5th in Auckland, and 90 days ending there start on 2026-08-08
    expect(trendCalls.find((call) => call.method === "gte")?.args).toEqual(["measured_on", "2026-08-08"]);
    expect(trendCalls.find((call) => call.method === "lte")?.args).toEqual(["measured_on", "2026-11-05"]);
    expect(trendCalls.find((call) => call.method === "eq")?.args).toEqual(["user_id", user]);
  });

  it("shows the last finished workout with its date and title, and a link to it", async () => {
    fullSeed({ workout_logs: [{ data: [] }, { data: [finished()] }, { data: [] }] });
    const html = await page();
    expect(tiles(html)[1]).toContain("Last workout");
    expect(tiles(html)[1]).toContain("Strength B");
    expect(tiles(html)[1]).toContain("Nov 2, 2026, 2 days ago");
    expect(tiles(html)[1]).not.toContain("in progress");
    expect(tileHtml(html)[1]).toContain(`href="/app/log/${id(80)}"`);
    fullSeed({ workout_logs: [{ data: [] }, { data: [finished()] }, { data: [] }] });
    expect(tiles(await page("es"))[1]).toContain("2 nov 2026, hace 2 días");
  });

  it("names a free workout and says when one is in progress, with an icon and a word", async () => {
    fullSeed({ workout_logs: [{ data: [] }, { data: [finished({ workouts: null })] }, { data: [{ id: id(81) }] }] });
    const html = await page();
    expect(tiles(html)[1]).toContain("Free workout");
    expect(tiles(html)[1]).toContain("Workout in progress");
    expect(tileHtml(html)[1]).toMatch(/<span data-state="pending"[^>]*><svg[^>]*aria-hidden="true"/);
    expect(tileHtml(html)[1]).toContain(`href="/app/log/${id(81)}"`);
  });

  it("has a useful empty state for the workout, with a link to the programs", async () => {
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [] }] });
    const html = await page();
    expect(tiles(html)[1]).toContain("You have not finished any workout yet");
    expect(tiles(html)[1]).not.toMatch(/\d/);
    expect(tileHtml(html)[1]).toContain('href="/app/programs"');
    fullSeed({ workout_logs: [{ data: [] }, { data: [] }, { data: [] }] });
    expect(tiles(await page("es"))[1]).toContain("Aún no has terminado ningún entrenamiento");
  });

  it("counts the days with a check-in out of seven as text, with a link", async () => {
    fullSeed({ daily_check_ins: [{ data: ["2026-11-04", "2026-11-03", "2026-11-01", "2026-10-29"].map((checked_on) => ({ checked_on })) }] });
    const html = await page();
    expect(tiles(html)[2]).toContain("Check-ins, last 7 days");
    expect(tiles(html)[2]).toContain("4 of 7 days");
    expect(tileHtml(html)[2]).toContain('href="/app/check-in"');
    fullSeed({ daily_check_ins: [{ data: [{ checked_on: "2026-11-04" }] }] });
    expect(tiles(await page("es"))[2]).toContain("1 de 7 días");
  });

  it("counts across a time zone boundary: the window follows the day of the person", async () => {
    // 12:00 UTC on the 4th is the 5th in Auckland: the window is the 30th to the 5th and the 29th is out
    fullSeed({ profiles: [{ data: { ...profile(), timezone: "Pacific/Auckland" } }], daily_check_ins: [{ data: ["2026-11-05", "2026-10-30", "2026-10-29"].map((checked_on) => ({ checked_on })) }] });
    expect(tiles(await page())[2]).toContain("2 of 7 days");
    fullSeed({ daily_check_ins: [{ data: ["2026-11-04", "2026-10-30", "2026-10-29"].map((checked_on) => ({ checked_on })) }] });
    expect(tiles(await page())[2]).toContain("3 of 7 days");
  });

  it("has an honest empty state for the check-ins", async () => {
    fullSeed({ daily_check_ins: [{ data: [] }] });
    const html = await page();
    expect(tiles(html)[2]).toContain("0 of 7 days");
    expect(tiles(html)[2]).toContain("No check-ins in the last 7 days");
    expect(text(region(html, "checkin-title"))).toContain("Pending");
  });

  it("reads its own rows only, with the session", async () => {
    fullSeed();
    await page();
    for (const entry of mocks.recorded.filter((item) => ["workout_logs", "daily_check_ins", "body_metrics"].includes(item.table))) {
      const eq = entry.calls.find((call) => call.method === "eq" && call.args[0] === "user_id");
      expect(eq?.args[1], entry.table).toBe(user);
    }
    const finishedQuery = mocks.recorded.filter((entry) => entry.table === "workout_logs").find((entry) => entry.calls.some((call) => call.method === "not" && call.args[0] === "ended_at"));
    expect(finishedQuery?.calls.find((call) => call.method === "select")?.args[0]).toBe("id, performed_on, workouts(title)");
  });

  it("has no style attribute and no motion", async () => {
    fullSeed();
    const html = key(await page());
    expect(html).not.toMatch(/\sstyle=/);
    expect(html).not.toMatch(/animate|transition|card-lift/);
  });
});

describe("order of the weight reads and words of judgment", () => {
  const orders = (table: string) => mocks.recorded.filter((entry) => entry.table === table).map((entry) => entry.calls.filter((call) => call.method === "order").map((call) => call.args));

  it("breaks ties by id on the latest weight and reads the chart newest first", async () => {
    fullSeed();
    await page();
    const [latest, chart] = orders("body_metrics");
    expect(latest).toEqual([
      ["measured_on", { ascending: false }],
      ["id", { ascending: false }],
    ]);
    expect(chart).toEqual([
      ["measured_on", { ascending: false }],
      ["id", { ascending: false }],
    ]);
  });

  it("keeps the big number and the last point of the chart on the same row when a day has two weights", async () => {
    const rows = [
      { id: id(602), measured_on: "2026-11-03", weight_kg: 81 },
      { id: id(601), measured_on: "2026-11-03", weight_kg: 80 },
      { id: id(600), measured_on: "2026-10-10", weight_kg: 82 },
    ];
    fullSeed({ body_metrics: [{ data: [rows[0]!] }, { data: rows }] });
    const html = await page();
    const weight = text(region(html, "keydata-title"));
    expect(weight).toContain("81 kg Nov 3, 2026");
    expect(weight).toContain("Nov 3, 2026 81 kg");
    expect(weight).not.toContain("Nov 3, 2026 80 kg");
  });

  // Every text of the key data block, in both languages, must stay a plain data point with no verdict
  const values = (tree: Record<string, unknown>): string[] => Object.values(tree).flatMap((value) => (typeof value === "string" ? [value] : values(value as Record<string, unknown>)));
  // Letter aware boundaries: the word boundary of regular expressions does not see an accented letter as a letter
  const verdict = (words: string) => new RegExp(`(?<!\\p{L})(${words})(?!\\p{L})`, "iu");
  const verdicts = {
    en: verdict("went up|went down|gained|lost|since|change|goal|target|ideal|healthy|unhealthy|too much|too little|better|worse|well done|on track|arrow"),
    es: verdict("subió|bajó|subiste|bajaste|ganaste|perdiste|desde|cambio|meta|objetivo|ideal|saludable|demasiado|mejor|peor|genial|excelente|flecha"),
  };

  it("uses no word of judgment in any text of the key data block, in English and in Spanish", () => {
    const english = values(en.Dashboard.keyData);
    const spanish = values(es.Dashboard.keyData);
    expect(english.length).toBeGreaterThan(20);
    expect(spanish).toHaveLength(english.length);
    for (const text_ of english) expect(text_, text_).not.toMatch(verdicts.en);
    for (const text_ of spanish) expect(text_, text_).not.toMatch(verdicts.es);
  });

  it("uses none of those words in the rendered weight tile either", async () => {
    const rows = [
      { id: id(601), measured_on: "2026-11-03", weight_kg: 79 },
      { id: id(600), measured_on: "2026-10-10", weight_kg: 85 },
    ];
    for (const locale of ["en", "es"] as const) {
      fullSeed({ body_metrics: [{ data: [rows[0]!] }, { data: rows }] });
      const tile = text(region(await page(locale), "keydata-title"));
      expect(tile).not.toMatch(verdicts[locale]);
    }
  });
});

describe("imported lines on the home panel (issue 140)", () => {
  it("asks for the free text columns and shows a text line as written, not as no prescription", async () => {
    fullSeed({
      program_weeks: [
        {
          data: plannedWeek([
            session(workoutA, 3, "Strength A", [
              line(lineSquat, squat, 1, { sets: null, reps_min: null, reps_max: null, load_type: "bodyweight", percent_1rm: null, prescription_text: "10 min easy bike", unit_text: "zone 2" }),
              line(lineBench, bench, 2, { prescription_text: "heavy single at the end" }),
            ]),
          ]),
        },
      ],
    });
    const html = await page();
    const prescribed = text(region(html, `prescribed-${workoutA}`));
    expect(prescribed).toContain("10 min easy bike · zone 2");
    expect(prescribed).toContain("3 sets of 5 · heavy single at the end · 75% of 1RM, 60 kg");
    expect(prescribed).not.toContain("No prescription");
    const selects = callsOf("program_weeks").filter((call) => call.method === "select").map((call) => String(call.args[0]));
    for (const column of ["prescription_text", "unit_text", "equipment", "bar_kg"]) expect(selects.join(" ")).toContain(column);
  });
});

describe("a person who hides their weight (issues 132 and 136, ADR 0017)", () => {
  const hidden = { data: { ...profile(), hide_weight: true } };
  const trend = [
    { id: id(600), measured_on: "2026-10-01", weight_kg: 85 },
    { id: id(601), measured_on: "2026-11-03", weight_kg: 79 },
  ];
  const key = (html: string) => region(html, "keydata-title");

  it("shows the weight, its chart and the reminder card when the setting is off or missing", async () => {
    fullSeed({ body_metrics: [{ data: [{ id: id(71), measured_on: "2026-11-03", weight_kg: 79 }] }, { data: trend }] });
    const html = await page();
    expect(text(key(html))).toContain("79 kg");
    expect(key(html)).toContain("<svg");
    expect(html).toContain('id="weight-title"');
    fullSeed({ profiles: [{ data: { ...profile(), hide_weight: false } }] });
    expect(await page()).toContain('id="weight-title"');
  });

  it("shows no weight value, no chart and no reminder card, in both languages", async () => {
    for (const locale of ["en", "es"]) {
      fullSeed({ profiles: [hidden], body_metrics: [{ data: [{ id: id(71), measured_on: "2026-10-27", weight_kg: "71.3" }] }, { data: [{ id: id(602), measured_on: "2026-10-01", weight_kg: "69.4" }, { id: id(71), measured_on: "2026-10-27", weight_kg: "71.3" }] }] });
      const html = await page(locale);
      expect(html).not.toContain('id="weight-title"');
      expect(html).not.toMatch(/71[.,]3|69[.,]4/);
      expect(text(key(html))).not.toMatch(/\b(Weight|Peso)\b/);
      expect(key(html)).not.toContain("<svg");
      expect(html).not.toContain("Time to weigh yourself");
      expect(html).not.toContain("Anota tu peso");
    }
  });

  it("keeps the other two tiles, the check-in card and every other section", async () => {
    fullSeed({ profiles: [hidden] });
    const html = await page();
    expect([...key(html).matchAll(/<li\b/g)]).toHaveLength(2);
    expect(text(key(html))).toContain("Last workout");
    expect(text(key(html))).toContain("Check-ins");
    expect(html).toContain('id="checkin-title"');
    expect(html).toContain('id="today-title"');
    expect(html).toContain('id="maxes-title"');
    expect(html).toContain('id="week-title"');
  });

  it("shows no weight in pounds either, and fails closed when the profile row cannot be parsed", async () => {
    const weights = [{ data: [{ id: id(71), measured_on: "2026-10-27", weight_kg: "71.3" }] }, { data: [{ id: id(71), measured_on: "2026-10-27", weight_kg: "71.3" }, { id: id(602), measured_on: "2026-10-01", weight_kg: "69.4" }] }];
    const lbHidden = { data: { ...profile("lb"), hide_weight: true } };
    // 71.3 kg is 157.2 lb and 69.4 kg is 153 lb
    fullSeed({ profiles: [lbHidden], body_metrics: weights });
    const lb = await page();
    expect(lb).not.toMatch(/157[.,]2|153 lb|71[.,]3/);
    expect(lb).not.toContain('id="weight-title"');
    // The row says hide_weight true but a field is invalid, so it cannot be parsed: nothing about the weight shows
    for (const locale of ["en", "es"]) {
      fullSeed({ profiles: [{ data: { ...profile(), locale: "xx", hide_weight: true } }], body_metrics: weights });
      const html = await page(locale);
      expect(html).not.toContain('id="weight-title"');
      expect(html).not.toMatch(/71[.,]3|157[.,]2|69[.,]4/);
      expect(key(html)).not.toContain("<svg");
      expect(text(key(html))).not.toMatch(/\b(Weight|Peso)\b/);
      expect(html).not.toContain("Time to weigh yourself");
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
