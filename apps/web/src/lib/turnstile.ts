import { TURNSTILE_SCRIPT_URL } from "./captcha";

/**
 * Loading of the Cloudflare Turnstile script in the browser, see ADR 0020. Kept apart from the component so it can be
 * tested with a small fake of the document.
 */

/** The compact widget is 146 px high and the flexible one 71 px (measured, Cloudflare changed the compact one from 140). */
export type WidgetSize = "flexible" | "compact";

/** The flexible widget is 100% wide but never narrower than 300 px. */
export const FLEXIBLE_MIN_WIDTH = 300;

/** Which size fits the room the container has. An unknown width (not measured yet, or hidden) is flexible. */
export function widgetSize(width: number): WidgetSize {
  return width > 0 && width < FLEXIBLE_MIN_WIDTH ? "compact" : "flexible";
}

export type TurnstileParams = {
  sitekey: string;
  theme: "light";
  size: WidgetSize;
  language: string;
  appearance: "always";
  /** Our own hidden field carries the token, the widget must not add a second one */
  "response-field": false;
  /** A token lives 5 minutes. Refreshing it by hand lets the person see that it expired */
  "refresh-expired": "manual";
  callback: (token: string) => void;
  "error-callback": (code?: string) => void;
  "expired-callback": () => void;
  "timeout-callback": () => void;
};

export type TurnstileApi = {
  render(container: HTMLElement, params: TurnstileParams): string | undefined;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi | undefined;
  }
}

export type LoaderEnv = {
  document: { createElement(tag: "script"): HTMLScriptElement; head: { append(node: HTMLScriptElement): void } };
  window: Pick<Window, "turnstile">;
  nonce: string;
  timeoutMs?: number;
  setTimeout?: typeof globalThis.setTimeout;
  clearTimeout?: typeof globalThis.clearTimeout;
};

/** The script is loaded with `render=explicit`: nothing renders by itself, the component calls `render`. */
export const TURNSTILE_SRC = `${TURNSTILE_SCRIPT_URL}?render=explicit`;

/**
 * The nonce of the page, read from a script Next.js already tagged with it. A client side navigation keeps the policy of
 * the document that was loaded first, and the nonce of the page that rendered this component can be a newer one, so the
 * document is the source that always matches. The `nonce` property is kept by the browser even though the attribute is
 * hidden from the DOM.
 */
export function pageNonce(doc: { querySelector(selector: string): { nonce?: string } | null }): string {
  return doc.querySelector("script[nonce]")?.nonce ?? "";
}

let pending: Promise<TurnstileApi> | null = null;

/**
 * Adds the script once, with the nonce, and resolves with the API. A load error, a timeout or an API that never shows up
 * rejects and forgets the attempt, so the next call tries again.
 */
export function loadTurnstile(env: LoaderEnv): Promise<TurnstileApi> {
  if (env.window.turnstile) return Promise.resolve(env.window.turnstile);
  if (pending) return pending;
  // Kept in plain variables on purpose: a browser throws "Illegal invocation" when its timers are called as a method of another object
  const startTimer = env.setTimeout ?? globalThis.setTimeout;
  const stopTimer = env.clearTimeout ?? globalThis.clearTimeout;

  const attempt = new Promise<TurnstileApi>((resolve, reject) => {
    const script = env.document.createElement("script");
    script.src = TURNSTILE_SRC;
    script.async = true;
    script.defer = true;
    if (env.nonce) script.nonce = env.nonce;
    const timer = startTimer(() => fail(), env.timeoutMs ?? 15_000);
    function fail() {
      stopTimer(timer);
      script.remove();
      reject(new Error("turnstile script did not load"));
    }
    script.onload = () => {
      stopTimer(timer);
      const api = env.window.turnstile;
      if (api) resolve(api);
      else fail();
    };
    script.onerror = fail;
    env.document.head.append(script);
  });
  pending = attempt;
  // Success keeps the API on window, a failure clears the memory so a retry can start again
  attempt.catch(() => {
    if (pending === attempt) pending = null;
  });
  return attempt;
}

/** For tests only. */
export function resetTurnstileLoader(): void {
  pending = null;
}
