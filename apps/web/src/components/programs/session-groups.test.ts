import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));
vi.mock("@/app/actions/workouts", () => ({ startPlannedWorkoutAction: () => undefined, discardWorkoutAction: () => undefined }));

import { groupHeading, restAfterText, restText } from "@/lib/group-text";
import { SessionBlocks } from "./session-view";
import { BlockRow } from "./program-view";
import type { SessionBlockModel } from "./types";

// Groups of exercises done back to back in the session page (issue 146): the frame with the letter, the name, the rounds and the one rest
// after each round, each exercise with its number, plain lines left alone. Everything is made up.

const render = (element: ReactElement, locale: "en" | "es" = "en") =>
  renderToString(createElement(NextIntlClientProvider, { locale, messages: locale === "es" ? es : en, timeZone: "UTC", onError: (error: Error) => { throw error; }, children: element }));
const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

const lift = (id: string, name: string, group: { label: string; position: number; rounds: number; restSeconds: number | null } | null = null): SessionBlockModel["lines"][number] => ({
  kind: "lift",
  id,
  name,
  amount: "3 × 10",
  detail: "",
  support: "",
  cue: null,
  group,
});
const g = (label: string, position: number, rounds = 3, restSeconds: number | null = 90) => ({ label, position, rounds, restSeconds });
const blockOf = (lines: SessionBlockModel["lines"]): SessionBlockModel[] => [{ id: "b1", number: 1, label: "Accessories", minutes: null, lines }];
const draw = (lines: SessionBlockModel["lines"], locale: "en" | "es" = "en") => render(createElement(SessionBlocks, { programId: "p1", blocks: { ok: true, value: blockOf(lines) } }), locale);

describe("the words of a group", () => {
  const t = (key: string, values?: Record<string, string | number>) => `${key}${values ? JSON.stringify(values) : ""}`;
  it("says the name and letter, the rounds and the rest, with commas", () => {
    expect(groupHeading(t, { label: "A", name: "biset", rounds: 3, restSeconds: 90 })).toBe('kind.biset A, rounds{"count":3}, rest{"seconds":90}');
  });
  it("leaves the rest out when the plan gave none and says no rest for 0", () => {
    expect(groupHeading(t, { label: "B", name: "triset", rounds: 2, restSeconds: null })).toBe('kind.triset B, rounds{"count":2}');
    expect(groupHeading(t, { label: "C", name: "circuit", rounds: 4, restSeconds: 0 })).toBe('kind.circuit C, rounds{"count":4}, noRest');
    expect(restText(t, null)).toBeNull();
    expect(restAfterText(t, null)).toBeNull();
    expect(restAfterText(t, 0)).toBe("noRestAfter");
    expect(restAfterText(t, 60)).toBe('restAfter{"seconds":60}');
  });
});

