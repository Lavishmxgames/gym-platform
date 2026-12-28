import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));
vi.mock("@/app/actions/workouts", () => ({ startPlannedWorkoutAction: () => undefined, discardWorkoutAction: () => undefined }));
vi.mock("@/app/actions/programs", () => ({ deleteProgramAction: () => undefined }));

import { ProgramAbout } from "./program-about";
import { ProgramList } from "./program-list";
import { DayDetail, DayStrip, WeekContext, WeekPicker } from "./program-view";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { RoutinesNav } from "./routines-nav";
import { SessionBlocks, StartPanel } from "./session-view";
import type { ListProgram, ProgramListModel, SessionBlockModel, StartModel, WeekModel } from "./types";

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
const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const filled = (html: string) => [...html.matchAll(/<(?:a|button)\b[^>]*\bbg-(?:accent|primary)\b[^>]*>[\s\S]*?<\/(?:a|button)>/g)].length;

const program = (id: string, status: ListProgram["status"], extra: Partial<ListProgram> = {}): ListProgram => ({ id, name: `Name ${id}`, status, weeks: 4, startsOn: null, endsOn: null, createdOn: "2026-11-04", ...extra });
const active = program("a1", "active", { startsOn: "2026-10-26" });
const model = (over: Partial<ProgramListModel> = {}): ProgramListModel => ({
  active: { program: active, week: { kind: "week", week: 3, position: 3, total: 4, fromStart: true }, progress: { ok: true, value: { done: 9, total: 16, next: { id: "w1", title: "Strength B", day: "2026-11-11", when: "today" } } } },
  drafts: [program("d1", "draft"), program("d2", "draft")],
  finished: [program("f1", "finished", { endsOn: "2026-10-12" }), program("f2", "finished")],
  ...over,
});
const list = (value: ProgramListModel | null, locale: "en" | "es" = "en") => render(createElement(ProgramList, { model: value ? { ok: true, value } : { ok: false } }), locale);

describe("the program list", () => {
  it("opens with the active program as the one primary card: name, week, workouts done, next workout and the link", () => {
    const html = list(model());
    expect(html.match(/<div class="on-dark[^"]*bg-navy/g)).toHaveLength(1);
    const text = plain(html);
    expect(text).toContain("Name a1");
    expect(text).toContain("Week 3 of 4");
    expect(text).toContain("9 of 16 workouts done");
    expect(text).toContain("Next: Strength B, today");
    expect(html).toMatch(/<a href="\/app\/programs\/a1"[^>]*>[\s\S]*?Open routine/);
    expect(html.indexOf("Name a1")).toBeLessThan(html.indexOf("Name d1"));
  });

  it("lists drafts as quiet rows with the Draft chip, the weeks and the creation day", () => {
    const html = list(model());
    expect(html).toMatch(/<h2[^>]*>Drafts<\/h2>/);
    expect(html.match(/data-state="draft"/g)).toHaveLength(2);
    expect(plain(html)).toContain("4 weeks, created on Nov 4");
    expect(html).toMatch(/<a href="\/app\/programs\/d1"/);
  });

  it("folds the finished programs away: a native details, closed, with the count in its summary", () => {
    const html = list(model());
    const details = html.match(/<details[^>]*>/)?.[0] ?? "";
    expect(details).not.toMatch(/\sopen/);
    expect(html).toMatch(/<summary[^>]*>[\s\S]*Finished \(2\)[\s\S]*<\/summary>/);
    expect(plain(html)).toContain("4 weeks, finished on Oct 12");
    // The rows are inside the details, after the summary, and there is no script
    expect(html.indexOf("</summary>")).toBeLessThan(html.indexOf("Name f1"));
    expect(html).not.toContain("<script");
  });

  it("says in Spanish what each part is, with the words of the board", () => {
    const text = plain(list(model(), "es"));
    expect(text).toContain("Semana 3 de 4");
    expect(text).toContain("Borradores");
    expect(text).toContain("Terminadas (2)");
  });

  it("tells there is no active program, and says what to do when there are drafts", () => {
    expect(plain(list(model({ active: null })))).toContain("Open one of your drafts");
    expect(plain(list(model({ active: null, drafts: [] })))).toContain("Create one or import");
  });

  it("has an empty state for no program at all, with no list and no empty details", () => {
    const html = list({ active: null, drafts: [], finished: [] });
    expect(plain(html)).toContain("You have no routines yet");
    expect(html).not.toContain("<details");
    expect(html).toMatch(/href="\/app\/programs\/import"/);
    expect(filled(html)).toBe(0);
  });

  it("turns a failed list into an error state with a retry link, never into the empty state", () => {
    const html = list(null);
    // Its heading is not the h1 of the page again
    expect(html).toMatch(/<h2[^>]*>Your routines<\/h2>/);
    expect(plain(html)).toContain("We could not load your routines");
    expect(plain(html)).not.toContain("You have no routines yet");
    expect(html).toMatch(/<a href="\/app\/programs"[^>]*>[\s\S]*Try again/);
  });

  it("keeps the card and says the progress could not load, when only that block fails", () => {
    const html = list(model({ active: { ...model().active!, progress: { ok: false } } }));
    expect(plain(html)).toContain("Name a1");
    expect(plain(html)).toContain("We could not load the finished workouts");
    expect(plain(html)).not.toContain("workouts done");
  });

  it("says what is left when nothing is, and when the program has nothing to log", () => {
    const base = model().active!;
    expect(plain(list(model({ active: { ...base, progress: { ok: true, value: { done: 16, total: 16, next: null } } } })))).toContain("No workouts left to do");
    expect(plain(list(model({ active: { ...base, progress: { ok: true, value: { done: 0, total: 0, next: null } } } })))).toContain("no workouts to log yet");
  });

  it("has no filled button of its own, the one of the screen is New program in the header", () => {
    expect(filled(list(model()))).toBe(0);
  });
});

