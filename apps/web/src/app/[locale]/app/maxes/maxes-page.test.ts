import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The screen of the maxes: only the own rows, an outage is an error and never an empty list, the history keeps the
// unit that was typed, two maxes of one day come in a clear order, and a replaced max is marked and cannot be
// corrected again.

type Call = { method: string; args: unknown[] };

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  redirect: vi.fn(),
  results: new Map<string, { data?: unknown; error?: unknown }[]>(),
  recorded: [] as { table: string; calls: { method: string; args: unknown[] }[] }[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mocks.getUser },
    from: (table: string) => {
      const calls: Call[] = [];
      mocks.recorded.push({ table, calls });
      const result = mocks.results.get(table)?.shift() ?? { data: [] };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "in", "not", "order", "limit", "maybeSingle"]) {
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
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect, Link: "a" }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock("@/app/actions/maxes", () => ({ deleteMaxAction: () => undefined }));
vi.mock("@/components/max-forms", () => ({ MaxForms: () => null }));
// The stub writes the id of the row it would correct, so the test can see which rows offer a correction
vi.mock("@/components/max-correction-form", () => ({ MaxCorrectionForm: (props: { correctsId: string }) => `[correct:${props.correctsId}]` }));

import MaxesPage from "./page";

const user = "00000000-0000-4000-8000-0000000000a1";
const bench = "00000000-0000-4000-8000-0000000000b1";
const rowId = (n: number) => `00000000-0000-4000-8000-00000000010${n}`;

type Row = { id: string; value_kg: number; entered_value: number | null; entered_unit: "kg" | "lb" | null; day: string; created: string; source?: string; corrects?: string | null };
const maxRow = (row: Row) => ({
  id: row.id,
  exercise_id: bench,
  value_kg: row.value_kg,
  entered_value: row.entered_value,
  entered_unit: row.entered_unit,
  bar_id: null,
  measured_on: row.day,
  source: row.source ?? "test",
  created_at: row.created,
  corrects_id: row.corrects ?? null,
});

const profile = (weightUnit: "kg" | "lb") => ({ data: { display_name: null, locale: "es", weight_unit: weightUnit, distance_unit: "km", timezone: "Europe/Madrid" } });
const exercises = { data: [{ id: bench, slug: "bench-press", category: "push", default_bar_id: null, exercise_translations: [{ locale: "es", name: "Press de banca" }] }] };

async function render(rows: ReturnType<typeof maxRow>[], weightUnit: "kg" | "lb" = "kg", corrections: ReturnType<typeof maxRow>[] = []) {
  mocks.results.set("one_rep_maxes", [{ data: rows }, { data: corrections }]);
  mocks.results.set("exercises", [exercises]);
  mocks.results.set("profiles", [profile(weightUnit)]);
  return renderToStaticMarkup(await MaxesPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({}) }));
}

/** The text of the list items of the history, in the order they are shown. */
const historyItems = (html: string) => {
  const section = html.slice(html.indexOf("historyTitle"));
  return [...section.matchAll(/<li\b[\s\S]*?<\/li>/g)].map((match) => match[0].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
};

beforeEach(() => {
  mocks.recorded.length = 0;
  mocks.results.clear();
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: user } } });
  mocks.redirect.mockReset();
});

