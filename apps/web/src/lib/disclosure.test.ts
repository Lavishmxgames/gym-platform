import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { attachDisclosure, focusLeft, openHashTarget } from "./disclosure";

// A document made of nothing but listeners, and a `details` made of nothing but an open flag: the behaviour is plain logic
function setup(open = true) {
  const listeners = new Map<string, Set<(event: never) => void>>();
  const doc = {
    addEventListener: (type: string, handler: (event: never) => void) => (listeners.get(type) ?? listeners.set(type, new Set()).get(type)!).add(handler),
    removeEventListener: (type: string, handler: (event: never) => void) => listeners.get(type)?.delete(handler),
  };
  const inside = {};
  const outside = {};
  const state = { focused: 0 };
  const details = { open, contains: (node: unknown) => node === inside };
  const summary = { focus: () => state.focused++ };
  const stop = attachDisclosure({ details, summary }, doc as never);
  const fire = (type: string, event: object) => listeners.get(type)?.forEach((handler) => handler(event as never));
  return { details, state, inside, outside, stop, fire, listeners };
}

describe("the disclosure of the account menu", () => {
  it("closes on Escape and returns the focus to the trigger", () => {
    const { details, state, fire } = setup();
    fire("keydown", { key: "Escape" });
    expect(details.open).toBe(false);
    expect(state.focused).toBe(1);
  });

  it("ignores Escape while it is closed, so the focus is not stolen from the page", () => {
    const { state, fire } = setup(false);
    fire("keydown", { key: "Escape" });
    expect(state.focused).toBe(0);
  });

  it("ignores other keys", () => {
    const { details, state, fire } = setup();
    fire("keydown", { key: "Tab" });
    fire("keydown", { key: "Enter" });
    expect(details.open).toBe(true);
    expect(state.focused).toBe(0);
  });

  it("closes on a press outside, and stays open on a press inside", () => {
    const { details, inside, outside, fire } = setup();
    fire("pointerdown", { target: inside });
    expect(details.open).toBe(true);
    fire("pointerdown", { target: outside });
    expect(details.open).toBe(false);
  });

  it("does not move the focus on an outside press: the page the person pressed keeps it", () => {
    const { state, outside, fire } = setup();
    fire("pointerdown", { target: outside });
    expect(state.focused).toBe(0);
  });

  it("removes its listeners when it is stopped", () => {
    const { details, outside, stop, fire, listeners } = setup();
    stop();
    expect([...listeners.values()].every((set) => set.size === 0)).toBe(true);
    fire("pointerdown", { target: outside });
    expect(details.open).toBe(true);
  });
});

describe("focus leaving the disclosure", () => {
  const details = { contains: (node: unknown) => node === "inside" };
  it("is true only when the focus goes to something outside", () => {
    expect(focusLeft({ details }, "outside")).toBe(true);
    expect(focusLeft({ details }, "inside")).toBe(false);
  });
  it("is false for a click on plain text, which has no related target", () => {
    expect(focusLeft({ details }, null)).toBe(false);
    expect(focusLeft({ details }, undefined)).toBe(false);
  });
});

describe("opening the block a link points at", () => {
  const find = (blocks: Record<string, object>) => (id: string) => blocks[id] ?? null;

  it("opens a closed details named by the hash", () => {
    const block = { open: false };
    expect(openHashTarget("#change-email", find({ "change-email": block }))).toBe(true);
    expect(block.open).toBe(true);
  });

  it("leaves other elements alone, and does nothing for an empty or unknown hash", () => {
    const section = { id: "settings" };
    expect(openHashTarget("#settings", find({ settings: section }))).toBe(false);
    expect(section).toEqual({ id: "settings" });
    expect(openHashTarget("", find({}))).toBe(false);
    expect(openHashTarget("#", find({}))).toBe(false);
    expect(openHashTarget("#missing", find({}))).toBe(false);
  });

  it("is wired to run on load and on every hash change, and the link of the profile card points at the id it opens", () => {
    const source = readFileSync(join(import.meta.dirname, "..", "components", "open-on-hash.tsx"), "utf8");
    expect(source).toContain('addEventListener("hashchange"');
    expect(source).toContain('removeEventListener("hashchange"');
    expect(source).toContain("openHashTarget(window.location.hash");
    expect(readFileSync(join(import.meta.dirname, "..", "components", "profile-form.tsx"), "utf8")).toContain('href="#change-email"');
    expect(readFileSync(join(import.meta.dirname, "..", "app", "[locale]", "app", "account", "page.tsx"), "utf8")).toContain('id="change-email"');
    // Opening a block in a real browser (Safari, Firefox) needs a manual check: a unit test cannot run their fragment navigation
  });

  it("does not throw on a hash that is not valid percent encoding", () => {
    expect(openHashTarget("#%E0%A4%A", find({}))).toBe(false);
  });
});