describe("the Routines sub navigation", () => {
  it("lists My routines, Exercises and History in that order, the current one marked", () => {
    for (const [current, locale, labels] of [
      ["programs", "en", ["My routines", "Exercises", "History"]],
      ["exercises", "es", ["Mis rutinas", "Ejercicios", "Historial"]],
      ["history", "es", ["Mis rutinas", "Ejercicios", "Historial"]],
    ] as const) {
      const html = render(createElement(RoutinesNav, { current }), locale);
      expect(html.match(/<a /g)).toHaveLength(3);
      expect(html.match(/aria-current="page"/g)).toHaveLength(1);
      const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
      expect(hrefs).toEqual(["/app/programs", "/app/programs/exercises", "/app/programs/history"]);
      expect(plain(html).replace(/\s+/g, " ").trim()).toBe(labels.join(" "));
      const index = ["programs", "exercises", "history"].indexOf(current);
      expect(html).toMatch(new RegExp(`aria-current="page"[^>]*>${labels[index]}<`));
    }
  });

  it("the control itself lists the options it gets, the current one marked, with no dead link", () => {
    const html = render(createElement(SegmentedControl, { label: "Sections", options: [{ href: "/app/programs", label: "Routines", current: true }, { href: "/app/history", label: "History", current: false }] }));
    expect(html).toMatch(/<nav aria-label="Sections"/);
    expect(html.match(/<a /g)).toHaveLength(2);
    expect(html).toMatch(/<a href="\/app\/programs" aria-current="page"/);
    expect(html.match(/aria-current/g)).toHaveLength(1);
  });
});

