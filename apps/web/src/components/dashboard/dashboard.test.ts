import { NextIntlClientProvider } from "next-intl";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));
vi.mock("@/app/actions/workouts", () => ({ startPlannedWorkoutAction: () => undefined, discardWorkoutAction: () => undefined, finishWorkoutAction: () => undefined }));

import { KeyData } from "./key-data";
import { TodayCard } from "./today-card";
import { TodayGrid, areaClass, gridClass } from "./today-grid";
import { TodoList } from "./todo-list";
import type { KeyDataModel, TodayModel, TodayWorkout, WeekModel } from "./types";
import { WeekStrip } from "./week-strip";

const render = (element: ReactElement, locale: "en" | "es" = "en") =>
  renderToString(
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

const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const filled = (html: string) => [...html.matchAll(/<(?:a|button)\b[^>]*\bbg-(?:accent|primary)\b[^>]*>[\s\S]*?<\/(?:a|button)>/g)].length;

const workout: TodayWorkout = {
  id: "w1",
  title: "Session title",
  programId: "p1",
  counts: { blocks: 2, exercises: 3, notes: 1, groups: 0 },
  entries: [
    { kind: "line", line: { id: "l1", name: "First", amount: "3 × 6", detail: "a load" } },
    { kind: "line", line: { id: "l2", name: "Second", amount: "", detail: "free text" } },
  ],
  more: 2,
};
const base: TodayModel = { program: { id: "p1", name: "Program" }, week: { kind: "week", week: 1, position: 3, total: 4, fromStart: true }, workout, also: [], open: null, action: { kind: "start" }, finishedLogId: null };
const open = { id: "log1", title: "Other", today: true, backdated: false, day: "Nov 4, 2026", time: "9:15 AM", started: 1, total: 3, sets: 4, finish: { sets: 4, exercises: 2, planned: { lines: 3, pending: 2 } } };
const today = (over: Partial<TodayModel>, locale: "en" | "es" = "en") => render(createElement(TodayCard, { model: { ok: true, value: { ...base, ...over } } }), locale);

describe("the Today card", () => {
  it("is the primary level: navy, a light focus ring, one h3 under the h2 of the section", () => {
    const html = today({});
    expect(html).toMatch(/<section aria-labelledby="today-title"/);
    expect(html).toMatch(/<h2 id="today-title"/);
    expect(html).toMatch(/<div class="on-dark[^"]*bg-navy/);
    expect(html.match(/<h3\b/g)).toHaveLength(1);
    expect(html).toContain("rounded-[28px]");
  });

  it("has exactly one filled button in every state, or none when there is nothing to start", () => {
    expect(filled(today({ action: { kind: "start" } }))).toBe(1);
    expect(filled(today({ action: { kind: "continue" }, open }))).toBe(1);
    expect(filled(today({ action: { kind: "other" }, open }))).toBe(1);
    expect(filled(today({ action: { kind: "finished" }, finishedLogId: "log2" }))).toBe(0);
    expect(filled(today({ action: { kind: "none" } }))).toBe(0);
  });

  it("never shows Start together with Continue", () => {
    const start = plain(today({ action: { kind: "start" } }));
    expect(start).toContain("Start workout");
    expect(start).not.toContain("Continue");
    for (const kind of ["continue", "other"] as const) {
      const html = today({ action: { kind }, open });
      expect(plain(html)).not.toContain("Start workout");
      // The one form is the discard one, with its confirmation: the log id, never a session
      expect(html.match(/<form\b/g)).toHaveLength(1);
      expect(html).toContain('name="workoutLogId" value="log1"');
      expect(html).toContain('name="confirm" value="yes"');
      expect(html).not.toContain('name="workoutId"');
      expect(html).toContain('href="/app/log/log1"');
    }
  });

  it("shows the prescription as the big number only for a line that has one", () => {
    const html = today({});
    expect(html.match(/text-figure/g)).toHaveLength(1);
    expect(html).toMatch(/text-figure[^>]*>3 × 6</);
    expect(plain(html)).toContain("a load");
    expect(plain(html)).toContain("free text");
    expect(plain(html)).toContain("And 2 more lines in the full session");
    expect(plain(html)).toContain("2 blocks, 3 exercises, and 1 free note");
  });

  describe("a group done back to back", () => {
    const grouped: TodayWorkout = {
      ...workout,
      counts: { blocks: 1, exercises: 3, notes: 0, groups: 1 },
      entries: [
        { kind: "line", line: { id: "l1", name: "Solo lift", amount: "3 × 6", detail: "" } },
        {
          kind: "group",
          group: { label: "A", name: "biset", rounds: 3, restSeconds: 90 },
          lines: [
            { id: "l2", name: "Row", amount: "3 × 8", detail: "per side", position: { label: "A", position: 1 } },
            { id: "l3", name: "Push-up", amount: "3 × 12", detail: "", position: { label: "A", position: 2 } },
          ],
        },
      ],
      more: 0,
    };

    it("frames the group with its name, letter, rounds and rest, and numbers each exercise", () => {
      const html = today({ workout: grouped });
      expect(html).toContain('aria-label="Superset A, 3 rounds, rest 90 s"');
      expect(plain(html)).toContain("Superset A, 3 rounds, rest 90 s");
      expect(plain(html)).toContain("Exercise 1 of group A : A1 Row");
      expect(plain(html)).toContain("Exercise 2 of group A : A2 Push-up");
      expect(plain(html)).toContain("1 block, 3 exercises, and 1 group done back to back");
    });

    it("says the same in Spanish, with the rest left out when the plan gave none", () => {
      const es_ = today({ workout: grouped }, "es");
      expect(plain(es_)).toContain("Biserie A, 3 rondas, descanso 90 s");
      expect(plain(es_)).toContain("1 grupo de ejercicios seguidos");
      const none: TodayWorkout = { ...grouped, entries: [{ kind: "group", group: { label: "B", name: "triset", rounds: 2, restSeconds: null }, lines: [{ id: "x", name: "Curl", amount: "2 × 10", detail: "", position: { label: "B", position: 1 } }] }] };
      expect(plain(today({ workout: none }))).toContain("Triset B, 2 rounds ");
      expect(plain(today({ workout: none }))).not.toContain("rest ");
    });

    it("keeps the one filled button, the 44 px controls and tokens only", () => {
      const html = today({ workout: grouped });
      expect(filled(html)).toBe(1);
      expect(html).not.toMatch(/style=/);
      // The rows inside the light frame are ink and gray on the surface, never the light text of the navy card
      const rows = html.slice(html.indexOf('<ul class="flex flex-col rounded-2xl bg-surface">'));
      expect(rows.slice(0, rows.indexOf("</ul>"))).not.toMatch(/text-(?:surface|tint)/);
      expect(rows).toContain("text-ink");
    });

    it("lists the group inside one item of the card, with a row for each exercise", () => {
      const html = today({ workout: grouped });
      expect(html.match(/<li[ >]/g)).toHaveLength(1 + 1 + 2);
    });
  });

  it("says the session has no exercises when it has none", () => {
    expect(plain(today({ workout: { ...workout, entries: [], more: 0, counts: { blocks: 1, exercises: 0, notes: 0, groups: 0 } } }))).toContain("This session has no exercises yet.");
  });

  it("tells the sentence of the state in both languages", () => {
    expect(plain(today({ action: { kind: "continue" }, open }))).toContain("You opened this workout today at 9:15 AM. You have sets logged in 1 of 3 exercises.");
    expect(plain(today({ action: { kind: "continue" }, open: { ...open, today: false } }))).toContain("on Nov 4, 2026 at 9:15 AM");
    expect(plain(today({ action: { kind: "continue" }, open }, "es"))).toContain("Abriste este entrenamiento hoy a las 9:15 AM.");
    expect(plain(today({ action: { kind: "other" }, open }))).toContain("You have another workout open: Other.");
    expect(plain(today({ action: { kind: "other" }, open: { ...open, title: null } }, "es"))).toContain("Tienes otro entrenamiento abierto, uno libre.");
  });

  it("marks a workout in progress and a finished one with an icon and a word", () => {
    expect(today({ action: { kind: "continue" }, open })).toMatch(/data-state="active"[^>]*><svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>In progress/);
    expect(today({ action: { kind: "finished" }, finishedLogId: "log2" })).toMatch(/data-state="done"[^>]*><svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>Done/);
  });

  for (const locale of ["en", "es"] as const) {
    it(`has an empty state and a next step when there is no program, it starts later, it ended or it is a rest day (${locale})`, () => {
      const none = today({ program: null, week: { kind: "none" }, workout: null }, locale);
      expect(none).toContain('href="/app/programs"');
      expect(filled(none)).toBe(1);
      const upcoming = today({ week: { kind: "upcoming", startsOn: "2026-11-09" }, workout: null }, locale);
      expect(upcoming).toContain('href="/app/programs/p1"');
      expect(filled(upcoming)).toBe(0);
      const ended = today({ week: { kind: "ended" }, workout: null }, locale);
      expect(ended).toContain('href="/app/programs"');
      const rest = today({ workout: null }, locale);
      expect(rest).toContain('href="/app/programs/p1"');
      expect(filled(rest)).toBe(0);
      expect(plain(rest)).toContain(locale === "es" ? "Hoy es día de descanso" : "Today is a rest day");
    });
  }

  it("names the day of the log of a past session that is open, not when it was opened (issue 325)", () => {
    const past = { action: { kind: "continue" as const }, open: { ...open, today: false, backdated: true } };
    expect(plain(today(past))).toContain("You have the log for Nov 4, 2026 open.");
    expect(plain(today(past))).not.toContain("9:15 AM");
    // The finish control of the card names the day too
    expect(plain(today(past))).toContain("Log dated Nov 4, 2026");
    expect(plain(today({ action: { kind: "continue" }, open }))).not.toContain("Log dated");
  });

  it("keeps the one filled button on Continue when a workout is open and there is nothing to start", () => {
    const html = today({ workout: null, open, action: { kind: "none" } });
    expect(filled(html)).toBe(1);
    expect(plain(html)).toContain("You have a workout open: Other.");
    expect(html).toContain('href="/app/log/log1"');
  });

  it("offers Discard only in the open states, as a quiet outline inside the same card and never a second filled button", () => {
    for (const model of [{ action: { kind: "continue" as const }, open }, { action: { kind: "other" as const }, open }, { workout: null, open, action: { kind: "none" as const } }]) {
      const html = today(model);
      expect(plain(html)).toContain("Discard this log");
      expect(plain(html)).toContain("Discard this log? 4 logged sets are lost");
      expect(filled(html)).toBe(1);
      expect(html.match(/<details\b/g)).toHaveLength(1);
      expect(html).toContain('name="workoutLogId" value="log1"');
    }
    // No sets: one tap, no details
    const direct = today({ action: { kind: "continue" }, open: { ...open, sets: 0 } });
    expect(plain(direct)).toContain("Discard this log");
    expect(direct).not.toContain("<details");
    expect(direct).not.toContain('name="confirm"');
    for (const model of [{}, { action: { kind: "finished" as const }, finishedLogId: "log2" }, { action: { kind: "none" as const } }]) {
      expect(plain(today(model)).toLowerCase()).not.toContain("discard");
    }
    expect(plain(today({ action: { kind: "continue" }, open }, "es"))).toContain("¿Descartar este registro? Se pierden 4 series registradas");
  });

  it("offers to finish only the open workout of the card, outlined, under Continue and with no form until it is confirmed", () => {
    for (const [locale, next, finish, chip] of [
      ["en", "Continue workout", "Finish workout", "In progress · 4 sets"],
      ["es", "Continuar entrenamiento", "Terminar entrenamiento", "En curso · 4 series"],
    ] as const) {
      const html = today({ action: { kind: "continue" }, open }, locale);
      expect(plain(html)).toContain(chip);
      expect(html).toMatch(new RegExp(`<button type="button" disabled=""[^>]*border-surface[^>]*>${finish}</button>`));
      expect(plain(html).indexOf(next)).toBeLessThan(plain(html).indexOf(finish));
      expect(filled(html)).toBe(1);
      // The one form is still the discard one: nothing here can finish by itself
      expect(html.match(/<form\b/g)).toHaveLength(1);
      expect(html).not.toContain("<dialog");
    }
    expect(plain(today({ action: { kind: "continue" }, open: { ...open, sets: 1 } }))).toContain("In progress · 1 set ");
    // Another open workout, a day with nothing to start, or no counts: no finish button
    for (const model of [{ action: { kind: "other" as const }, open: { ...open, finish: null } }, { workout: null, open, action: { kind: "none" as const } }, { action: { kind: "continue" as const }, open: { ...open, finish: null } }, {}]) {
      expect(plain(today(model))).not.toContain("Finish workout");
    }
  });

  it("has an error state with a link that loads the page again, and no button", () => {
    const html = render(createElement(TodayCard, { model: { ok: false } }));
    expect(html).toMatch(/<h2 id="today-title"/);
    expect(plain(html)).toContain("We could not load this block");
    expect(html).toContain('href="/app"');
    expect(filled(html)).toBe(0);
  });
});

