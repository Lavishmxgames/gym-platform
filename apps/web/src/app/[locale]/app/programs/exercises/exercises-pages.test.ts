import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../../../messages/en.json";
import es from "../../../../../../messages/es.json";

// The pages read with the session of the person. Row level security shows the public exercises and the own ones, and every query that
// is about the person still names them. These tests record the queries and render the result with the real messages.

type Call = { method: string; args: unknown[] };
type Result = { data?: unknown; error?: unknown; count?: number | null };

const mocks = vi.hoisted(() => ({
  locale: "es" as "es" | "en",
  getUser: vi.fn(),
  redirect: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  results: new Map<string, { data?: unknown; error?: unknown; count?: number | null }[]>(),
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
      for (const method of ["select", "eq", "in", "order", "limit", "maybeSingle"]) {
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
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("@/app/actions/exercises", () => ({ deleteExerciseAction: () => undefined, mergeExerciseAction: () => undefined, createExerciseAction: () => ({}), updateExerciseAction: () => ({}) }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const messages = { es: (await import("../../../../../../messages/es.json")).default, en: (await import("../../../../../../messages/en.json")).default };
  return { getTranslations: async (namespace: string) => createTranslator({ locale: mocks.locale, messages: messages[mocks.locale] as never, namespace: namespace as never }) };
});

import EditExercisePage from "./[id]/edit/page";
import ExerciseDetailPage from "./[id]/page";
import NewExercisePage from "./new/page";
import ExercisesPage from "./page";

const user = "00000000-0000-4000-8000-0000000000a1";
const foreign = "00000000-0000-4000-8000-0000000000f9";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const render = (element: ReactElement) =>
  renderToString(createElement(NextIntlClientProvider, { locale: mocks.locale, messages: mocks.locale === "es" ? es : en, timeZone: "UTC", onError: (error: Error) => { throw error; }, children: element }));
const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const filled = (html: string) => [...html.matchAll(/<(?:a|button)\b[^>]*\bbg-(?:accent|primary)\b[^>]*>[\s\S]*?<\/(?:a|button)>/g)].length;
const calls = (table: string) => mocks.recorded.filter((entry) => entry.table === table).flatMap((entry) => entry.calls);
const eqs = (table: string) => calls(table).filter((call) => call.method === "eq").map((call) => call.args);

type Row = { id: string; slug: string; category?: string; equipment?: string | null; muscles?: string[]; is_public?: boolean; created_by?: string | null; es: string; en: string };
const row = (r: Row) => ({
  id: r.id,
  slug: r.slug,
  category: r.category ?? "strength",
  equipment: r.equipment ?? null,
  primary_muscles: r.muscles ?? ["chest"],
  is_public: r.is_public ?? true,
  created_by: r.created_by ?? null,
  exercise_translations: [{ locale: "es", name: r.es }, { locale: "en", name: r.en }],
});
const library = [
  row({ id: id(1), slug: "bulgarian-split-squat", es: "Sentadilla búlgara", en: "Bulgarian split squat", equipment: "dumbbell" }),
  row({ id: id(2), slug: "bench-press", es: "Press de banca", en: "Bench press", equipment: "barbell" }),
  row({ id: id(3), slug: "mi-remo", es: "Remo con pausa", en: "Paused row", is_public: false, created_by: user }),
  // Not visible to this person: row level security hides it, and the page drops it even if a query let it through
  row({ id: id(4), slug: "secret", es: "Ejercicio ajeno", en: "Someone else", is_public: false, created_by: foreign }),
];

const list = async (search: Record<string, string | string[]> = {}) => {
  const element = (await ExercisesPage({ params: Promise.resolve({ locale: mocks.locale }), searchParams: Promise.resolve(search) })) as ReactElement;
  return render(element);
};

beforeEach(() => {
  mocks.locale = "es";
  mocks.recorded.length = 0;
  mocks.results.clear();
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } } });
  mocks.redirect.mockReset();
  mocks.notFound.mockClear();
});

