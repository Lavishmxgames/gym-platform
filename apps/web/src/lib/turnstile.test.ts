import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadTurnstile, pageNonce, resetTurnstileLoader, TURNSTILE_SRC, widgetSize, type LoaderEnv, type TurnstileApi } from "./turnstile";

const api: TurnstileApi = { render: vi.fn(), reset: vi.fn(), remove: vi.fn() };

/** A small fake of the document: it records the script and lets the test fire its events. */
function fake(nonce = "abc==") {
  const script = { src: "", async: false, defer: false, nonce: "", onload: null as (() => void) | null, onerror: null as (() => void) | null, remove: vi.fn() };
  const appended: unknown[] = [];
  const window: LoaderEnv["window"] = {};
  const env = {
    document: { createElement: () => script as unknown as HTMLScriptElement, head: { append: (node: unknown) => void appended.push(node) } },
    window,
    nonce,
  } satisfies LoaderEnv;
  return { env, script, appended, window };
}

beforeEach(() => {
  resetTurnstileLoader();
  vi.useRealTimers();
});

describe("loading the Turnstile script", () => {
  it("adds the official script once, with the nonce, async and explicit render", async () => {
    const { env, script, appended, window } = fake("abc==");
    const first = loadTurnstile(env);
    const second = loadTurnstile(env);
    expect(appended).toEqual([script]);
    expect(script.src).toBe("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit");
    expect(script.src).toBe(TURNSTILE_SRC);
    expect(script.nonce).toBe("abc==");
    expect(script.async && script.defer).toBe(true);
    window.turnstile = api;
    script.onload?.();
    await expect(first).resolves.toBe(api);
    await expect(second).resolves.toBe(api);
  });

  it("does not set a nonce when the page has none", () => {
    const { env, script } = fake("");
    void loadTurnstile(env).catch(() => undefined);
    expect(script.nonce).toBe("");
  });

  it("uses the API that is already on the page without adding a second script", async () => {
    const { env, appended, window } = fake();
    window.turnstile = api;
    await expect(loadTurnstile(env)).resolves.toBe(api);
    expect(appended).toEqual([]);
  });

  it("rejects, removes the script and allows a new try when the script fails to load", async () => {
    const { env, script, appended } = fake();
    const failed = loadTurnstile(env);
    script.onerror?.();
    await expect(failed).rejects.toThrow();
    expect(script.remove).toHaveBeenCalled();
    void loadTurnstile(env).catch(() => undefined);
    expect(appended).toHaveLength(2);
  });

  it("rejects when the script loads but the API never shows up", async () => {
    const { env, script } = fake();
    const loading = loadTurnstile(env);
    script.onload?.();
    await expect(loading).rejects.toThrow();
  });

  it("calls the timers of the browser as plain functions, which is the only way a browser accepts them", async () => {
    // A browser throws "Illegal invocation" when setTimeout or clearTimeout run as a method of another object. Node does not, so the fakes do it
    const strict = <T>(result: T) =>
      vi.fn(function (this: unknown) {
        if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
        return result;
      });
    const set = strict(1);
    const clear = strict(undefined);
    vi.stubGlobal("setTimeout", set);
    vi.stubGlobal("clearTimeout", clear);
    try {
      const { env, script, appended, window } = fake();
      const loading = loadTurnstile(env);
      expect(appended).toEqual([script]);
      window.turnstile = api;
      script.onload?.();
      await expect(loading).resolves.toBe(api);
      expect(set).toHaveBeenCalledOnce();
      expect(clear).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects when the script takes too long", async () => {
    vi.useFakeTimers();
    const { env } = fake();
    const loading = loadTurnstile({ ...env, timeoutMs: 1000 });
    const check = expect(loading).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(1001);
    await check;
  });
});

describe("the size of the widget", () => {
  it("is compact below 300 px and flexible from 300 px, or when the width is unknown", () => {
    expect(widgetSize(272)).toBe("compact");
    expect(widgetSize(299.5)).toBe("compact");
    expect(widgetSize(300)).toBe("flexible");
    expect(widgetSize(640)).toBe("flexible");
    expect(widgetSize(0)).toBe("flexible");
  });
});

describe("the nonce of the page", () => {
  it("is read from a script that carries one", () => {
    expect(pageNonce({ querySelector: () => ({ nonce: "live==" }) })).toBe("live==");
  });

  it("is empty when there is none", () => {
    expect(pageNonce({ querySelector: () => null })).toBe("");
    expect(pageNonce({ querySelector: () => ({}) })).toBe("");
  });
});