describe("Still to do", () => {
  it("shows the weight reminder only when the model carries one that is due", () => {
    const ok = <T,>(value: T) => ({ ok: true as const, value });
    const one = render(createElement(TodoList, { model: ok({ checkIn: ok(false), weight: null }) }));
    expect(one.match(/<li\b/g)).toHaveLength(1);
    const notDue = render(createElement(TodoList, { model: ok({ checkIn: ok(true), weight: ok({ due: false, last: { day: "Oct 27, 2026", days: 3 } }) }) }));
    expect(notDue.match(/<li\b/g)).toHaveLength(1);
    const due = render(createElement(TodoList, { model: ok({ checkIn: ok(true), weight: ok({ due: true, last: null }) }) }));
    expect(due.match(/<li\b/g)).toHaveLength(2);
  });

  it("keeps the check-in row when only the weight read failed, and the weight row when only the check-in failed", () => {
    const ok = <T,>(value: T) => ({ ok: true as const, value });
    const weightFailed = render(createElement(TodoList, { model: ok({ checkIn: ok(false), weight: { ok: false as const } }) }));
    expect(plain(weightFailed)).toContain("Today's check-in");
    expect(plain(weightFailed)).toContain("Pending");
    expect(weightFailed.match(/We could not load this block/g)).toHaveLength(1);
    const checkInFailed = render(createElement(TodoList, { model: ok({ checkIn: { ok: false as const }, weight: ok({ due: true, last: null }) }) }));
    expect(plain(checkInFailed)).toContain("Log your weight");
    expect(checkInFailed.match(/We could not load this block/g)).toHaveLength(1);
  });

  it("is compact rows of the secondary surface, one box each with a 1 px border and a 16 px radius, not a quiet list (proposal B)", () => {
    const ok = <T,>(value: T) => ({ ok: true as const, value });
    const html = render(createElement(TodoList, { model: ok({ checkIn: ok(false), weight: ok({ due: true, last: null }) }) }));
    const rows = html.match(/<li class="[^"]*rounded-2xl[^"]*border border-gray\/25[^"]*bg-surface[^"]*"/g) ?? [];
    expect(rows).toHaveLength(2);
    expect(html).not.toContain("divide-y");
    expect(html).not.toContain("rounded-3xl");
    expect(html).not.toContain("border-t border-gray/25 text-gray");
    // The chip stays in each row: a state never relies on colour alone
    expect(plain(html)).toContain("Pending");
  });

  it("stacks the title and the chip of every row, so the height does not depend on the width of the font", () => {
    const ok = <T,>(value: T) => ({ ok: true as const, value });
    const html = render(createElement(TodoList, { model: ok({ checkIn: ok(false), weight: ok({ due: true, last: null }) }) }));
    const stacks = html.match(/<span class="flex flex-col items-start gap-1">/g) ?? [];
    expect(stacks).toHaveLength(2);
    expect(html).not.toContain("flex-wrap items-center gap-x-2.5");
  });

  for (const locale of ["en", "es"] as const) {
    it(`has an error state (${locale})`, () => {
      const html = render(createElement(TodoList, { model: { ok: false } }), locale);
      expect(html).toMatch(/<h2 id="todo-title"/);
      expect(plain(html)).toContain(locale === "es" ? "No pudimos cargar este bloque" : "We could not load this block");
    });
  }
});

