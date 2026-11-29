import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../../messages/en.json";
import es from "../../../../../../messages/es.json";

// The History page reads with the session of the person. These tests record every query and render the answer with the real messages, so
// they prove which rows are asked for (only the own ones), how the address is read, and what each state says.

type Call = { method: string; args: unknown[] };
type Result = { data?: unknown; error?: { code?: string; message?: string } | null; count?: number | null };

const mocks = vi.hoisted(() => ({
  locale: "es" as "es" | "en",
  getUser: vi.fn(),
  redirect: vi.fn(),
  results: new Map<string, Result[]>(),
  recorded: [] as { table: string; calls: { method: string; args: unknown[] }[] }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    from: (table: string) => {
      const calls: Call[] = [];
      mocks.recorded.push({ table, calls });
      const result: Result = mocks.results.get(table)?.shift() ?? { data: [] };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "in", "not", "is", "gte", "lt", "order", "limit", "range", "maybeSingle"]) {
        builder[method] = (...args: unknown[]) => {
          calls.push({ method, args });
          return builder;
        };
      }
      builder.then = (resolve: (value: unknown) => unknown) => resolve({ error: null, count: null, ...result });
      return builder;
    },
  }),
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a" }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const messages = { es: (await import("../../../../../../messages/es.json")).default, en: (await import("../../../../../../messages/en.json")).default };
  return { getTranslations: async (namespace: string) => createTranslator({ locale: mocks.locale, messages: messages[mocks.locale] as never, namespace: namespace as never }) };
});

import HistoryPage from "./page";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const user = id(1);
const routineA = id(900);
const routineB = id(901);
const foreignRoutine = id(999);

const render = (element: ReactElement) =>
  renderToString(createElement(NextIntlClientProvider, { locale: mocks.locale, messages: mocks.locale === "es" ? es : en, timeZone: "UTC", onError: (error: Error) => { throw error; }, children: element }));
const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const filled = (html: string) => [...html.matchAll(/<(?:a|button)\b[^>]*\bbg-(?:accent|primary)\b[^>]*>[\s\S]*?<\/(?:a|button)>/g)].length;
const calls = (table: string) => mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls);
const logQueries = () => mocks.recorded.filter((entry) => entry.table === "workout_logs");
/** The query that reads the page of the list: the one with a range */
const listQuery = () => logQueries().find((entry) => entry.calls.some((call) => call.method === "range"))!;
const called = (entry: { calls: Call[] }, method: string) => entry.calls.filter((call) => call.method === method).map((call) => call.args);

type Log = { id: string; day: string; title?: string | null; routine?: string | null; week?: number; started?: string | null; ended?: string };
const log = (entry: Log) => ({
  id: entry.id,
  workout_id: entry.title === null ? null : id(5000),
  performed_on: entry.day,
  started_at: entry.started === undefined ? `${entry.day}T10:00:00Z` : entry.started,
  ended_at: entry.ended ?? `${entry.day}T11:00:00Z`,
  workouts:
    entry.title === null
      ? null
      : { title: entry.title ?? "Fuerza A", program_weeks: entry.routine === null ? null : { week_number: entry.week ?? 2, programs: { id: routineA, name: entry.routine ?? "Fuerza base" } } },
});

type Arrange = {
  open?: unknown[] | { error: { code: string } };
  oldest?: string | null;
  newest?: string | null;
  routines?: { id: string; name: string }[] | { error: { code: string } };
  list?: Result[];
  sets?: Result;
  prescriptions?: Result;
  timezone?: string;
  profile?: unknown;
};