describe("maxes screen", () => {
  it("reads only the own rows, with the replaced link and the full tie rule in the order", async () => {
    await render([]);
    const calls = mocks.recorded.filter((entry) => entry.table === "one_rep_maxes")[0]!.calls;
    expect(calls).toContainEqual({ method: "eq", args: ["user_id", user] });
    expect(calls.find((call) => call.method === "select")?.args[0]).toContain("corrects_id");
    expect(calls.filter((call) => call.method === "order").map((call) => call.args[0])).toEqual(["measured_on", "created_at", "id"]);
  });

  it("throws to the error page when a query fails, never an empty list", async () => {
    for (const table of ["one_rep_maxes", "exercises", "bars", "profiles"]) {
      mocks.results.clear();
      mocks.results.set(table, [{ error: { code: "57P01" } }]);
      await expect(MaxesPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({}) }), table).rejects.toThrow(/unavailable/);
    }
  });

  it("sends a person who is not signed in to the login", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    await MaxesPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({}) });
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    expect(mocks.recorded).toHaveLength(0);
  });

  it("shows both saves of one day, 80 kg and then 80 lb, in the unit typed, the last saved first and current", async () => {
    const html = await render([
      maxRow({ id: rowId(1), value_kg: 80, entered_value: 80, entered_unit: "kg", day: "2026-11-04", created: "2026-11-04T09:00:00+00:00" }),
      maxRow({ id: rowId(2), value_kg: 36.287, entered_value: 80, entered_unit: "lb", day: "2026-11-04", created: "2026-11-04T09:05:00.123456+00:00" }),
    ]);
    const items = historyItems(html);
    expect(items).toHaveLength(2);
    expect(items[0]).toContain("80 lb (36.25 kg)");
    expect(items[0]).toContain("currentBadge");
    expect(items[1]).toContain("80 kg");
    expect(items[1]).not.toContain("currentBadge");
    // The current list shows the one saved last too, in the unit typed
    const current = html.slice(html.indexOf("currentTitle"), html.indexOf("historyTitle"));
    expect(current).toContain("80 lb (36.25 kg)");
    expect(current).not.toContain("80 kg ·");
  });

  it("orders rows saved in the same instant by id, the same on every read", async () => {
    const stamp = "2026-11-04T09:00:00+00:00";
    const a = maxRow({ id: rowId(1), value_kg: 81, entered_value: 81, entered_unit: "kg", day: "2026-11-04", created: stamp });
    const b = maxRow({ id: rowId(2), value_kg: 82, entered_value: 82, entered_unit: "kg", day: "2026-11-04", created: stamp });
    for (const rows of [[a, b], [b, a]]) {
      const items = historyItems(await render(rows));
      expect(items[0]).toContain("82 kg");
      expect(items[0]).toContain("currentBadge");
    }
  });

  it("writes an estimate in the unit of the person and a typed value in the unit it was typed", async () => {
    const items = historyItems(
      await render(
        [
          maxRow({ id: rowId(1), value_kg: 100, entered_value: null, entered_unit: null, day: "2026-11-03", created: "2026-11-03T09:00:00+00:00", source: "estimated" }),
          maxRow({ id: rowId(2), value_kg: 80, entered_value: 80, entered_unit: "kg", day: "2026-11-02", created: "2026-11-02T09:00:00+00:00" }),
        ],
        "lb",
      ),
    );
    expect(items[0]).toContain("220.5 lb");
    expect(items[1]).toContain("80 kg (176.5 lb)");
  });

  it("marks a replaced max, takes the correction as current and does not offer to correct the replaced one again", async () => {
    const items = historyItems(
      await render([
        maxRow({ id: rowId(1), value_kg: 200, entered_value: 200, entered_unit: "kg", day: "2026-11-04", created: "2026-11-04T10:00:00+00:00" }),
        maxRow({ id: rowId(2), value_kg: 120, entered_value: 120, entered_unit: "kg", day: "2026-11-04", created: "2026-11-04T09:00:00+00:00", corrects: rowId(1) }),
      ]),
    );
    const correction = items.find((item) => item.includes("120 kg"))!;
    const wrong = items.find((item) => item.includes("200 kg"))!;
    expect(correction).toContain("currentBadge");
    expect(correction).toContain("correctionBadge");
    expect(correction).toContain(`[correct:${rowId(2)}]`);
    expect(wrong).toContain("replacedBadge");
    expect(wrong).not.toContain("currentBadge");
    expect(wrong).not.toContain("[correct:");
  });

  it("keeps a replaced max out of the current list", async () => {
    const html = await render([
      maxRow({ id: rowId(1), value_kg: 200, entered_value: 200, entered_unit: "kg", day: "2026-11-04", created: "2026-11-04T10:00:00+00:00" }),
      maxRow({ id: rowId(2), value_kg: 120, entered_value: 120, entered_unit: "kg", day: "2026-11-04", created: "2026-11-04T09:00:00+00:00", corrects: rowId(1) }),
    ]);
    const current = html.slice(html.indexOf("currentTitle"), html.indexOf("historyTitle"));
    expect(current).toContain("120 kg");
    expect(current).not.toContain("200 kg");
  });

  it("gives the accessible name of the correct and remove controls the exercise and the day", async () => {
    const html = await render([maxRow({ id: rowId(1), value_kg: 100, entered_value: 100, entered_unit: "kg", day: "2026-11-04", created: "2026-11-04T09:00:00+00:00" })]);
    expect(html).toContain('aria-label="correctOf"');
    expect(html).toContain('<span class="sr-only">deleteMaxOf</span>');
  });

  it("asks before removing a max: the first tap only opens the question and the form of the Yes carries the id", async () => {
    const html = await render([maxRow({ id: rowId(1), value_kg: 100, entered_value: 100, entered_unit: "kg", day: "2026-11-04", created: "2026-11-04T09:00:00+00:00" })]);
    const confirmation = html.slice(html.indexOf("<details class=\"group flex"), html.indexOf("currentBadge"));
    expect(confirmation).not.toMatch(/<details[^>]* open/);
    expect(confirmation).toContain("deleteMaxQuestion");
    expect(confirmation.match(/<form\b/g)).toHaveLength(1);
    expect(confirmation.indexOf("</summary>")).toBeLessThan(confirmation.indexOf("<form"));
    expect(confirmation.indexOf("<form")).toBeLessThan(confirmation.indexOf("</details>"));
    expect(confirmation).toContain(`name="maxId" value="${rowId(1)}"`);
    // No form outside the confirmation removes a max
    expect(html.match(/name="maxId"/g)).toHaveLength(1);
  });

  it("escapes a special exercise name in the names and the question of the remove control", async () => {
    mocks.results.set("one_rep_maxes", [{ data: [maxRow({ id: rowId(1), value_kg: 100, entered_value: 100, entered_unit: "kg", day: "2026-11-04", created: "2026-11-04T09:00:00+00:00" })] }, { data: [] }]);
    mocks.results.set("exercises", [{ data: [{ ...exercises.data[0], exercise_translations: [{ locale: "es", name: `Press "x" <b>&</b> it's 😀` }, { locale: "en", name: `Press "x" <b>&</b> it's 😀` }] }] }]);
    mocks.results.set("profiles", [profile("kg")]);
    const element = await MaxesPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({}) });
    const html = renderToStaticMarkup(element);
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;b&gt;&amp;&lt;/b&gt;");
    expect(html).toContain("it&#x27;s 😀");
  });

  it("throws to the error page when the query for corrections fails", async () => {
    mocks.results.set("one_rep_maxes", [{ data: [] }, { error: { code: "57P01" } }]);
    mocks.results.set("exercises", [exercises]);
    mocks.results.set("profiles", [profile("kg")]);
    await expect(MaxesPage({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({}) })).rejects.toThrow(/unavailable/);
  });

  it("asks for every correction apart from the window, with the own user", async () => {
    await render([]);
    const second = mocks.recorded.filter((entry) => entry.table === "one_rep_maxes")[1]?.calls ?? [];
    expect(second).toContainEqual({ method: "eq", args: ["user_id", user] });
    expect(second).toContainEqual({ method: "not", args: ["corrects_id", "is", null] });
    expect(second).toContainEqual({ method: "order", args: ["created_at", { ascending: false }] });
    expect(second.find((call) => call.method === "limit")?.args[0]).toBe(1000);
  });

  it("has a live region on the page for the result of a correction, because the form of the row goes away", async () => {
    const html = await render([]);
    expect(html).toMatch(/<div[^>]*tabindex="-1"[^>]*aria-live="polite"|<div[^>]*aria-live="polite"[^>]*tabindex="-1"/);
  });

  it("knows a correction that is outside the window: the replaced row inside it is not current", async () => {
    const html = await render(
      [maxRow({ id: rowId(1), value_kg: 200, entered_value: 200, entered_unit: "kg", day: "2026-11-04", created: "2026-11-04T10:00:00+00:00" })],
      "kg",
      [maxRow({ id: rowId(2), value_kg: 120, entered_value: 120, entered_unit: "kg", day: "2026-10-01", created: "2026-11-04T11:00:00+00:00", corrects: rowId(1) })],
    );
    const current = html.slice(html.indexOf("currentTitle"), html.indexOf("historyTitle"));
    expect(current).toContain("120 kg");
    expect(current).not.toContain("200 kg");
    const items = historyItems(html);
    expect(items.find((item) => item.includes("200 kg"))).toContain("replacedBadge");
    expect(items.find((item) => item.includes("120 kg"))).toContain("correctionBadge");
  });

  describe("when the window of newest rows is full", () => {
    const bulk = (index: number) => `00000000-0000-4000-8000-${String(100000 + index).padStart(12, "0")}`;
    const day = (index: number) => `2025-01-${String((index % 28) + 1).padStart(2, "0")}`;
    const full = (replacedIndexes: (index: number) => string | null) =>
      Array.from({ length: 500 }, (_, index) =>
        maxRow({ id: bulk(index), value_kg: 100, entered_value: 100, entered_unit: "kg", day: day(index), created: `2025-02-01T00:00:${String(index % 60).padStart(2, "0")}+00:00`, corrects: replacedIndexes(index) }),
      );

    it("shows a notice, and keeps the labels for an exercise that has a row nobody replaces", async () => {
      const html = await render(full(() => null));
      expect(html).toContain("truncated");
      expect(html).toContain("currentBadge");
      expect(html).toContain("[correct:");
    });

    it("hides Current and Correct for an exercise whose rows in the window are all replaced, an older current may be cut", async () => {
      const window = full(() => null).map((row) => ({ ...row }));
      // Every row of the window is replaced by a correction that was read apart
      const corrections = window.map((row, index) => maxRow({ id: bulk(1000 + index), value_kg: 110, entered_value: 110, entered_unit: "kg", day: row.measured_on, created: "2025-03-01T00:00:00+00:00", corrects: row.id }));
      const html = await render(window, "kg", corrections);
      expect(html).toContain("truncated");
      expect(html).not.toContain("currentBadge");
      expect(html).not.toContain("[correct:");
    });
  });
});