describe("the grid of the Today page", () => {
  const html = render(createElement(TodayGrid, { today: "W", todo: "T", week: "K", keyData: "D" }));

  it("has one grid wrapper: one column, two from 768 px, twelve from 1180 px", () => {
    expect(html.match(/data-layout="today-grid"/g)).toHaveLength(1);
    for (const token of ["grid", "grid-cols-1", "md:grid-cols-2", "wide:grid-cols-12"]) expect(gridClass.split(" ")).toContain(token);
  });

  it("keeps the reading order in the DOM: workout, to do, week, key data", () => {
    expect([...html.matchAll(/data-area="(\w+)"/g)].map((match) => match[1])).toEqual(["today", "todo", "week", "key"]);
  });

  it("gives the workout 7 columns, the week and to do 5 and the data the full row", () => {
    expect(areaClass.today).toContain("wide:col-span-7");
    expect(areaClass.todo).toContain("wide:col-span-5");
    expect(areaClass.week).toContain("wide:col-span-5");
    expect(areaClass.key).toContain("wide:col-span-12");
    // Visual order equals DOM order: on a tablet the to do is on the left and the week on the right, both under the workout
    expect(areaClass.todo).toContain("md:col-start-1");
    expect(areaClass.week).toContain("md:col-start-2");
    // On a desktop the to do is above the week in the right column
    expect(areaClass.todo).toContain("wide:row-start-1");
    expect(areaClass.week).toContain("wide:row-start-2");
    for (const name of Object.values(areaClass)) expect(name).toContain("min-w-0");
  });

  it("uses no inline style", () => {
    expect(html).not.toContain("style=");
  });
});