describe("the exercise list", () => {
  it("reads exercises with a limit and shows public and own ones, never someone else's", async () => {
    mocks.results.set("exercises", [{ data: library }]);
    const html = await list();
    expect(calls("exercises").find((call) => call.method === "limit")?.args).toEqual([1000]);
    const text = plain(html);
    expect(text).toContain("Sentadilla búlgara");
    expect(text).toContain("Remo con pausa");
    expect(text).not.toContain("Ejercicio ajeno");
    expect(text).toContain("3 resultados");
  });

  it("marks only the own exercises with the Propio chip", async () => {
    mocks.results.set("exercises", [{ data: library }]);
    const html = await list();
    expect(html.match(/border-\[1\.5px\] border-royal[^>]*>[\s\S]*?Propio<\/span>/g)).toHaveLength(1);
    expect(html).not.toContain("Público<");
  });

  it("shows the name in the language of the person", async () => {
    mocks.locale = "en";
    mocks.results.set("exercises", [{ data: library }]);
    const text = plain(await list());
    expect(text).toContain("Bulgarian split squat");
    expect(text).not.toContain("Sentadilla búlgara");
    expect(text).toContain("3 results");
  });

  it("has exactly one filled button, New exercise, and the segmented control marks Exercises", async () => {
    mocks.results.set("exercises", [{ data: library }]);
    const html = await list();
    expect(filled(html)).toBe(1);
    expect(html).toMatch(/href="\/app\/programs\/exercises\/new"[^>]*bg-primary/);
    expect(html).toMatch(/aria-current="page"[^>]*>Ejercicios</);
    expect(html).toMatch(/href="\/app\/programs"[^>]*>Mis rutinas</);
  });

  it("searches in code, ignoring case and accents, in both languages", async () => {
    for (const q of ["BULGARA", "búlgara", "bulgarian", "split SQUAT"]) {
      mocks.results.set("exercises", [{ data: library }]);
      const text = plain(await list({ q }));
      expect(text, q).toContain("Sentadilla búlgara");
      expect(text, q).not.toContain("Press de banca");
      expect(text, q).toContain("1 resultado");
    }
  });

  it("never sends the search text to the database, hostile or not", async () => {
    const hostile = "'; DROP TABLE exercises; -- %_ ,or(id.eq.1)";
    mocks.results.set("exercises", [{ data: library }]);
    const html = await list({ q: hostile });
    expect(JSON.stringify(mocks.recorded)).not.toContain("DROP");
    expect(calls("exercises").map((call) => call.method)).toEqual(["select", "order", "limit"]);
    expect(plain(html)).toContain("Nada con esa búsqueda");
    // The text comes back escaped in the box, never as markup
    expect(html).not.toContain("<script");
  });

  it("escapes a markup query in the search box", async () => {
    mocks.results.set("exercises", [{ data: library }]);
    const html = await list({ q: '"><script>alert(1)</script>' });
    expect(html).not.toContain("<script>");
  });

  it("narrows the read by origin, category and equipment with whitelisted values only", async () => {
    mocks.results.set("exercises", [{ data: library }]);
    await list({ origin: "own", category: "core", equipment: "trap_bar" });
    expect(eqs("exercises")).toEqual([["is_public", false], ["created_by", user], ["category", "core"], ["equipment", "trap_bar"]]);
    mocks.recorded.length = 0;
    mocks.results.set("exercises", [{ data: library }]);
    await list({ origin: "public" });
    expect(eqs("exercises")).toEqual([["is_public", true]]);
  });

  it("filters by muscle in code, never in a query, and keeps the filter in the form and the links", async () => {
    const rows = [
      row({ id: id(1), slug: "hip-thrust", es: "Puente de glúteo", en: "Hip thrust", muscles: ["glutes", "hamstrings"] }),
      row({ id: id(2), slug: "bench-press", es: "Press de banca", en: "Bench press", muscles: ["chest"] }),
    ];
    mocks.results.set("exercises", [{ data: rows }]);
    const html = await list({ muscle: "glutes" });
    expect(eqs("exercises")).toEqual([]);
    expect(calls("exercises").map((call) => call.method)).toEqual(["select", "order", "limit"]);
    const text = plain(html);
    expect(text).toContain("Puente de glúteo");
    expect(html).toMatch(/sr-only sm:not-sr-only sm:inline[^>]*>\s*·\s*Glúteos, Isquiotibiales/);
    expect(text).not.toContain("Press de banca");
    expect(text).toContain("1 resultado");
    expect(html).toMatch(/<option value="glutes" selected="">/);
    expect(html).toMatch(/href="\/app\/programs\/exercises\?muscle=glutes&amp;origin=own"|href="\/app\/programs\/exercises\?origin=own&amp;muscle=glutes"/);
  });

  it("offers the muscle filter in English and drops a muscle that is not on the list", async () => {
    mocks.locale = "en";
    mocks.results.set("exercises", [{ data: library }]);
    const html = await list({ muscle: "x' or 1=1" });
    expect(plain(html)).toContain("All muscles");
    expect(plain(html)).toContain("3 results");
    expect(html).not.toContain("muscle=");
  });

  it("ignores values that are not on a whitelist", async () => {
    mocks.results.set("exercises", [{ data: library }]);
    await list({ origin: "everyone", category: "x' or 1=1", equipment: "%", page: "-1" });
    expect(eqs("exercises")).toEqual([]);
  });

  it("filters own and public in code too, so a row that came back by mistake does not show", async () => {
    mocks.results.set("exercises", [{ data: library }]);
    const own = plain(await list({ origin: "own" }));
    expect(own).toContain("Remo con pausa");
    expect(own).not.toContain("Press de banca");
    mocks.results.set("exercises", [{ data: library }]);
    const pub = plain(await list({ origin: "public" }));
    expect(pub).not.toContain("Remo con pausa");
    expect(pub).toContain("Press de banca");
  });

  it("paginates by 20 and clamps a page past the end", async () => {
    const many = Array.from({ length: 45 }, (_, n) => row({ id: id(100 + n), slug: `ex-${n}`, es: `Ejercicio ${String(n).padStart(2, "0")}`, en: `Exercise ${String(n).padStart(2, "0")}` }));
    mocks.results.set("exercises", [{ data: many }]);
    const first = await list();
    expect(first.match(/<li class="border-b/g)).toHaveLength(20);
    expect(plain(first)).toContain("Página 1 de 3");
    expect(first).toMatch(/href="\/app\/programs\/exercises\?page=2"[^>]*rel="next"/);
    mocks.results.set("exercises", [{ data: many }]);
    const last = await list({ page: "99" });
    expect(last.match(/<li class="border-b/g)).toHaveLength(5);
    expect(plain(last)).toContain("Página 3 de 3");
    mocks.results.set("exercises", [{ data: many }]);
    expect(await list({ page: "abc" })).toContain("Página 1 de 3");
  });

  it("keeps the filters in the links of the pages and of the origin", async () => {
    const many = Array.from({ length: 25 }, (_, n) => row({ id: id(100 + n), slug: `press-${n}`, es: `Press ${n}`, en: `Press ${n}` }));
    mocks.results.set("exercises", [{ data: many }]);
    const html = await list({ q: "press", category: "strength" });
    expect(html).toContain('href="/app/programs/exercises?q=press&amp;category=strength&amp;page=2"');
    expect(html).toContain('href="/app/programs/exercises?q=press&amp;origin=own&amp;category=strength"');
  });

  it("says there is nothing yet, with the way to create one, when a person has no own exercises", async () => {
    mocks.results.set("exercises", [{ data: [] }]);
    const html = await list({ origin: "own" });
    expect(plain(html)).toContain("Todavía no tienes ejercicios propios");
    expect(html).toContain('href="/app/programs/exercises/new"');
    expect(filled(html)).toBe(1);
  });

  it("says nothing matched, with a way out, when a search finds nothing", async () => {
    mocks.results.set("exercises", [{ data: library }]);
    const html = await list({ q: "zzzz" });
    expect(plain(html)).toContain("Nada con esa búsqueda");
    expect(plain(html)).toContain("Quitar filtros");
    expect(filled(html)).toBe(1);
  });

  it("shows an error state and not an empty list when the read fails, and traces only the block and the code", async () => {
    const trace = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.results.set("exercises", [{ error: { code: "57P01", message: "secret detail" } }]);
    const html = await list();
    expect(plain(html)).toContain("No pudimos cargar los ejercicios");
    expect(plain(html)).not.toContain("Nada con esa búsqueda");
    expect(trace).toHaveBeenCalledWith("block failed", { block: "exercise-list", code: "57P01" });
    trace.mockRestore();
  });

  it("says when the read reached its limit, so a partial list is never passed for the whole", async () => {
    const full = Array.from({ length: 1000 }, (_, n) => row({ id: id(1000 + n), slug: `s-${n}`, es: `Ej ${n}`, en: `Ex ${n}` }));
    mocks.results.set("exercises", [{ data: full }]);
    expect(plain(await list())).toContain("Hay más ejercicios de los que se pueden buscar a la vez");
  });

  it("sends a person who is not signed in to the login before reading anything", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    await list();
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });

  it("has the same texts in English", async () => {
    mocks.locale = "en";
    mocks.results.set("exercises", [{ data: library }]);
    const text = plain(await list({ q: "zzzz" }));
    expect(text).toContain("Nothing for that search");
    mocks.results.set("exercises", [{ data: library }]);
    expect(plain(await list())).toContain("New exercise");
  });
});

const detailRow = (over: Partial<ReturnType<typeof row>> & { bars?: { name: string; weight_kg: number } | null; description?: string | null } = {}) => ({
  ...row({ id: id(1), slug: "bulgarian-split-squat", es: "Sentadilla búlgara", en: "Bulgarian split squat", equipment: "dumbbell" }),
  default_bar_id: null,
  bars: null,
  ...over,
  exercise_translations: [{ locale: "es", name: "Sentadilla búlgara", description: "Sentadilla a una pierna." }, { locale: "en", name: "Bulgarian split squat", description: "Single leg squat." }],
});
const detail = async (exerciseId: string, search: { saved?: string; merged?: string; error?: string } = {}) =>
  render((await ExerciseDetailPage({ params: Promise.resolve({ locale: mocks.locale, id: exerciseId }), searchParams: Promise.resolve(search) })) as ReactElement);

const noUse = () => {
  mocks.results.set("workout_exercises", [{ count: 0 }, { data: [] }]);
  mocks.results.set("set_logs", [{ count: 0 }]);
  mocks.results.set("one_rep_maxes", [{ count: 0 }]);
  mocks.results.set("workout_log_prescriptions", [{ count: 0 }]);
};

describe("the exercise detail", () => {
  it("shows a public exercise read only: both names, category, muscles, equipment, no actions and no filled button", async () => {
    mocks.results.set("exercises", [{ data: detailRow() }]);
    noUse();
    const html = await detail(id(1));
    const text = plain(html);
    for (const part of ["Sentadilla búlgara", "Bulgarian split squat", "Fuerza", "Pecho", "Mancuernas", "Sentadilla a una pierna.", "Es un ejercicio público", "Todavía no está en ninguna de tus rutinas"]) expect(text).toContain(part);
    expect(html).not.toContain("/edit");
    expect(text).not.toContain("Eliminar ejercicio");
    expect(filled(html)).toBe(0);
    expect(html).not.toContain("Propio");
  });

  it("shows the default measure and load rule, in words, or says there is none", async () => {
    mocks.results.set("exercises", [{ data: detailRow({ default_measure: "seconds", default_load_rule: "combined" } as never) }]);
    noUse();
    const withDefaults = plain(await detail(id(1)));
    expect(withDefaults).toContain("Medida por defecto Segundos");
    expect(withDefaults).toContain("Cómo se lee la carga por defecto Suma de ambas mancuernas");
    mocks.results.set("exercises", [{ data: detailRow() }]);
    noUse();
    const without = plain(await detail(id(1)));
    expect(without).toContain("Medida por defecto Sin dato");
    expect(without).toContain("Cómo se lee la carga por defecto Sin dato");
  });

  it("links to the history of the exercise only when the person has logged sets", async () => {
    mocks.results.set("exercises", [{ data: detailRow() }]);
    noUse();
    expect(await detail(id(1))).not.toContain("/app/progress/");
    mocks.recorded.length = 0;
    mocks.results.set("exercises", [{ data: detailRow() }]);
    noUse();
    mocks.results.set("set_logs", [{ count: 4 }]);
    const html = await detail(id(1));
    expect(html).toMatch(new RegExp(`href="/app/progress/${id(1)}"[^>]*>Ver mi historial<`));
    expect(filled(html)).toBe(0);
  });

  it("shows the room for the figure without an image", async () => {
    mocks.results.set("exercises", [{ data: detailRow() }]);
    noUse();
    const html = await detail(id(1));
    expect(plain(html)).toContain("Aquí irá la figura del ejercicio");
    expect(html).not.toContain("<img");
  });

  it("shows Edit and Delete for an own exercise, delete as a POST form with a confirmation and no filled button", async () => {
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user }) }]);
    noUse();
    const html = await detail(id(3));
    expect(html).toContain(`href="/app/programs/exercises/${id(3)}/edit"`);
    expect(html).toContain("<details");
    expect(html).toContain('name="confirm" value="yes"');
    expect(html).toContain(`name="exerciseId" value="${id(3)}"`);
    expect(html).toContain("Propio");
    expect(filled(html)).toBe(0);
  });

  it("explains why an exercise in use cannot be deleted and offers no delete control", async () => {
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user }) }, { data: [{ id: id(11), slug: "back-squat", exercise_translations: [{ locale: "es", name: "Sentadilla trasera" }] }] }]);
    mocks.results.set("workout_exercises", [
      { count: 2 },
      { data: [{ workout_sections: { workouts: { program_weeks: { programs: { id: id(7), name: "Fuerza base" } } } } }, { workout_sections: { workouts: { program_weeks: { programs: { id: id(7), name: "Fuerza base" } } } } }] },
    ]);
    mocks.results.set("set_logs", [{ count: 3 }]);
    mocks.results.set("one_rep_maxes", [{ count: 1 }]);
    mocks.results.set("workout_log_prescriptions", [{ count: 4 }]);
    const html = await detail(id(3));
    const text = plain(html);
    expect(text).toContain("No se puede eliminar mientras se use");
    expect(text).toContain("2 líneas de tus rutinas");
    expect(text).toContain("3 series registradas");
    expect(text).toContain("1 máximo guardado");
    expect(text).toContain("4 entrenamientos empezados o terminados que lo usan");
    // No delete control, but the way out is there: merging it into a public exercise
    expect(text).not.toContain("Sí, eliminar");
    expect(text).toContain("Unir con un ejercicio público");
    expect(html).toContain(`href="/app/programs/${id(7)}"`);
    expect(text.match(/Fuerza base/g)).toHaveLength(1);
  });

  it("counts the use with the owner on every count", async () => {
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user }) }]);
    noUse();
    await detail(id(3));
    expect(eqs("workout_exercises")).toContainEqual(["workout_sections.workouts.program_weeks.programs.user_id", user]);
    expect(eqs("set_logs")).toContainEqual(["workout_logs.user_id", user]);
    expect(eqs("one_rep_maxes")).toContainEqual(["user_id", user]);
    expect(eqs("workout_log_prescriptions")).toContainEqual(["workout_logs.user_id", user]);
  });

  it("fails its usage block alone: the exercise still shows, nothing can be deleted and the failure is traced without detail", async () => {
    const trace = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user }) }]);
    mocks.results.set("workout_exercises", [{ error: { code: "57P01" } }, { error: { code: "57P01" } }]);
    mocks.results.set("set_logs", [{ count: 0 }]);
    mocks.results.set("one_rep_maxes", [{ count: 0 }]);
    mocks.results.set("workout_log_prescriptions", [{ count: 0 }]);
  mocks.results.set("workout_log_prescriptions", [{ count: 0 }]);
    const html = await detail(id(3));
    const text = plain(html);
    expect(text).toContain("Sentadilla búlgara");
    expect(text).toContain("No pudimos cargar dónde se usa este ejercicio");
    expect(text).not.toContain("Sí, eliminar");
    // The history link needs the usage count: with it unknown there is no link
    expect(html).not.toContain("/app/progress/");
    expect(trace).toHaveBeenCalledWith("block failed", { block: "exercise-usage", code: "unknown" });
    trace.mockRestore();
  });

  it("shows the default bar with its weight in the unit of the profile, and no weight when the profile cannot be read", async () => {
    mocks.results.set("exercises", [{ data: detailRow({ bars: { name: "Barra olímpica", weight_kg: 20 } }) }]);
    mocks.results.set("profiles", [{ data: { weight_unit: "lb" } }]);
    noUse();
    expect(plain(await detail(id(1)))).toContain("Barra olímpica, 44 lb");
    mocks.recorded.length = 0;
    const trace = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.results.set("exercises", [{ data: detailRow({ bars: { name: "Barra olímpica", weight_kg: 20 } }) }]);
    mocks.results.set("profiles", [{ error: { code: "57P01" } }]);
    noUse();
    const text = plain(await detail(id(1)));
    expect(text).toContain("Barra olímpica");
    expect(text).not.toMatch(/20 kg|20/);
    trace.mockRestore();
  });

  it("answers 404 for an exercise that is not visible: another person's, or one that does not exist", async () => {
    mocks.results.set("exercises", [{ data: null }]);
    await expect(detail(foreign)).rejects.toThrow("NEXT_NOT_FOUND");
    // Even if a row of another person came back, the page does not show it
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: foreign }) }]);
    await expect(detail(foreign)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("stops the page when the exercise cannot be read", async () => {
    mocks.results.set("exercises", [{ error: { code: "57P01" } }]);
    await expect(detail(id(1))).rejects.toThrow("exercise unavailable");
  });

  it("shows the saved message and the in use message from the address, and nothing else", async () => {
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user }) }]);
    noUse();
    expect(plain(await detail(id(3), { saved: "1" }))).toContain("Cambios guardados.");
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user }) }]);
    noUse();
    const text = plain(await detail(id(3), { error: "in_use" }));
    expect(text).toContain("No se eliminó: el ejercicio se usa");
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user }) }]);
    noUse();
    expect(plain(await detail(id(3), { error: "<b>x</b>" }))).not.toContain("<b>");
  });

  it("is the same in English", async () => {
    mocks.locale = "en";
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user }) }]);
    noUse();
    const text = plain(await detail(id(3)));
    for (const part of ["Delete exercise", "Your exercise", "Dumbbells", "Strength", "Where you use it"]) expect(text).toContain(part);
  });
});