function arrange(options: Arrange = {}) {
  mocks.results.set("profiles", [
    { data: "profile" in options ? options.profile : { display_name: null, locale: "es", weight_unit: "kg", distance_unit: "km", timezone: options.timezone ?? "UTC" } },
  ]);
  const open = options.open ?? [];
  mocks.results.set("workout_logs", [
    "error" in (open as object) && !Array.isArray(open) ? { data: null, error: (open as { error: { code: string } }).error } : { data: open },
    { data: options.oldest === null ? [] : [{ performed_on: options.oldest ?? "2026-09-01" }] },
    { data: options.newest === null ? [] : [{ performed_on: options.newest ?? "2026-11-09" }] },
    ...(options.list ?? [{ data: [], count: 0 }]),
  ]);
  const routines = options.routines ?? [{ id: routineA, name: "Fuerza base" }, { id: routineB, name: "Volumen de verano" }];
  mocks.results.set("programs", [Array.isArray(routines) ? { data: routines } : { data: null, error: routines.error }]);
  mocks.results.set("set_logs", [options.sets ?? { data: [] }]);
  mocks.results.set("workout_log_prescriptions", [options.prescriptions ?? { data: [] }]);
}

const page = async (search: Record<string, string | string[]> = {}) => {
  const element = (await HistoryPage({ params: Promise.resolve({ locale: mocks.locale }), searchParams: Promise.resolve(search) })) as ReactElement;
  return render(element);
};

let trace: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  mocks.locale = "es";
  mocks.recorded.length = 0;
  mocks.results.clear();
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } } });
  mocks.redirect.mockReset();
  trace = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => trace.mockRestore());

