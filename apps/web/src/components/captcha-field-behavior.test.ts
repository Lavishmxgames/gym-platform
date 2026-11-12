// @vitest-environment jsdom
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import { resetTurnstileLoader, type TurnstileApi, type TurnstileParams } from "@/lib/turnstile";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));
vi.mock("@/app/actions/account", () => ({ changeEmailAction: async () => ({}), updatePasswordAction: async () => ({}) }));

import { CaptchaField } from "./captcha-field";
import { PasswordForm } from "./account-forms";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no layout and does not run scripts, so the observers and the Turnstile API are fakes the test drives by hand

class FakeIntersectionObserver {
  static last: FakeIntersectionObserver | null = null;
  constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {
    FakeIntersectionObserver.last = this;
  }
  observe() {}
  disconnect() {}
  show() {
    this.callback([{ isIntersecting: true }]);
  }
}
class FakeResizeObserver {
  static last: FakeResizeObserver | null = null;
  constructor(private callback: (entries: { contentRect: { width: number } }[]) => void) {
    FakeResizeObserver.last = this;
  }
  observe() {}
  disconnect() {}
  width(width: number) {
    this.callback([{ contentRect: { width } }]);
  }
}

const TOKEN = "valid.token-1";
let params: TurnstileParams;
let api: { render: ReturnType<typeof vi.fn>; reset: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> };
let root: Root;
let host: HTMLElement;

const view = (key: unknown) =>
  createElement(NextIntlClientProvider, { locale: "en", messages: en, timeZone: "UTC", children: createElement(CaptchaField, { resetKey: key }) });

async function show(element: ReactElement) {
  await act(async () => root.render(element));
}
async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}
/** Mounts the widget, gives it room and puts it on screen, the two things it waits for */
async function start(width = 400, key: unknown = 0) {
  await show(view(key));
  await act(async () => FakeResizeObserver.last?.width(width));
  await act(async () => FakeIntersectionObserver.last?.show());
  await settle();
}
const status = () => host.querySelector("p[aria-live]")!;
const hidden = () => host.querySelector<HTMLInputElement>('input[type="hidden"][name="captcha_token"]')!;
const retryButton = () => host.querySelector<HTMLButtonElement>("button");
const click = (element: Element) => act(async () => (element as HTMLElement).click());

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA");
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  resetTurnstileLoader();
  api = {
    render: vi.fn((_element: HTMLElement, given: TurnstileParams) => {
      params = given;
      return "w1";
    }),
    reset: vi.fn(),
    remove: vi.fn(),
  };
  window.turnstile = api as unknown as TurnstileApi;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.head.querySelectorAll("script").forEach((script) => script.remove());
  delete window.turnstile;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("when the widget starts", () => {
  it("waits until it is on screen and has room, then renders once", async () => {
    await show(view(0));
    await act(async () => FakeResizeObserver.last?.width(400));
    await settle();
    expect(api.render).not.toHaveBeenCalled();
    expect(status().textContent).toBe(en.Auth.captcha.loading);
    await act(async () => FakeIntersectionObserver.last?.show());
    await settle();
    expect(api.render).toHaveBeenCalledTimes(1);
    expect(status().textContent).toBe(en.Auth.captcha.ready);
  });

  it("does not render while the element has no width, a closed section", async () => {
    await show(view(0));
    await act(async () => FakeIntersectionObserver.last?.show());
    await act(async () => FakeResizeObserver.last?.width(0));
    await settle();
    expect(api.render).not.toHaveBeenCalled();
  });

  it("asks for the light theme, the language of the page, our own field and a manual refresh", async () => {
    await start();
    expect(params).toMatchObject({ sitekey: "1x00000000000000000000AA", theme: "light", language: "en", "response-field": false, "refresh-expired": "manual" });
  });
});

describe("the size follows the room", () => {
  it("uses the flexible widget from 300 px and reserves 65 px", async () => {
    await start(300);
    expect(params.size).toBe("flexible");
    expect(host.innerHTML).toContain("min-h-[65px]");
    expect(host.innerHTML).not.toContain("min-h-[140px]");
  });

  it("uses the compact widget under 300 px, the 272 px of a 320 px phone, and reserves 140 px", async () => {
    await start(272);
    expect(params.size).toBe("compact");
    expect(host.innerHTML).toContain("min-h-[140px]");
  });

  it("draws the widget again when the room crosses the threshold, and drops the old token", async () => {
    await start(400);
    await act(async () => params.callback(TOKEN));
    expect(hidden().value).toBe(TOKEN);
    await act(async () => FakeResizeObserver.last?.width(272));
    await settle();
    expect(api.remove).toHaveBeenCalledWith("w1");
    expect(api.render).toHaveBeenCalledTimes(2);
    expect(params.size).toBe("compact");
    expect(hidden().value).toBe("");
  });

  it("does not draw it again for a change inside the same size", async () => {
    await start(400);
    await act(async () => FakeResizeObserver.last?.width(500));
    await settle();
    expect(api.render).toHaveBeenCalledTimes(1);
  });
});