const week = (over: Partial<WeekModel> = {}): WeekModel => ({
  number: 3,
  days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
    weekday,
    day: `2026-11-${String(8 + weekday).padStart(2, "0")}`,
    name: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][weekday - 1]!,
    narrow: "MTWTFSS"[weekday - 1]!,
    number: 8 + weekday,
    status: weekday === 1 ? ("done" as const) : weekday === 3 ? ("today" as const) : weekday === 5 ? ("pending" as const) : weekday === 2 ? ("missed" as const) : ("rest" as const),
    titles: weekday === 3 ? ["Strength B"] : [],
    selected: weekday === 3,
  })),
  selected: {
    name: "Wednesday, November 11, 2026",
    isToday: true,
    sessions: [{ id: "w1", title: "Strength B", canLog: true, state: "pending", blocks: [{ id: "b1", number: 1, label: "Warm up", minutes: 10, exercises: 0, notes: 2 }, { id: "b2", number: 2, label: "Main", minutes: null, exercises: 3, notes: 0 }] }],
  },
  range: { from: "2026-11-09", to: "2026-11-15" },
  context: { phase: { ok: true, value: { name: "Base", first: 1, last: 4 } }, label: "Heavy week", notes: "Sleep well", runKm: 12, coreLevel: 4 },
  sessionsInWeek: 4,
  ...over,
});

describe("the program page blocks", () => {
  it("picks a week with a link, marks the selected one and says which is the current one in words", () => {
    const html = render(createElement(WeekPicker, { programId: "p1", weeks: [1, 2, 3, 4].map((number) => ({ number, start: `2026-10-${26 + 7 * (number - 1) > 31 ? 1 : 26}`, current: number === 3 })), selected: 3 }));
    expect(html.match(/<a href="\/app\/programs\/p1\?week=\d"/g)).toHaveLength(4);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(plain(html)).toContain("current");
    // The accessible name contains the visible words: "current" for the current week, the date for a dated one
    expect(html).toContain('aria-label="Week 3, current"');
    expect(html).toMatch(/aria-label="Week 1, from Oct 26"/);
  });

  it("draws the seven days as links with the week and the day in the address, each with a word and an icon", () => {
    const html = render(createElement(DayStrip, { programId: "p1", week: 3, model: { ok: true, value: week() } }));
    expect(html.match(/<a href="\/app\/programs\/p1\?week=3&amp;day=\d"/g)).toHaveLength(7);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Wednesday 11, Today, Strength B"');
    expect(html.match(/<svg/g)?.length).toBeGreaterThanOrEqual(7);
    expect(plain(html)).toContain("Not done");
  });

  it("shows one day: its sessions with numbered blocks and a link that opens the session, and no start button", () => {
    const html = render(createElement(DayDetail, { programId: "p1", model: { ok: true, value: week() } }));
    expect(plain(html)).toContain("Wednesday, November 11, 2026");
    expect(html).toMatch(/<a href="\/app\/programs\/p1\/sessions\/w1"/);
    expect(plain(html)).toContain("2 free notes");
    expect(plain(html)).toContain("3 exercises");
    expect(html).not.toContain("<form");
    expect(filled(html)).toBe(0);
  });

  it("says a day with no session is free", () => {
    const html = render(createElement(DayDetail, { programId: "p1", model: { ok: true, value: week({ selected: { name: "Tuesday", isToday: false, sessions: [] } }) } }));
    expect(plain(html)).toContain("This day is free");
  });

  it("shows the context of the week and leaves out what does not exist", () => {
    const text = plain(render(createElement(WeekContext, { programId: "p1", model: { ok: true, value: week() } })));
    for (const part of ["Heavy week", "Sleep well", "Base", "12 km", "Level 4 of 10"]) expect(text).toContain(part);
    const bare = render(createElement(WeekContext, { programId: "p1", model: { ok: true, value: week({ context: { phase: { ok: true, value: null }, label: null, notes: null, runKm: null, coreLevel: null } }) } }));
    expect(bare).toBe("");
  });

  it("says the phase could not load without dropping the rest of the context", () => {
    const html = render(createElement(WeekContext, { programId: "p1", model: { ok: true, value: week({ context: { ...week().context, phase: { ok: false } } }) } }));
    expect(plain(html)).toContain("We could not load the phase");
    expect(plain(html)).toContain("Sleep well");
  });

  it("turns a failed week into one error state with a retry link", () => {
    const html = render(createElement(DayDetail, { programId: "p1", model: { ok: false } }));
    expect(plain(html)).toContain("We could not load this week");
    expect(html).toMatch(/<a href="\/app\/programs\/p1"[^>]*>[\s\S]*Try again/);
    expect(render(createElement(DayStrip, { programId: "p1", week: 3, model: { ok: false } }))).toBe("");
  });

  it("keeps Remove behind a confirmation that names the program and says what is kept, in a details with no script", () => {
    const html = render(createElement(ProgramAbout, { programId: "p1", name: "Base", status: "draft", weeks: 4, sessionsInWeek: 4, startsOn: null, endsOn: null }));
    expect(html).toMatch(/<details[^>]*>[\s\S]*<form[^>]*>[\s\S]*name="programId" value="p1"/);
    expect(plain(html)).toContain("Yes, remove Base");
    expect(plain(html)).toContain("Your logged workouts are kept");
    expect(html).toContain('<span class="sr-only">Remove the routine Base</span>');
    expect(filled(html)).toBe(0);
  });
});