describe("the list", () => {
  it("groups by the month of the day of the person, never by the UTC day of the end", async () => {
    // Kiritimati is UTC+14: the workout of 1 November there ended on 31 October in UTC. Pago Pago is UTC-11: the one of 31 October ended on 1 November in UTC
    arrange({
      timezone: "Pacific/Kiritimati",
      list: [
        {
          data: [
            log({ id: id(10), day: "2026-11-01", started: "2026-10-31T10:30:00Z", ended: "2026-10-31T11:30:00Z", title: "Fuerza A" }),
            log({ id: id(11), day: "2026-10-31", started: "2026-11-01T08:00:00Z", ended: "2026-11-01T09:00:00Z", title: "Fuerza B" }),
          ],
          count: 2,
        },
      ],
    });
    const text = plain(await page());
    const november = text.indexOf("Noviembre de 2026");
    const october = text.indexOf("Octubre de 2026");
    expect(november).toBeGreaterThan(-1);
    expect(october).toBeGreaterThan(november);
    expect(text.indexOf("Fuerza A")).toBeGreaterThan(november);
    expect(text.indexOf("Fuerza A")).toBeLessThan(october);
    expect(text.indexOf("Fuerza B")).toBeGreaterThan(october);
  });

  it("asks newest first, with the day, the end and the id as the tie breakers", async () => {
    arrange({ list: [{ data: [log({ id: id(10), day: "2026-11-09" })], count: 1 }] });
    await page();
    expect(called(listQuery(), "order")).toEqual([["performed_on", { ascending: false }], ["ended_at", { ascending: false }], ["id", { ascending: false }]]);
  });

  it("shows the date, title, routine and week, the sets as plain words and the duration, in one link", async () => {
    arrange({
      list: [{ data: [log({ id: id(10), day: "2026-11-09", started: "2026-11-09T10:00:00Z", ended: "2026-11-09T10:58:00Z" })], count: 1 }],
      sets: { data: [{ workout_log_id: id(10), planned_line_id: id(20) }, { workout_log_id: id(10), planned_line_id: id(20) }, { workout_log_id: id(10), planned_line_id: id(21) }] },
      prescriptions: { data: [{ workout_log_id: id(10), workout_exercise_id: id(20), sets: 3 }, { workout_log_id: id(10), workout_exercise_id: id(21), sets: 3 }] },
    });
    const html = await page();
    const link = html.match(new RegExp(`<a[^>]*href="/app/log/${id(10)}"[^>]*>[\\s\\S]*?</a>`))![0];
    const text = plain(link);
    expect(text).toContain("Lunes, 9 de noviembre de 2026");
    expect(text).toContain("Fuerza A");
    expect(text).toContain("Fuerza base, semana 2");
    expect(text).toContain("3 de 6 series");
    expect(text).toContain("58 min");
    expect(html.match(new RegExp(`/app/log/${id(10)}`, "g"))).toHaveLength(1);
    // No score: no percentage, no mark of complete
    expect(text).not.toMatch(/%|completo|complete/i);
  });

  it("gives a past session logged afterwards its own day and no duration (issue 325)", async () => {
    arrange({ list: [{ data: [log({ id: id(10), day: "2026-11-03", started: "2026-11-09T10:00:00Z", ended: "2026-11-09T10:58:00Z" })], count: 1 }] });
    const text = plain(await page());
    expect(text).toContain("Martes, 3 de noviembre de 2026");
    expect(text).not.toContain("58 min");
  });

  it("names the day of the log of an open past session, not the day it was opened (issue 325)", async () => {
    arrange({ open: [{ id: id(50), performed_on: "2026-11-03", started_at: "2026-11-09T18:42:00Z", workouts: { title: "Fuerza B" }, set_logs: [{ count: 2 }] }] });
    const text = plain(await page());
    expect(text).toContain("Fuerza B, con registro del Martes, 3 de noviembre de 2026".replace("Martes", "martes"));
    expect(text).not.toContain("abierto el");
  });

  it("caps each line at the sets it prescribed and ignores sets of no line of the copy", async () => {
    arrange({
      list: [{ data: [log({ id: id(10), day: "2026-11-09" })], count: 1 }],
      sets: { data: [1, 2, 3, 4].map(() => ({ workout_log_id: id(10), planned_line_id: id(20) })).concat([{ workout_log_id: id(10), planned_line_id: id(77) }]) },
      prescriptions: { data: [{ workout_log_id: id(10), workout_exercise_id: id(20), sets: 3 }] },
    });
    expect(plain(await page())).toContain("3 de 3 series");
  });

  it("says a free workout has no routine, counts its sets, and tells a run has no sets and how many notes", async () => {
    arrange({
      list: [{ data: [log({ id: id(10), day: "2026-11-09", title: null }), log({ id: id(11), day: "2026-11-06", title: "Carrera y movilidad" })], count: 2 }],
      sets: { data: Array.from({ length: 12 }, () => ({ workout_log_id: id(10), planned_line_id: null })) },
      prescriptions: { data: [{ workout_log_id: id(11), workout_exercise_id: id(30), sets: null }, { workout_log_id: id(11), workout_exercise_id: id(31), sets: null }] },
    });
    const text = plain(await page());
    expect(text).toContain("Entrenamiento libre");
    expect(text).toContain("Sin rutina");
    expect(text).toContain("12 series");
    expect(text).toContain("Sin series, 2 notas");
  });

  it("works in English", async () => {
    mocks.locale = "en";
    arrange({ list: [{ data: [log({ id: id(10), day: "2026-11-09", routine: "Base strength" })], count: 1 }], prescriptions: { data: [{ workout_log_id: id(10), workout_exercise_id: id(30), sets: null }] } });
    const text = plain(await page());
    expect(text).toContain("History");
    expect(text).toContain("November 2026");
    expect(text).toContain("Base strength, week 2");
    expect(text).toContain("No sets, 1 note");
    expect(text).toContain("1 workout, newest first.");
  });
});