describe("the token and the states", () => {
  it("puts a valid token in the hidden field and says so", async () => {
    await start();
    await act(async () => params.callback(TOKEN));
    expect(hidden().value).toBe(TOKEN);
    expect(status().textContent).toBe(en.Auth.captcha.verified);
    expect(retryButton()).toBeNull();
  });

  it("never puts a strange token in the field, it is an error", async () => {
    await start();
    await act(async () => params.callback("has a space"));
    expect(hidden().value).toBe("");
    expect(status().textContent).toBe(en.Auth.captcha.error);
  });

  it("shows the error state with a retry that resets the widget", async () => {
    await start();
    await act(async () => params["error-callback"]("300030"));
    expect(status().textContent).toBe(en.Auth.captcha.error);
    expect(retryButton()?.textContent).toBe(en.Auth.captcha.retry);
    await click(retryButton()!);
    expect(api.reset).toHaveBeenCalledWith("w1");
    expect(status().textContent).toBe(en.Auth.captcha.ready);
    expect(retryButton()).toBeNull();
  });

  it("shows the expired state, clears the token and retries, also for a timeout", async () => {
    await start();
    await act(async () => params.callback(TOKEN));
    await act(async () => params["expired-callback"]());
    expect(hidden().value).toBe("");
    expect(status().textContent).toBe(en.Auth.captcha.expired);
    await click(retryButton()!);
    expect(api.reset).toHaveBeenCalledTimes(1);
    await act(async () => params["timeout-callback"]());
    expect(status().textContent).toBe(en.Auth.captcha.expired);
  });

  it("shows load_failed when the script does not load, and a retry adds the script again", async () => {
    delete window.turnstile;
    await start();
    const first = document.head.querySelector("script");
    expect(first?.src).toContain("challenges.cloudflare.com/turnstile/v0/api.js");
    await act(async () => first?.onerror?.(new Event("error")));
    await settle();
    expect(status().textContent).toBe(en.Auth.captcha.load_failed);
    expect(api.render).not.toHaveBeenCalled();
    await click(retryButton()!);
    await settle();
    expect(document.head.querySelectorAll("script")).toHaveLength(1);
    expect(status().textContent).toBe(en.Auth.captcha.loading);
    window.turnstile = api as unknown as TurnstileApi;
    await act(async () => document.head.querySelector("script")?.onload?.(new Event("load")));
    await settle();
    expect(api.render).toHaveBeenCalledTimes(1);
    expect(status().textContent).toBe(en.Auth.captcha.ready);
  });
});

describe("after the server answers", () => {
  it("resets the widget and drops the used token", async () => {
    await start(400, 0);
    await act(async () => params.callback(TOKEN));
    await show(view(1));
    expect(api.reset).toHaveBeenCalledWith("w1");
    expect(hidden().value).toBe("");
    expect(status().textContent).toBe(en.Auth.captcha.ready);
  });

  it("does nothing when there was no token to use up", async () => {
    await start(400, 0);
    await show(view(1));
    expect(api.reset).not.toHaveBeenCalled();
  });
});

describe("focus", () => {
  it("moves to the retry button on a failure, when the focus is nowhere in particular", async () => {
    await start();
    await act(async () => params["error-callback"]());
    expect(document.activeElement).toBe(retryButton());
  });

  it("does not pull the focus away from a field the person is typing in", async () => {
    await start();
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    await act(async () => params["error-callback"]());
    expect(document.activeElement).toBe(field);
    field.remove();
  });

  it("goes to the status line after a retry, because the button is gone", async () => {
    await start();
    await act(async () => params["error-callback"]());
    await click(retryButton()!);
    expect(document.activeElement).toBe(status());
  });
});

describe("the account password form", () => {
  const render = (askCurrent: boolean) =>
    show(createElement(NextIntlClientProvider, { locale: "en", messages: en, timeZone: "UTC", children: createElement(PasswordForm, { askCurrent }) }));

  it("has no widget when it does not ask for the current password, a session from a reset link", async () => {
    await render(false);
    expect(host.querySelector('[role="group"]')).toBeNull();
    expect(host.querySelector('input[name="captcha_token"]')).toBeNull();
  });

  it("has the widget when it asks for the current password", async () => {
    await render(true);
    expect(host.querySelector('[role="group"]')).not.toBeNull();
    expect(host.querySelector('input[name="captcha_token"]')).not.toBeNull();
  });
});
