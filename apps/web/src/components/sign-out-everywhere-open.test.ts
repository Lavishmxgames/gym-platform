// @vitest-environment jsdom
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const mocks = vi.hoisted(() => ({ action: vi.fn(async (): Promise<{ error?: string }> => ({})) }));
vi.mock("@/app/actions/sign-out-everywhere", () => ({ signOutEverywhereAction: mocks.action }));

import { SignOutEverywhere } from "./sign-out-everywhere";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;

const mount = async (locale: "en" | "es") => {
  await act(async () => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale,
        messages: locale === "en" ? en : es,
        timeZone: "UTC",
        onError: (error: Error) => {
          throw error;
        },
        children: createElement(SignOutEverywhere),
      }),
    );
  });
};
const click = async (element: Element) => {
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
};
const open = async () => {
  await click(host.querySelector("button")!);
};
const submit = async () => {
  await act(async () => {
    host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
};

beforeEach(() => {
  mocks.action.mockReset();
  mocks.action.mockResolvedValue({});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("sign out on all devices, open state", () => {
  for (const [locale, messages] of [
    ["en", en],
    ["es", es],
  ] as const) {
    it(`opens the question with Cancel focused, a live status region and two 44 px buttons (${locale})`, async () => {
      await mount(locale);
      await open();
      const form = host.querySelector("form")!;
      expect(form.getAttribute("method")).toBe("post");
      const buttons = [...form.querySelectorAll("button")];
      expect(buttons.map((b) => b.textContent)).toEqual([messages.Account.signOutAllYes, messages.Account.signOutAllCancel]);
      for (const b of buttons) expect(b.className).toMatch(/min-h-11/);
      expect(document.activeElement).toBe(buttons[1]);
      const status = form.querySelector('[role="status"]')!;
      expect(status.getAttribute("aria-live")).toBe("polite");
      expect(form.getAttribute("aria-describedby")).toBe(status.id);
      expect(form.textContent).toContain(messages.Account.signOutAllConfirm);
      expect(form.textContent).toContain(messages.Account.signOutAllLimit);
    });

    it(`Cancel closes the question and gives the focus back to the opener (${locale})`, async () => {
      await mount(locale);
      await open();
      await click(host.querySelectorAll("form button")[1]!);
      expect(host.querySelector("form")).toBeNull();
      const opener = host.querySelector("button")!;
      expect(document.activeElement).toBe(opener);
      expect(mocks.action).not.toHaveBeenCalled();
    });

    for (const key of Object.keys(messages.Account.signOutAllErrors)) {
      it(`shows the ${key} error from the translations and keeps the form open (${locale})`, async () => {
        mocks.action.mockResolvedValue({ error: key });
        await mount(locale);
        await open();
        await submit();
        expect(mocks.action).toHaveBeenCalledTimes(1);
        const status = host.querySelector('[role="status"]')!;
        expect(status.textContent).toContain(messages.Account.signOutAllErrors[key as keyof typeof messages.Account.signOutAllErrors]);
        expect(host.querySelector("form")).not.toBeNull();
      });
    }
  }

  it("shows no error while nothing failed", async () => {
    await mount("en");
    await open();
    await submit();
    expect(host.querySelector('[role="status"]')!.textContent).toBe("");
  });
});