describe("who is read", () => {
  it("names the own person in every query on workout_logs and programs, and counts the sets only of the ids of the page", async () => {
    arrange({ list: [{ data: [log({ id: id(10), day: "2026-11-09" })], count: 1 }] });
    await page({ rutina: routineA, mes: "2026-11" });
    for (const entry of [...logQueries(), ...mocks.recorded.filter((item) => item.table === "programs")]) {
      expect(called(entry, "eq")).toContainEqual(["user_id", user]);
    }
    expect(called(mocks.recorded.find((entry) => entry.table === "profiles")!, "eq")).toContainEqual(["id", user]);
    // Every list and filter query asks for finished workouts only, the open one asks for the unfinished one
    expect(logQueries().filter((entry) => called(entry, "is").length === 0).every((entry) => called(entry, "not").some((args) => args[0] === "ended_at"))).toBe(true);
    expect(called(listQuery(), "not")).toContainEqual(["ended_at", "is", null]);
    // The sets are counted for the rows of the page, which the own query returned, and no other table is read
    expect(calls("set_logs").find((call) => call.method === "in")?.args).toEqual(["workout_log_id", [id(10)]]);
    expect(calls("workout_log_prescriptions").find((call) => call.method === "in")?.args).toEqual(["workout_log_id", [id(10)]]);
    expect(new Set(mocks.recorded.map((entry) => entry.table))).toEqual(new Set(["profiles", "workout_logs", "programs", "set_logs", "workout_log_prescriptions"]));
  });

  it("never lists a row the query did not return for the person: another person's logs are not asked for", async () => {
    arrange({ list: [{ data: [], count: 0 }] });
    await page();
    const serialized = JSON.stringify(mocks.recorded);
    expect(serialized).not.toContain(foreignRoutine);
    expect(calls("workout_logs").some((call) => call.method === "eq" && call.args[0] === "user_id" && call.args[1] !== user)).toBe(false);
  });

  it("redirects to the login when nobody is signed in and reads nothing", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    arrange();
    const element = await HistoryPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({}) });
    expect(element).toBeNull();
    expect(mocks.redirect).toHaveBeenCalled();
    expect(mocks.recorded).toHaveLength(0);
  });

  it("reads bounded: a page of rows with the count in the same query, and a limit on the counts", async () => {
    arrange({ list: [{ data: [log({ id: id(10), day: "2026-11-09" })], count: 1 }] });
    await page();
    expect(called(listQuery(), "range")).toEqual([[0, 20]]);
    expect(called(listQuery(), "select")[0]?.[1]).toEqual({ count: "exact" });
    expect(calls("set_logs").find((call) => call.method === "limit")?.args).toEqual([1000]);
    expect(calls("workout_log_prescriptions").find((call) => call.method === "limit")?.args).toEqual([1000]);
  });
});