const blocks: SessionBlockModel[] = [
  {
    id: "b1",
    number: 1,
    label: "Warm up",
    minutes: null,
    lines: [
      { kind: "note", id: "n1", note: "text", name: "Bike", text: "Easy bike for 5 minutes" },
      { kind: "note", id: "n2", note: "mobility", name: "Hips", text: "Hip mobility" },
    ],
  },
  {
    id: "b2",
    number: 2,
    label: "Main",
    minutes: null,
    lines: [
      { kind: "lift", id: "l1", name: "Romanian deadlift", amount: "3 × 6", detail: "90 kg", support: "Bar · rest 120 s", cue: "Hips back" },
      { kind: "lift", id: "l2", name: "Plank", amount: "", detail: "40 s", support: "", cue: null },
    ],
  },
];

describe("the session blocks", () => {
  const html = render(createElement(SessionBlocks, { programId: "p1", blocks: { ok: true, value: blocks } }));

  it("numbers the blocks, each in its own card, under one h2 each", () => {
    expect(html.match(/<h2\b/g)).toHaveLength(2);
    expect(html.match(/rounded-3xl border border-gray\/25 bg-surface/g)).toHaveLength(2);
    expect(plain(html)).toContain("Block 1: Warm up");
    expect(plain(html)).toContain("Block 2: Main");
  });

  it("gives a lift the prescription as the big number and the load, equipment, rest and cue as support text", () => {
    expect(html).toMatch(/font-display text-figure[^"]*">3 × 6<\/p>/);
    const text = plain(html);
    for (const part of ["Romanian deadlift", "90 kg", "Bar · rest 120 s", "Hips back"]) expect(text).toContain(part);
  });

  it("draws a free text line apart: light blue fill, an icon, its kind in words and no number", () => {
    const notes = [...html.matchAll(/<div class="my-1 flex[^"]*bg-tint[^"]*">([\s\S]*?)<\/div><\/div>/g)];
    expect(notes).toHaveLength(2);
    for (const note of notes) {
      expect(note[1]).toMatch(/<svg[^>]*aria-hidden|aria-hidden="true"[^>]*><svg/);
      expect(note[1]).not.toContain("text-figure");
    }
    expect(plain(html)).toContain("Free text");
    expect(plain(html)).toContain("Mobility");
  });

  it("has no button and no form: reading only", () => {
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<form");
  });

  it("says a block with no lines is empty, and a failed read is an error state with a retry link", () => {
    expect(plain(render(createElement(SessionBlocks, { programId: "p1", blocks: { ok: true, value: [{ id: "b", number: 1, label: "X", minutes: null, lines: [] }] } })))).toContain("No lines");
    const failed = render(createElement(SessionBlocks, { programId: "p1", blocks: { ok: false } }));
    expect(plain(failed)).toContain("We could not load the blocks");
    expect(failed).toMatch(/<a href="\/app\/programs\/p1"[^>]*>[\s\S]*Try again/);
  });
});

describe("the start panel", () => {
  const base: StartModel = { workoutId: "w1", programId: "p1", title: "Strength B", action: { kind: "start" }, open: null, finishedLogId: null, past: null };
  const open = { id: "log1", title: "Strength A", today: true, backdated: false, day: "Nov 9, 2026", time: "6:42 PM", started: 2, total: 6, sets: 5 };
  const panel = (over: Partial<StartModel>, locale: "en" | "es" = "en") => render(createElement(StartPanel, { programId: "p1", model: { ok: true, value: { ...base, ...over } } }), locale);

  it("with nothing open offers Start, posting the session and the program, and nothing else filled", () => {
    const html = panel({});
    expect(plain(html)).toContain("Start workout");
    expect(html).toMatch(/<form[^>]*>[\s\S]*name="workoutId" value="w1"[\s\S]*name="programId" value="p1"/);
    expect(filled(html)).toBe(1);
    expect(plain(html)).not.toContain("Continue");
  });

  it("with this workout open offers Continue as a link to the log, says how far it is and has no Start", () => {
    const html = panel({ action: { kind: "continue" }, open: { ...open, title: "Strength B" } });
    expect(html).toMatch(/<a href="\/app\/log\/log1"[^>]*bg-accent/);
    expect(plain(html)).toContain("You have this workout open");
    expect(plain(html)).toContain("sets logged in 2 of 6 exercises");
    expect(plain(html)).not.toContain("Start workout");
    expect(filled(html)).toBe(1);
    expect(html).toMatch(/<section class="on-dark/);
  });

  it("with another workout open says so plainly and offers Continue for that one, never Start", () => {
    const html = panel({ action: { kind: "other" }, open });
    expect(plain(html)).toContain("Another workout is open");
    expect(plain(html)).toContain("Strength A, which you opened on Nov 9, 2026 at 6:42 PM. Finish it before starting Strength B");
    expect(html).toMatch(/<a href="\/app\/log\/log1"[^>]*>[\s\S]*Continue Strength A/);
    expect(plain(html)).not.toContain("Start workout");
    expect(html.match(/<form\b/g)).toHaveLength(1);
    expect(html).toContain('name="workoutLogId" value="log1"');
    expect(html).toContain('name="confirm" value="yes"');
    expect(html).not.toContain('name="workoutId"');
    expect(filled(html)).toBe(1);
  });

  it("in every state never has two filled buttons, and the words exist in Spanish", () => {
    for (const locale of ["en", "es"] as const) {
      for (const state of [{}, { action: { kind: "continue" as const }, open }, { action: { kind: "other" as const }, open }, { action: { kind: "finished" as const }, finishedLogId: "log2" }, { action: { kind: "none" as const } }]) {
        expect(filled(panel(state, locale))).toBeLessThanOrEqual(1);
      }
    }
    expect(plain(panel({}, "es"))).toContain("Empezar entrenamiento");
    expect(plain(panel({ action: { kind: "other" }, open }, "es"))).toContain("Hay otro entrenamiento abierto");
  });

  it("shows a finished session with a link to its log and a session that cannot be logged with a plain note", () => {
    const finished = panel({ action: { kind: "finished" }, finishedLogId: "log2" });
    expect(finished).toMatch(/<a href="\/app\/log\/log2"/);
    expect(filled(finished)).toBe(0);
    expect(plain(panel({ action: { kind: "none" } }))).toContain("not logged here");
  });

  it("offers Discard only when a workout is open: not when ready, finished or not logged", () => {
    expect(plain(panel({})).toLowerCase()).not.toContain("discard");
    expect(plain(panel({ action: { kind: "finished" }, finishedLogId: "log2" })).toLowerCase()).not.toContain("discard");
    for (const state of [{ action: { kind: "continue" as const }, open }, { action: { kind: "other" as const }, open }]) {
      const html = panel(state);
      expect(plain(html)).toContain("Discard this log");
      expect(filled(html)).toBe(1);
    }
  });

  const past = {
    planned: { day: "2026-11-23", text: "Monday Nov 23", short: "Nov 23" },
    today: { day: "2026-11-28", text: "Saturday Nov 28", short: "Nov 28" },
    min: "2026-11-02",
    minText: "November 2",
    maxText: "November 28",
  };

  it("asks which day a past session was done, with the planned day chosen and a button that names it (issue 325)", () => {
    const html = panel({ past });
    const text = plain(html);
    for (const part of ["Not logged", "Log this session", "Which day did you do it?", "The planned day: Monday Nov 23", "Today: Saturday Nov 28", "Another day", "Date, from November 2 to November 28", "It cannot be changed once the workout is finished."]) {
      expect(text).toContain(part);
    }
    // Before the page is interactive the button names no day (past-session-start.test.ts covers the rest)
    expect(html).toMatch(/<button[^>]*>Start log<\/button>/);
    expect(text).toContain("The loads on this view use your current 1RM. The log uses the one of the date you choose.");
    expect(text).not.toContain("Start workout");
    const radios = [...html.matchAll(/<input[^>]*type="radio"[^>]*>/g)].map((match) => match[0]);
    expect(radios.map((radio) => radio.match(/value="([^"]*)"/)?.[1])).toEqual(["2026-11-23", "2026-11-28", "other"]);
    expect(radios.map((radio) => /\schecked=""/.test(radio))).toEqual([true, false, false]);
    for (const radio of radios) expect(radio).toContain('name="day"');
    const date = html.match(/<input[^>]*type="date"[^>]*>/)?.[0] ?? "";
    expect(date).toContain('name="otherDay"');
    expect(date).toContain('min="2026-11-02"');
    expect(date).toContain('max="2026-11-28"');
    expect(date).not.toContain("required");
    expect(html).toMatch(/<fieldset[^>]*>[\s\S]*<legend[^>]*>Which day did you do it\?<\/legend>/);
    expect(html).toContain('name="workoutId" value="w1"');
    expect(html).toContain('name="programId" value="p1"');
    expect(html).toMatch(/<button[^>]*type="submit"/);
    expect(filled(html)).toBe(1);
  });

  it("says the question and the note in Spanish, with the words of the design", () => {
    const text = plain(panel({ past }, "es"));
    for (const part of ["Sin registrar", "Registrar esta sesión", "¿Qué día la hiciste?", "Otro día", "Tu historial y tu último peso usan esta fecha. Una vez terminado no se puede cambiar."]) expect(text).toContain(part);
    expect(text).toContain("Empezar registro");
    expect(text).toContain("Las cargas de esta vista usan tu 1RM actual. El registro usa el de la fecha que elijas.");
  });

  it("never offers the choice while a workout is open or the session is done", () => {
    for (const state of [{ action: { kind: "continue" as const }, open }, { action: { kind: "other" as const }, open }, { action: { kind: "finished" as const } }]) {
      expect(panel({ ...state, past })).not.toContain('name="day"');
    }
  });

  it("names the day of the log of an open past session, not when it was opened", () => {
    const backdated = { ...open, today: false, backdated: true };
    expect(plain(panel({ action: { kind: "continue" }, open: backdated }))).toContain("This is the log for Nov 9, 2026.");
    expect(plain(panel({ action: { kind: "other" }, open: backdated }))).toContain("Strength A, logged for Nov 9, 2026. Finish it before you start Strength B");
    expect(plain(panel({ action: { kind: "other" }, open: { ...backdated, title: null } }, "es"))).toContain("Un entrenamiento libre, con registro del Nov 9, 2026.");
  });

  it("turns a failed read into an error state with no start button, because another workout may be open", () => {
    const html = render(createElement(StartPanel, { programId: "p1", model: { ok: false } }));
    expect(plain(html)).toContain("We could not check whether you have an open workout");
    expect(html).not.toContain("<form");
    expect(filled(html)).toBe(0);
  });
});