describe("the week strip", () => {
  const days = (statuses: WeekModel["days"][number]["status"][]): WeekModel["days"] =>
    statuses.map((status, index) => ({ day: `2026-11-0${index + 2}`, name: `Day${index}`, narrow: "D", number: index + 2, isToday: index === 2, status, titles: status === "rest" ? [] : [`Title${index}`] }));
  const strip = (model: WeekModel, locale: "en" | "es" = "en") => render(createElement(WeekStrip, { model: { ok: true, value: model } }), locale);

  it("gives each day a word and a dot whose shape differs, a progressbar named by the sentence of the week, and no style attribute", () => {
    const html = strip({ hasProgram: true, programId: "p1", days: days(["done", "partial", "today", "missed", "pending", "rest", "rest"]) });
    const cells = [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => match[1]!);
    expect(cells).toHaveLength(7);
    for (const word of ["Done", "Partial", "Today", "Not done", "Pending", "Rest"]) expect(plain(html)).toContain(word);
    expect(html).toContain("border-dashed");
    expect(html.match(/aria-current="date"/g)).toHaveLength(1);
    // Done is the only filled dot, today a navy ring
    expect(html.match(/size-5 rounded-full bg-royal/g)).toHaveLength(1);
    expect(html).toContain("border-[3px] border-navy");
    expect(html).not.toMatch(/style=/);
    const bar = html.match(/<div role="progressbar"[^>]*>/)?.[0] ?? "";
    expect(bar).toContain('aria-valuemin="0"');
    expect(bar).toContain('aria-valuemax="5"');
    expect(bar).toContain('aria-valuenow="1"');
    expect(bar).toContain('aria-labelledby="week-subtitle"');
    expect(html).toContain('id="week-subtitle"');
    expect(html).toContain("w-1/5");
  });

  it("sits in a secondary card from 768 px and stays bare below it (ADR 0014 addendum of 2026-12-27)", () => {
    const html = strip({ hasProgram: true, programId: "p1", days: days(["done", "partial", "today", "missed", "pending", "rest", "rest"]) });
    const wrapper = html.match(/<div class="flex flex-col gap-3([^"]*)"><div role="progressbar"/)?.[1] ?? "";
    for (const token of ["md:rounded-3xl", "md:border", "md:border-gray/25", "md:bg-surface", "md:p-6"]) expect(wrapper.split(" ")).toContain(token);
    // Nothing of the card applies below 768 px: every class of it has the md prefix
    expect(wrapper.trim().split(/\s+/).every((name) => name.startsWith("md:"))).toBe(true);
  });

  it("fills the bar with a fixed class for each count and leaves it out when no day is planned", () => {
    const all = strip({ hasProgram: true, programId: "p1", days: days(["done", "done", "done", "done", "done", "done", "done"]) });
    expect(all).toContain("w-full");
    const none = strip({ hasProgram: true, programId: "p1", days: days(["rest", "rest", "rest", "rest", "rest", "rest", "rest"]) });
    expect(none).not.toContain("progressbar");
  });

  it("has an empty state with a link when there is no program, and says when it starts", () => {
    const empty = strip({ hasProgram: false, programId: null, days: [] });
    expect(empty).not.toContain("<ol");
    expect(empty).toContain('href="/app/programs"');
    expect(plain(strip({ hasProgram: false, programId: null, startsOn: "2026-11-09", days: [] }))).toContain("Starts on Nov 9, 2026");
  });

  it("says when the week has no workouts", () => {
    const html = strip({ hasProgram: true, programId: "p1", days: days(["rest", "rest", "rest", "rest", "rest", "rest", "rest"]) });
    expect(plain(html)).toContain("No training days this week");
    expect(plain(html)).toContain("This week has no workouts.");
  });

  it("has an error state", () => {
    const html = render(createElement(WeekStrip, { model: { ok: false } }));
    expect(html).toMatch(/<h2 id="week-title"/);
    expect(plain(html)).toContain("We could not load this block");
  });
});

