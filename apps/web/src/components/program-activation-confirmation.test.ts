// @vitest-environment jsdom
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const mocks = vi.hoisted(() => ({
  activate: vi.fn(async (): Promise<{ saved?: boolean; error?: string }> => ({ saved: true })),
  finish: vi.fn(async (): Promise<{ saved?: boolean; error?: string }> => ({})),
}));
vi.mock("@/app/actions/programs", () => ({ activateProgramAction: mocks.activate, finishProgramAction: mocks.finish }));
vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

import { ProgramActivation } from "./program-activation";

// Once a routine is active, its date form sits inside a closed details element. The confirmation of the activation
// must not live in there: a person and a screen reader would never get it. It goes in a live region that is in the
// page from the first render, outside every details element, so it is announced when the text appears.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Props = Parameters<typeof ProgramActivation>[0];
const base: Props = {
  programId: "00000000-0000-4000-8000-0000000000c3",
  status: "draft",
  startsOn: null,
  today: "2026-11-08",
  min: "2026-10-25",
  max: "2027-02-06",
  otherActiveName: null,
};

let root: Root;
let host: HTMLElement;

const render = async (locale: "en" | "es", props: Partial<Props>) => {
  await act(async () => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "en" ? en : es,
        timeZone: "UTC",
        onError: (error: Error) => {
          throw error;
        },
        children: createElement(ProgramActivation, { ...base, ...props }),
      }),
    );
  });
};

beforeEach(() => {
  mocks.activate.mockReset();
  mocks.activate.mockResolvedValue({ saved: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("confirmation after activating a routine", () => {
  for (const [locale, messages] of [
    ["en", en],
    ["es", es],
  ] as const) {
    it(`shows "${messages.Programs.activation.activated}" in a live region outside every details element (${locale})`, async () => {
      await render(locale, {});
      const region = host.querySelector('[role="status"]');
      expect(region, "the live region exists before the first save").not.toBeNull();
      expect(region!.getAttribute("aria-live")).toBe("polite");
      expect(region!.textContent).toBe("");
      // jsdom applies no CSS, so the class is what keeps the empty region in the accessibility tree: display none would
      // make some screen readers miss the first announcement
      expect(region!.className).not.toMatch(/hidden/);
      expect(region!.className).toMatch(/empty:sr-only/);

      await act(async () => {
        host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      expect(mocks.activate).toHaveBeenCalledTimes(1);

      // The page now sends the routine back as active, and the date form moves into a closed details element
      await render(locale, { status: "active", startsOn: "2026-11-08" });
      const after = host.querySelector('[role="status"]')!;
      expect(after, "it is the same live region, so the text is announced").toBe(region);
      expect(after.textContent).toContain(messages.Programs.activation.activated);
      expect(after.closest("details")).toBeNull();
      expect(host.querySelector("details")!.hasAttribute("open")).toBe(false);
    });
  }

  it("shows no confirmation when the save fails, and the error stays an alert", async () => {
    mocks.activate.mockResolvedValue({ error: "out_of_window" });
    await render("en", {});
    await act(async () => {
      host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(host.querySelector('[role="status"]')!.textContent).toBe("");
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
  });
});