describe("the merge into a public exercise", () => {
  const publics = [
    { id: id(11), slug: "back-squat", exercise_translations: [{ locale: "es", name: "Sentadilla trasera" }, { locale: "en", name: "Back squat" }] },
    { id: id(12), slug: "bench-press", exercise_translations: [{ locale: "es", name: "Press de banca" }, { locale: "en", name: "Bench press" }] },
  ];
  const own = () => mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user }) }, { data: publics }]);

  it("offers a POST form with the two ids and the confirmation, the public exercises by name, and no filled button", async () => {
    own();
    noUse();
    const html = await detail(id(3));
    const text = plain(html);
    expect(text).toContain("Unir con un ejercicio público");
    expect(text).toContain("Tus nombres, descripciones y valores por defecto (medida y cómo se lee la carga) propios se eliminan");
    expect(html).toContain('name="targetId"');
    expect(html).toContain(`value="${id(11)}"`);
    expect(text.indexOf("Press de banca")).toBeLessThan(text.indexOf("Sentadilla trasera"));
    expect(html).toContain(`name="exerciseId" value="${id(3)}"`);
    expect(html).toContain("required");
    expect(filled(html)).toBe(0);
  });

  it("reads only the public exercises, with the id and the names, and never the own one as an option", async () => {
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user }) }, { data: [...publics, { id: id(3), slug: "own", exercise_translations: [{ locale: "es", name: "Mi propio" }] }] }]);
    noUse();
    const html = await detail(id(3));
    const reads = mocks.recorded.filter((entry) => entry.table === "exercises");
    expect(reads).toHaveLength(2);
    expect(reads[1]!.calls.filter((call) => call.method === "eq").map((call) => call.args)).toEqual([["is_public", true]]);
    expect(reads[1]!.calls.find((call) => call.method === "select")!.args[0]).toBe("id, slug, exercise_translations(locale, name)");
    expect(plain(html)).not.toContain("Mi propio");
  });

  it("says on its own line, next to the button, that it cannot be undone", async () => {
    own();
    noUse();
    const html = await detail(id(3));
    const undo = html.indexOf("No se puede deshacer.");
    expect(undo).toBeGreaterThan(0);
    // Its own paragraph in bold, and before the button that confirms
    expect(html.slice(html.lastIndexOf("<p ", undo), undo)).toContain("font-semibold");
    expect(undo).toBeLessThan(html.indexOf("Sí, unir con el ejercicio elegido"));
    // ... and not repeated inside the list of what changes
    expect(plain(html)).not.toContain("se usan los públicos. No se puede deshacer");
  });

  it("does not offer a partial list when the read of public exercises reached its limit", async () => {
    const trace = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const many = Array.from({ length: 1000 }, (_, n) => ({ id: id(1000 + n), slug: `s${n}`, exercise_translations: [{ locale: "es", name: `Ejercicio ${n}` }] }));
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user }) }, { data: many }]);
    noUse();
    const text = plain(await detail(id(3)));
    expect(text).toContain("unir no está disponible ahora");
    expect(trace).toHaveBeenCalledWith("block failed", { block: "exercise-merge-options", code: "limit_reached" });
    trace.mockRestore();
  });

  it("is not offered on a public exercise, and its options are never read", async () => {
    mocks.results.set("exercises", [{ data: detailRow() }]);
    noUse();
    const html = await detail(id(1));
    expect(plain(html)).not.toContain("Unir con un ejercicio público");
    expect(mocks.recorded.filter((entry) => entry.table === "exercises")).toHaveLength(1);
  });

  it("fails alone: when the public exercises cannot be read the merge says so and the page and its delete stay", async () => {
    const trace = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user }) }, { error: { code: "57P01" } }]);
    noUse();
    const text = plain(await detail(id(3)));
    expect(text).toContain("Sentadilla búlgara");
    expect(text).toContain("unir no está disponible ahora");
    expect(text).toContain("Eliminar ejercicio");
    expect(trace).toHaveBeenCalledWith("block failed", { block: "exercise-merge-options", code: "57P01" });
    trace.mockRestore();
  });

  it("shows the merged message and each merge error from the address, in both languages", async () => {
    own();
    noUse();
    expect(plain(await detail(id(1), { merged: "1" }))).toContain("Unido. Tu historial ahora apunta a este ejercicio.");
    for (const [code, part] of [["merge_conflict", "series de los dos ejercicios con el mismo número"], ["merge_blocked", "algo que no es tuyo"], ["target_invalid", "Elige un ejercicio público"], ["merge_failed", "No pudimos terminar la unión"]] as const) {
      own();
      noUse();
      expect(plain(await detail(id(3), { error: code }))).toContain(part);
    }
    mocks.locale = "en";
    own();
    noUse();
    const text = plain(await detail(id(3), { error: "merge_conflict" }));
    expect(text).toContain("Merge into a public exercise");
    expect(text).toContain("Not merged: a workout has sets of both exercises");
  });
});