describe("the key data", () => {
  const model = (over: Partial<KeyDataModel> = {}): KeyDataModel => ({
    weight: { ok: true, value: null },
    workout: { ok: true, value: null },
    checkIns: { ok: true, value: { count: 0, total: 7 } },
    ...over,
  });
  const key = (value: KeyDataModel, locale: "en" | "es" = "en") => render(createElement(KeyData, { model: value }), locale);

  it("is three cards up to 767 px and one card with hairlines from 768 px, with two columns when the weight is hidden (ADR 0014 addendum of 2026-12-27)", () => {
    const html = key(model());
    const list = html.match(/<ul class="([^"]*)"/)?.[1] ?? "";
    for (const token of ["md:overflow-hidden", "md:rounded-3xl", "md:border", "md:border-gray/25", "md:bg-surface", "md:gap-0", "sm:grid-cols-3"]) expect(list.split(" ")).toContain(token);
    const tiles = html.match(/<li class="([^"]*)"/g) ?? [];
    expect(tiles).toHaveLength(3);
    // Each tile is still its own card below 768 px and loses box, fill and three sides above it, so only a left hairline is left, none on the first
    for (const tile of tiles) for (const token of ["rounded-3xl", "border-gray/25", "bg-surface", "md:rounded-none", "md:border-y-0", "md:border-r-0", "md:bg-transparent", "md:first:border-l-0"]) expect(tile).toContain(token);
    const hidden = key(model({ weight: null }));
    expect(hidden.match(/<li class=/g)).toHaveLength(2);
    expect(hidden).toContain("sm:grid-cols-2");
    expect(hidden).not.toContain("sm:grid-cols-3");
  });

  for (const locale of ["en", "es"] as const) {
    it(`gives each empty tile a name and a next step (${locale})`, () => {
      const html = key(model(), locale);
      expect(html).toMatch(/<section aria-labelledby="key-title"/);
      expect(html.match(/<h2 /g)).toHaveLength(1);
      expect(html.match(/<dt /g)).toHaveLength(3);
      for (const href of ["/app/check-in", "/app/programs"]) expect(html).toContain(`href="${href}"`);
    });
  }

  it("draws two tiles and no word about the weight when it is hidden", () => {
    for (const locale of ["en", "es"] as const) {
      const html = key(model({ weight: null }), locale);
      expect(html.match(/<dt /g)).toHaveLength(2);
      expect(html).toContain("sm:grid-cols-2");
      expect(plain(html)).not.toMatch(/Weight|Peso|weight|peso/);
    }
  });

  it("shows the weight as a value and a date only: no chart, no arrow", () => {
    const html = key(model({ weight: { ok: true, value: { value: "78.4 kg", day: "Nov 5, 2026", ago: 6 } } }));
    expect(plain(html)).toContain("78.4 kg");
    expect(plain(html)).toContain("Nov 5, 2026, 6 days ago");
    expect(html).not.toContain('role="img"');
    expect(html).not.toMatch(/[↑↓▲▼]/);
    expect(html).toContain('href="/app/progress"');
  });

  it("fails one tile at a time", () => {
    const html = key(model({ workout: { ok: false } }));
    expect(html.match(/We could not load this block/g)).toHaveLength(1);
    expect(html.match(/<dt /g)).toHaveLength(3);
    expect(html.match(/href="\/app"/g)).toHaveLength(1);
  });
});