describe("the session page with groups", () => {
  it("draws a biserie as one frame: name, letter, rounds, rest, and each exercise with its number", () => {
    const html = draw([lift("l0", "Warm lift"), lift("l1", "Dumbbell row", g("A", 1)), lift("l2", "Push-up", g("A", 2)), lift("l3", "Cool lift")]);
    const text = plain(html);
    expect(text).toContain("Superset A, 3 rounds, rest 90 s");
    expect(html.match(/aria-label="Superset A, 3 rounds, rest 90 s"/g)).toHaveLength(1);
    expect(text).toContain("A1");
    expect(text).toContain("A2");
    expect(text).toContain("Exercise 1 of group A");
    expect(text).toContain("One set of each exercise in order, then the rest.");
    // The exercises of the group are inside the frame, in order, and the plain lines are outside
    const frame = html.slice(html.indexOf('aria-label="Superset A'));
    expect(frame.indexOf("Dumbbell row")).toBeLessThan(frame.indexOf("Push-up"));
    expect(html.indexOf("Warm lift")).toBeLessThan(html.indexOf('aria-label="Superset A'));
    expect(html.indexOf("Cool lift")).toBeGreaterThan(html.indexOf("Push-up"));
    expect(html.slice(html.indexOf("Warm lift") - 400, html.indexOf("Warm lift"))).not.toContain("Exercise 1 of group");
  });

  it("names a triserie and a circuit by their size", () => {
    const text = plain(draw([lift("a", "One", g("A", 1, 2, null)), lift("b", "Two", g("A", 2, 2, null)), lift("c", "Three", g("A", 3, 2, null)), lift("d", "Four", g("B", 1, 4, 30)), lift("e", "Five", g("B", 2, 4, 30)), lift("f", "Six", g("B", 3, 4, 30)), lift("h", "Seven", g("B", 4, 4, 30))]));
    expect(text).toContain("Triset A, 2 rounds");
    expect(text).not.toContain("Triset A, 2 rounds, rest");
    expect(text).toContain("Circuit B, 4 rounds, rest 30 s");
  });

  it("says no rest for a rest of 0 and nothing for a rest that was not given", () => {
    expect(plain(draw([lift("a", "One", g("A", 1, 2, 0)), lift("b", "Two", g("A", 2, 2, 0))]))).toContain("Superset A, 2 rounds, no rest");
  });

  it("speaks Spanish with the same shape", () => {
    const text = plain(draw([lift("a", "Remo", g("A", 1)), lift("b", "Flexiones", g("A", 2))], "es"));
    expect(text).toContain("Biserie A, 3 rondas, descanso 90 s");
    expect(text).toContain("Ejercicio 2 del grupo A");
    expect(plain(draw([lift("a", "x", g("A", 1, 1)), lift("b", "y", g("A", 2, 1))], "es"))).toContain("1 ronda");
  });

  it("draws free text lines of a group inside it, with their number", () => {
    const html = draw([
      { kind: "note", id: "n1", note: "text", name: "Easy bike", text: "2 min", group: g("B", 1, 2, 60) },
      { kind: "note", id: "n2", note: "mobility", name: "Ankle mobility", text: "1 min", group: g("B", 2, 2, 60) },
    ]);
    const text = plain(html);
    expect(text).toContain("Superset B, 2 rounds, rest 60 s");
    expect(text).toContain("B1");
    expect(text).toContain("B2");
    expect(text).toContain("Easy bike");
  });

  it("leaves a block with no groups exactly as it was: no frame, no number", () => {
    const html = draw([lift("a", "Squat"), lift("b", "Row")]);
    expect(html).not.toContain("rounded-3xl bg-tint");
    expect(plain(html)).not.toContain("group");
    expect(html).not.toContain('aria-label="Superset');
  });

  it("does not hide a line that lost its partner: a group of one is a plain line", () => {
    const text = plain(draw([lift("a", "Lonely", g("A", 1)), lift("b", "Squat")]));
    expect(text).toContain("Lonely");
    expect(text).not.toContain("Superset");
  });

  it("keeps the text of a hostile name as text, and puts no inline style", () => {
    const html = draw([lift("a", "<script>alert(1)</script>", g("A", 1)), lift("b", "Row", g("A", 2))]);
    expect(html).not.toContain("<script>alert");
    expect(html).not.toMatch(/\sstyle=/);
  });
});

describe("the program page row of a block", () => {
  it("adds the number of groups to the summary of the block", () => {
    const block = { id: "b", number: 1, label: "Accessories", minutes: null, exercises: 4, notes: 0, groups: 2 };
    const html = render(createElement("ul", null, createElement(BlockRow, { block })));
    expect(plain(html)).toContain("4 exercises and 2 groups done back to back");
    expect(plain(render(createElement("ul", null, createElement(BlockRow, { block: { ...block, groups: 0 } }))))).not.toContain("groups");
    expect(plain(render(createElement("ul", null, createElement(BlockRow, { block: { ...block, groups: 1 } }), ), "es"))).toContain("1 grupo de ejercicios seguidos");
  });
});