describe("the new and edit pages", () => {
  const edit = async (exerciseId: string) => render((await EditExercisePage({ params: Promise.resolve({ locale: "es", id: exerciseId }) })) as ReactElement);

  it("the new page has one filled button, the two names and no owner field", async () => {
    const html = render((await NewExercisePage({ params: Promise.resolve({ locale: "es" }) })) as ReactElement);
    expect(filled(html)).toBe(1);
    for (const name of ["nameEs", "nameEn", "descriptionEs", "descriptionEn", "category", "equipment", "defaultMeasure", "defaultLoadRule"]) expect(html).toContain(`name="${name}"`);
    // Both defaults start empty and offer every value of the shared lists
    expect(html).toContain("Sin valor por defecto");
    for (const value of ["reps", "seconds", "meters", "total", "per_dumbbell", "combined", "added_to_bodyweight", "sled"]) expect(html).toContain(`<option value="${value}"`);
    expect(html).not.toMatch(/name="(createdBy|created_by|userId|slug|isPublic|is_public)"/);
    expect(mocks.recorded).toHaveLength(0);
  });

  it("the edit page fills the form with the exercise and keeps the limits of the columns", async () => {
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user, equipment: "barbell" }) }]);
    const html = await edit(id(3));
    expect(html).toContain('value="Sentadilla búlgara"');
    expect(html).toContain('value="Bulgarian split squat"');
    expect(html).toContain('maxLength="120"');
    expect(html).toContain('maxLength="2000"');
    expect(html).toMatch(/<option value="barbell" selected/);
    expect(html).toContain(`name="exerciseId" value="${id(3)}"`);
    expect(filled(html)).toBe(1);
  });

  it("the edit page preselects the saved defaults", async () => {
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: user, default_measure: "meters", default_load_rule: "sled" } as never) }]);
    const html = await edit(id(3));
    expect(html).toMatch(/<option value="meters" selected/);
    expect(html).toMatch(/<option value="sled" selected/);
  });

  it("the edit page is a 404 for another person's exercise and sends a public one to its read only page", async () => {
    mocks.results.set("exercises", [{ data: detailRow({ is_public: false, created_by: foreign }) }]);
    await expect(edit(id(3))).rejects.toThrow("NEXT_NOT_FOUND");
    mocks.results.set("exercises", [{ data: detailRow() }]);
    await edit(id(1));
    expect(mocks.redirect).toHaveBeenCalledWith({ href: `/app/programs/exercises/${id(1)}`, locale: "es" });
  });
});