describe("sources of the dashboard", () => {
  const root = join(import.meta.dirname, "..", "..");
  const files = [
    ...readdirSync(import.meta.dirname).filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".test.ts")).map((name) => join(import.meta.dirname, name)),
    ...readdirSync(join(root, "components", "progress")).map((name) => join(root, "components", "progress", name)),
    join(root, "app", "[locale]", "app", "page.tsx"),
    join(root, "app", "[locale]", "app", "progress", "page.tsx"),
    join(root, "app", "[locale]", "app", "layout.tsx"),
    join(root, "components", "app-shell.tsx"),
    join(root, "components", "app-nav.tsx"),
    join(root, "lib", "dashboard-data.ts"),
  ];

  it("reads the files it is checking", () => {
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) expect(readFileSync(file, "utf8").length).toBeGreaterThan(0);
  });

  it("has no style attribute, the CSP allows none", () => {
    for (const file of files) expect(readFileSync(file, "utf8"), file).not.toMatch(/\bstyle=/);
  });

  it("hard codes no number with a unit and none of the example values of the design", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      expect(source, file).not.toMatch(/\b\d+([.,]\d+)?\s?(kg|lb|reps?|series)\b/i);
      expect(source, file).not.toMatch(/Sentadilla|Press de banca|Remo con barra|Fuerza A|Chuy|87,5|Squat|Bench/);
    }
  });

  it("keeps the service key and the console out of the dashboard", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/service[_-]?role|SERVICE_ROLE|console\./);
      expect(source, file).not.toMatch(/\.rpc\(/);
      // Server components, apart from the navigation, which reads the path
      if (!file.endsWith("app-nav.tsx")) expect(source, file).not.toContain("use client");
    }
  });

  it("gives every form an action or a method", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const form of source.matchAll(/<form\b[^>]*>/g)) expect(form[0], file).toMatch(/\saction=|\smethod=/);
    }
  });

  it("loads no external font and no motion: the app uses next/font and stays still", () => {
    for (const file of files) expect(readFileSync(file, "utf8"), file).not.toMatch(/fonts\.googleapis|fonts\.gstatic|@keyframes|animate-|motion\./);
  });
});

