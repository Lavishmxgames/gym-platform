// @vitest-environment jsdom
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import { keepClearOfBar } from "@/lib/keep-clear-of-bar";

vi.mock("@/app/actions/check-in", () => ({ saveCheckInAction: async () => ({}) }));

import { CheckInForm } from "./check-in-form";

// The save bar can hide what is under it, so (1) the strong discomfort notice, a safety message, is brought into view and announced when it
// appears, and (2) a field the keyboard focuses is scrolled clear of the bar. Rectangles are mocked, jsdom has no layout.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rect = (top: number, bottom: number): DOMRect => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) });
const at = (element: Element, top: number, bottom: number) => {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(rect(top, bottom));
  return element;
};
const barElement = (position: string) => {
  const bar = document.createElement("div");
  bar.setAttribute("data-save-bar", "");
  bar.style.position = position;
  document.body.appendChild(bar);
  return bar;
};
const fakeWindow = (visual: { offsetTop: number; height: number } | null = null) => {
  const scrollBy = vi.fn();
  return { view: { getComputedStyle: window.getComputedStyle.bind(window), scrollBy, visualViewport: visual } as unknown as Window, scrollBy };
};

describe("keepClearOfBar", () => {
  it("scrolls a field that is under the sticky bar, just enough to clear it with a margin", () => {
    const bar = at(barElement("sticky"), 600, 700);
    const field = at(document.createElement("select"), 640, 692);
    const { view, scrollBy } = fakeWindow();
    expect(keepClearOfBar(field, bar, view)).toBe(true);
    // The bottom of the field goes 16 px above the top of the bar
    expect(scrollBy).toHaveBeenCalledWith({ top: 692 - 600 + 16, behavior: "instant" });
  });

  it("scrolls a field that touches the bar or is closer than 8 px to it", () => {
    const bar = at(barElement("sticky"), 600, 700);
    const { view, scrollBy } = fakeWindow();
    expect(keepClearOfBar(at(document.createElement("select"), 540, 595), bar, view)).toBe(true);
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it("does not scroll a field that is clear of the bar", () => {
    const bar = at(barElement("sticky"), 600, 700);
    const { view, scrollBy } = fakeWindow();
    expect(keepClearOfBar(at(document.createElement("select"), 400, 452), bar, view)).toBe(false);
    // A field below the bar is not its business, the browser scrolls to it
    expect(keepClearOfBar(at(document.createElement("select"), 760, 812), bar, view)).toBe(false);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("does nothing when the bar is static: a desktop or a short viewport", () => {
    const bar = at(barElement("static"), 600, 700);
    const { view, scrollBy } = fakeWindow();
    expect(keepClearOfBar(at(document.createElement("select"), 640, 692), bar, view)).toBe(false);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("does nothing without a bar, or for the button inside the bar", () => {
    const bar = at(barElement("sticky"), 600, 700);
    const button = bar.appendChild(at(document.createElement("button"), 620, 676));
    const { view, scrollBy } = fakeWindow();
    expect(keepClearOfBar(button, bar, view)).toBe(false);
    expect(keepClearOfBar(at(document.createElement("select"), 640, 692), null, view)).toBe(false);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("uses the visual viewport: with the on screen keyboard open the limit is the bottom of what is visible", () => {
    const bar = at(barElement("sticky"), 600, 700);
    // The keyboard leaves 400 px visible, so a field at 380 to 432 is under it even though it is above the bar
    const { view, scrollBy } = fakeWindow({ offsetTop: 0, height: 400 });
    expect(keepClearOfBar(at(document.createElement("select"), 380, 432), bar, view)).toBe(true);
    expect(scrollBy).toHaveBeenCalledWith({ top: 432 - 400 + 16, behavior: "instant" });
    // A field well inside the visible part is left alone
    scrollBy.mockClear();
    expect(keepClearOfBar(at(document.createElement("select"), 200, 252), bar, view)).toBe(false);
    expect(scrollBy).not.toHaveBeenCalled();
  });
});

describe("the check-in form in a browser", () => {
  let host: HTMLDivElement;
  let root: Root;
  const scrollIntoView = vi.fn();

  const mount = async (defaults: Parameters<typeof CheckInForm>[0]["defaults"] = null) => {
    await act(async () => {
      root.render(
        createElement(NextIntlClientProvider, {
          locale: "en",
          messages: en,
          timeZone: "UTC",
          children: createElement(CheckInForm, { defaults, notesMax: 500, checkedOn: "2026-11-04", dayLabel: "Wednesday", isToday: true, timeZone: "UTC", timeZoneFallback: false }),
        }),
      );
    });
  };
  const choose = async (id: string, value: string) => {
    const select = host.querySelector<HTMLSelectElement>(`#${id}`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  const notice = () => host.querySelector("[data-clear-of-bar]");

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    scrollIntoView.mockClear();
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  it("shows the strong discomfort notice inside a live region when a zone reaches the threshold, and brings it into view", async () => {
    await mount();
    expect(notice()).toBeNull();
    await choose("discomfort_neck", "7");
    const shown = notice();
    expect(shown?.textContent).toContain("You noted a strong discomfort");
    // Announced: the notice is inside a role=status region that was already in the page before the notice came
    expect(shown?.closest('[role="status"]')).not.toBeNull();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    // The stylesheet gives it the scroll margin of the bar through this attribute
    expect(shown?.hasAttribute("data-clear-of-bar")).toBe(true);
  });

  it("does not show it, or scroll, under the threshold", async () => {
    await mount();
    await choose("discomfort_neck", "6");
    expect(notice()).toBeNull();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("scrolls once when it appears, not on every change while it stays, and again when it comes back", async () => {
    await mount();
    await choose("discomfort_neck", "8");
    await choose("discomfort_neck", "9");
    await choose("discomfort_knee", "7");
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    await choose("discomfort_neck", "");
    await choose("discomfort_knee", "");
    expect(notice()).toBeNull();
    await choose("discomfort_neck", "10");
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it("does not scroll on load when the saved day already has a strong discomfort, but still shows the notice", async () => {
    await mount({ sleepHours: null, sleepQuality: null, sessionEffort: null, digestiveTolerance: null, notes: null, discomforts: [{ zone: "knee", intensity: 8 }] });
    expect(notice()?.textContent).toContain("You noted a strong discomfort");
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("scrolls a field the keyboard focuses out from under the sticky bar", async () => {
    await mount();
    const bar = host.querySelector("[data-save-bar]")!;
    (bar as HTMLElement).style.position = "sticky";
    at(bar, 600, 700);
    const field = at(host.querySelector("#sessionEffort")!, 640, 692);
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    await act(async () => {
      field.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(scrollBy).toHaveBeenCalledWith({ top: 108, behavior: "instant" });
  });

  it("leaves the page alone when a focused field is clear of the bar, or the bar is static", async () => {
    await mount();
    const bar = host.querySelector("[data-save-bar]") as HTMLElement;
    at(bar, 600, 700);
    const field = at(host.querySelector("#sessionEffort")!, 300, 352);
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    bar.style.position = "sticky";
    await act(async () => {
      field.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(scrollBy).not.toHaveBeenCalled();
    at(field, 640, 692);
    bar.style.position = "static";
    await act(async () => {
      field.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(scrollBy).not.toHaveBeenCalled();
  });
});