describe("pagination", () => {
  const rows = (from: number, count: number, day: (n: number) => string) => Array.from({ length: count }, (_, index) => log({ id: id(from + index), day: day(index) }));

  it("is not drawn with exactly one page of 20, and is with 21", async () => {
    arrange({ list: [{ data: rows(100, 20, () => "2026-11-02"), count: 20 }] });
    expect(plain(await page())).not.toContain("Siguiente");
    mocks.recorded.length = 0;
    arrange({ list: [{ data: rows(100, 21, () => "2026-11-02"), count: 21 }] });
    const html = await page();
    expect(plain(html)).toContain("Página 1 de 2");
    expect(plain(html)).toContain("Entrenamientos 1 a 20 de 21");
    expect(html).toMatch(/href="\/app\/programs\/history\?pagina=2"[^>]*>Siguiente</);
    expect(html).not.toContain(">Anterior<");
    // The row after the page is only read to tell that the month continues, it is not drawn
    expect(html.match(/href="\/app\/log\//g)).toHaveLength(20);
  });

  it("reads one row before and one after, and says the month continues across pages", async () => {
    // Page 2 of 3: the window is rows 19 to 40, the first and the last are neighbours
    const neighbours = [log({ id: id(200), day: "2026-10-04" }), ...rows(100, 20, () => "2026-10-03"), log({ id: id(201), day: "2026-10-02" })];
    arrange({ list: [{ data: neighbours, count: 45 }] });
    const html = await page({ pagina: "2" });
    expect(called(listQuery(), "range")).toEqual([[19, 40]]);
    const text = plain(html);
    expect(html.match(/href="\/app\/log\//g)).toHaveLength(20);
    expect(html).not.toContain(id(200));
    expect(html).not.toContain(id(201));
    expect(text).toContain("20 en esta página, viene de la página 1, sigue en la página 3");
    expect(text).toContain("Página 2 de 3");
    expect(text).toContain("Entrenamientos 21 a 40 de 45");
    expect(html).toMatch(/href="\/app\/programs\/history"[^>]*rel="prev"[^>]*>Anterior</);
    expect(html).toMatch(/href="\/app\/programs\/history\?pagina=3"[^>]*rel="next"[^>]*>Siguiente</);
  });

  it("does not say a month continues when the neighbour is in another month", async () => {
    const window = [log({ id: id(200), day: "2026-11-01" }), ...rows(100, 20, () => "2026-10-03"), log({ id: id(201), day: "2026-09-20" })];
    arrange({ list: [{ data: window, count: 45 }] });
    const text = plain(await page({ pagina: "2" }));
    expect(text).toContain("20 entrenamientos");
    expect(text).not.toContain("viene de");
    expect(text).not.toContain("sigue en");
  });

  it("shows only Anterior on the last page", async () => {
    arrange({ list: [{ data: [log({ id: id(200), day: "2026-09-01" }), ...rows(100, 5, () => "2026-09-01")], count: 45 }] });
    const html = await page({ pagina: "3" });
    expect(called(listQuery(), "range")).toEqual([[39, 60]]);
    expect(html).toContain(">Anterior<");
    expect(html).not.toContain(">Siguiente<");
    expect(plain(html)).toContain("Entrenamientos 41 a 45 de 45");
  });

  it("falls back to the first page when the API refuses a range past the end", async () => {
    arrange({ list: [{ data: null, error: { code: "PGRST103" } }, { data: rows(100, 3, () => "2026-11-02"), count: 3 }] });
    const html = await page({ pagina: "9" });
    expect(html.match(/href="\/app\/log\//g)).toHaveLength(3);
    expect(called(logQueries().filter((entry) => entry.calls.some((call) => call.method === "range"))[1]!, "range")).toEqual([[0, 20]]);
  });

  it("shows the last page when the page starts right at the end", async () => {
    // 20 workouts, page 2 asked: the window is row 19 only
    arrange({ list: [{ data: [log({ id: id(200), day: "2026-11-02" })], count: 20 }, { data: rows(100, 20, () => "2026-11-02"), count: 20 }] });
    const html = await page({ pagina: "2" });
    expect(html.match(/href="\/app\/log\//g)).toHaveLength(20);
  });
});

describe("filters", () => {
  it("narrows by a month with a half open range on the day", async () => {
    arrange({ list: [{ data: [log({ id: id(10), day: "2026-10-05" })], count: 1 }] });
    const html = await page({ mes: "2026-10" });
    expect(called(listQuery(), "gte")).toEqual([["performed_on", "2026-10-01"]]);
    expect(called(listQuery(), "lt")).toEqual([["performed_on", "2026-11-01"]]);
    const text = plain(html);
    expect(text).toContain("1 entrenamiento en octubre de 2026.");
    expect(text).toContain("Quitar filtros");
    expect(html).toMatch(/aria-current="page"[^>]*>[^<]*Octubre/);
  });

  it("crosses the year for December", async () => {
    arrange({ oldest: "2025-12-01", newest: "2026-11-09", list: [{ data: [], count: 0 }] });
    await page({ mes: "2025-12" });
    expect(called(listQuery(), "gte")).toEqual([["performed_on", "2025-12-01"]]);
    expect(called(listQuery(), "lt")).toEqual([["performed_on", "2026-01-01"]]);
  });

  it("narrows by one of the own routines through an inner join, and says which", async () => {
    arrange({ list: [{ data: [log({ id: id(10), day: "2026-10-05" })], count: 1 }] });
    const text = plain(await page({ rutina: routineA }));
    expect(String(called(listQuery(), "select")[0]?.[0])).toContain("workouts!inner");
    expect(called(listQuery(), "eq")).toContainEqual(["workouts.program_weeks.program_id", routineA]);
    expect(text).toContain("1 entrenamiento de Fuerza base.");
  });

  it("combines a month and a routine", async () => {
    arrange({ list: [{ data: [log({ id: id(10), day: "2026-10-05" })], count: 4 }] });
    expect(plain(await page({ rutina: routineA, mes: "2026-10" }))).toContain("4 entrenamientos de Fuerza base en octubre de 2026.");
  });

  it("falls back on hostile and unknown values: no month, no routine, page one", async () => {
    const hostile: Record<string, string | string[]>[] = [
      { mes: "2026-10' OR 1=1--", rutina: `${routineA}' OR '1'='1`, pagina: "1; DROP TABLE workout_logs" },
      { mes: "2026-13", rutina: foreignRoutine, pagina: "-1" },
      { mes: "2019-01", rutina: "not-a-uuid", pagina: "99999" },
      { mes: ["2026-10' OR 1=1", "2026-10"], rutina: [foreignRoutine, routineA], pagina: ["x", "2"] },
      { mes: "%", rutina: "*", pagina: "1e3" },
      { mes: "", rutina: "", pagina: "" },
    ];
    for (const search of hostile) {
      mocks.recorded.length = 0;
      arrange({ list: [{ data: [log({ id: id(10), day: "2026-10-05" })], count: 1 }] });
      await page(search);
      const query = listQuery();
      expect(called(query, "gte")).toEqual([]);
      expect(called(query, "lt")).toEqual([]);
      expect(called(query, "eq").some((args) => String(args[0]).includes("program_id"))).toBe(false);
      expect(called(query, "range")).toEqual([[0, 20]]);
      expect(String(called(query, "select")[0]?.[0])).not.toContain("!inner");
      // Nothing the address said reaches a query as text
      expect(JSON.stringify(mocks.recorded)).not.toMatch(/DROP TABLE|OR 1=1|OR '1'/);
    }
  });

  it("uses the first value of a repeated parameter when it is valid", async () => {
    arrange({ list: [{ data: [log({ id: id(10), day: "2026-10-05" })], count: 1 }] });
    await page({ mes: ["2026-10", "2026-09"], rutina: [routineB, routineA] });
    expect(called(listQuery(), "gte")).toEqual([["performed_on", "2026-10-01"]]);
    expect(called(listQuery(), "eq")).toContainEqual(["workouts.program_weeks.program_id", routineB]);
  });

  it("offers the months between the first and the last workout, newest first, and the own routines, as links in native details", async () => {
    arrange({ oldest: "2025-12-04", newest: "2026-02-20", list: [{ data: [log({ id: id(10), day: "2026-02-05" })], count: 1 }] });
    const html = await page();
    expect(html.match(/<details/g)).toHaveLength(2);
    expect(html).not.toContain("<script");
    for (const month of ["2026-02", "2026-01", "2025-12"]) expect(html).toContain(`href="/app/programs/history?mes=${month}"`);
    expect(html).not.toContain("mes=2025-11");
    expect(html).toContain(`href="/app/programs/history?rutina=${routineA}"`);
    expect(plain(html)).toContain("Volumen de verano");
    expect(html).toMatch(/<summary[^>]*>[\s\S]*?Mes[\s\S]*?Todos/);
  });

  it("keeps the other filter in every link and goes back to the first page", async () => {
    arrange({ list: [{ data: [log({ id: id(10), day: "2026-10-05" })], count: 1 }] });
    const html = await page({ rutina: routineA, pagina: "1" });
    expect(html).toContain(`href="/app/programs/history?mes=2026-10&amp;rutina=${routineA}"`);
    expect(html).toContain('href="/app/programs/history?mes=2026-10"'.replace("mes=2026-10", `rutina=${routineA}`));
  });
});

describe("the workout in progress", () => {
  const open = [{ id: id(50), performed_on: "2026-11-09", started_at: "2026-11-09T18:42:00Z", workouts: { title: "Fuerza B" }, set_logs: [{ count: 2 }] }];

  it("is a quiet row on top with an outline Continue to the open log, and not a row of the list", async () => {
    arrange({ open, list: [{ data: [log({ id: id(10), day: "2026-11-02" })], count: 1 }] });
    const html = await page();
    const text = plain(html);
    expect(text).toContain("Fuerza B, abierto");
    expect(text).toContain("En curso");
    expect(text).toContain("2 series registradas. Aún no está en el historial");
    expect(html).toMatch(/href="\/app\/log\/00000000-0000-4000-8000-000000000050"[^>]*border-royal[^>]*>Continuar</);
    expect(filled(html)).toBe(0);
    expect(html.indexOf("Continuar")).toBeLessThan(html.indexOf("Mes"));
    expect(called(logQueries()[0]!, "is")).toEqual([["ended_at", null]]);
  });

  it("is not drawn without an open workout", async () => {
    arrange({ list: [{ data: [log({ id: id(10), day: "2026-11-02" })], count: 1 }] });
    expect(plain(await page())).not.toContain("Continuar");
  });

  it("fails on its own: the list still shows", async () => {
    arrange({ open: { error: { code: "XX000" } }, list: [{ data: [log({ id: id(10), day: "2026-11-02" })], count: 1 }] });
    const text = plain(await page());
    expect(text).toContain("No pudimos comprobar si tienes un entrenamiento abierto");
    expect(text).toContain("Fuerza A");
    expect(trace).toHaveBeenCalledWith("block failed", { block: "history-open", code: "XX000" });
  });
});

describe("states", () => {
  it("empty: no finished workout at all, a next step and no filters", async () => {
    arrange({ oldest: null, newest: null, list: [{ data: [], count: 0 }] });
    const html = await page();
    const text = plain(html);
    expect(text).toContain("Aún no terminas ningún entrenamiento");
    expect(text).toContain("Un entrenamiento abierto no cuenta hasta que lo termines");
    expect(html).toMatch(/href="\/app"[^>]*>Ir a Hoy</);
    expect(html).toContain('href="/app/programs"');
    expect(html).not.toContain("<details");
    expect(filled(html)).toBe(0);
  });

  it("no results: the filters stay and a link clears them, with no error tone", async () => {
    arrange({ list: [{ data: [], count: 0 }] });
    const html = await page({ mes: "2026-09", rutina: routineA });
    const text = plain(html);
    expect(text).toContain("No hay entrenamientos con estos filtros");
    expect(text).toContain("Prueba otro mes u otra rutina");
    expect(html.match(/<details/g)).toHaveLength(2);
    expect(html).toContain('href="/app/programs/history"');
    expect(html).not.toContain("text-danger");
  });

  it("error: the list says it could not read, offers a retry that keeps the filters, and the rest of the page stays", async () => {
    arrange({ list: [{ data: null, error: { code: "57014", message: "secret detail user@example.com" } }] });
    const html = await page({ mes: "2026-10" });
    const text = plain(html);
    expect(text).toContain("No pudimos leer tu historial");
    expect(html).toContain('href="/app/programs/history?mes=2026-10"');
    expect(text).toContain("Reintentar");
    expect(text).not.toContain("Aún no terminas ningún entrenamiento");
    expect(html.match(/<details/g)).toHaveLength(2);
    expect(trace).toHaveBeenCalledWith("block failed", { block: "history-list", code: "57014" });
  });

  it("traces only the block and the code, never the message, the id or the person", async () => {
    arrange({ list: [{ data: null, error: { code: "42501", message: `permission denied for ${user} user@example.com` } }] });
    await page();
    expect(JSON.stringify(trace.mock.calls)).not.toMatch(/permission|example\.com|00000000-0000-4000/);
  });

  it("a row that does not fit its schema is an error, not a wrong row", async () => {
    arrange({ list: [{ data: [{ id: "nope", performed_on: "x" }], count: 1 }] });
    const text = plain(await page());
    expect(text).toContain("No pudimos leer tu historial");
    expect(trace).toHaveBeenCalledWith("block failed", { block: "history-list", code: "invalid_shape" });
  });

  it("each block fails alone: no filters, and the list shows without the routine filter", async () => {
    arrange({ routines: { error: { code: "XX001" } }, list: [{ data: [log({ id: id(10), day: "2026-11-02" })], count: 1 }] });
    const html = await page({ rutina: routineA });
    const text = plain(html);
    expect(text).toContain("No pudimos leer los filtros");
    expect(text).toContain("Fuerza A");
    expect(called(listQuery(), "eq").some((args) => String(args[0]).includes("program_id"))).toBe(false);
    expect(trace).toHaveBeenCalledWith("block failed", { block: "history-filters", code: "XX001" });
  });

  it("each block fails alone: the sets of the page fail, the rows stay without sets and one line says why", async () => {
    arrange({ list: [{ data: [log({ id: id(10), day: "2026-11-02" })], count: 1 }], sets: { data: null, error: { code: "XX002" } } });
    const text = plain(await page());
    expect(text).toContain("No pudimos leer las series de esta página");
    expect(text).toContain("Fuerza A");
    expect(text).not.toMatch(/\d+ series?\b(?! de esta)/);
    expect(trace).toHaveBeenCalledWith("block failed", { block: "history-series", code: "XX002" });
  });

  it("a read that reaches the limit of the counts is not shown as exact", async () => {
    arrange({ list: [{ data: [log({ id: id(10), day: "2026-11-02" })], count: 1 }], sets: { data: Array.from({ length: 1000 }, () => ({ workout_log_id: id(10), planned_line_id: null })) } });
    expect(plain(await page())).toContain("No pudimos leer las series de esta página");
  });

  it("an unreadable profile only drops the hour of the open workout, the list keeps its days", async () => {
    arrange({
      profile: { nonsense: true },
      open: [{ id: id(50), performed_on: "2026-11-09", started_at: "2026-11-09T18:42:00Z", workouts: { title: "Fuerza B" }, set_logs: [] }],
      list: [{ data: [log({ id: id(10), day: "2026-11-02" })], count: 1 }],
    });
    const text = plain(await page());
    expect(text).toContain("Fuerza B, abierto el");
    expect(text).not.toContain("18:42");
    expect(text).toContain("Noviembre de 2026");
  });
});

describe("rules of the screen", () => {
  it("has no filled button, one h1 and no body weight, no volume and no comparison", async () => {
    arrange({
      open: [{ id: id(50), performed_on: "2026-11-09", started_at: "2026-11-09T18:42:00Z", workouts: { title: "Fuerza B" }, set_logs: [{ count: 1 }] }],
      list: [{ data: [log({ id: id(10), day: "2026-11-02" })], count: 45 }],
    });
    const html = await page();
    expect(filled(html)).toBe(0);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="page"[^>]*>Historial</);
    expect(html).not.toContain(" style=");
    for (const word of [/\bkg\b/i, /peso corporal/i, /volumen total/i, /r[eé]cord/i, /puntos/i, /\blb\b/i]) expect(plain(html)).not.toMatch(word);
    expect(calls("body_metrics")).toEqual([]);
  });

  it("says the same things in English", async () => {
    mocks.locale = "en";
    arrange({ oldest: null, newest: null, list: [{ data: [], count: 0 }] });
    const text = plain(await page());
    expect(text).toContain("You have not finished any workout yet");
    expect(text).toContain("Go to Today");
  });
});

describe("a workout whose routine is gone", () => {
  it("is not a free workout when it has a saved copy: untitled and removed routine, and a free one stays free", async () => {
    arrange({
      list: [{ data: [{ ...log({ id: id(10), day: "2026-11-09", title: null }), workout_id: null }, { ...log({ id: id(11), day: "2026-11-08", title: null }), workout_id: null }], count: 2 }],
      prescriptions: { data: [{ workout_log_id: id(10), workout_exercise_id: id(30), sets: 3 }] },
    });
    const html = await page();
    const removed = plain(html.match(new RegExp(`<a[^>]*href="/app/log/${id(10)}"[\\s\\S]*?</a>`))![0]);
    const free = plain(html.match(new RegExp(`<a[^>]*href="/app/log/${id(11)}"[\\s\\S]*?</a>`))![0]);
    expect(removed).toContain("Entrenamiento");
    expect(removed).toContain("Rutina eliminada");
    expect(removed).not.toContain("Entrenamiento libre");
    expect(free).toContain("Entrenamiento libre");
    expect(free).toContain("Sin rutina");
  });

  it("reads only the time zone of the profile", async () => {
    arrange({ list: [{ data: [], count: 0 }] });
    await page();
    expect(calls("profiles").find((call) => call.method === "select")?.args).toEqual(["timezone"]);
  });
});