describe("messages of the dashboard and the shell", () => {
  const keys = (tree: Record<string, unknown>, prefix = ""): string[] =>
    Object.entries(tree).flatMap(([key, value]) => (typeof value === "string" ? [`${prefix}${key}`] : keys(value as Record<string, unknown>, `${prefix}${key}.`)));

  it("have the same keys in Spanish and English", () => {
    for (const namespace of ["Dashboard", "AppShell", "Progress"] as const) {
      expect(keys(es[namespace]).sort()).toEqual(keys(en[namespace]).sort());
      expect(keys(en[namespace]).length).toBeGreaterThan(5);
    }
  });

  it("use no dash as punctuation and no exclamation mark", () => {
    const values = (tree: Record<string, unknown>): string[] => Object.values(tree).flatMap((value) => (typeof value === "string" ? [value] : values(value as Record<string, unknown>)));
    for (const text of [...values(es.Dashboard), ...values(en.Dashboard), ...values(es.AppShell), ...values(en.AppShell), ...values(es.Progress), ...values(en.Progress)]) {
      expect(text).not.toMatch(/ [-–—] |!|¡/);
    }
  });

  it("have no leftover key of the old layout", () => {
    for (const messages of [en, es]) {
      for (const gone of ["greeting", "greetingAnonymous", "weekOfProgram", "maxes", "progress", "checkIn"]) expect(Object.keys(messages.Dashboard)).not.toContain(gone);
    }
  });
});
