"use client";

import { CAPTCHA_FIELD, captchaTokenSchema } from "@gym/shared";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { isCaptchaEnabled, turnstileSiteKey } from "@/lib/captcha";
import { loadTurnstile, pageNonce, widgetSize, type TurnstileApi, type WidgetSize } from "@/lib/turnstile";

/**
 * The optional Cloudflare Turnstile CAPTCHA of ADR 0020. With NEXT_PUBLIC_TURNSTILE_SITE_KEY unset it renders nothing
 * and the form is exactly what it was. With it set, it renders the widget (light, in the language of the page), a
 * hidden field with the token and a status line, and the server actions pass the token to Supabase.
 *
 * `resetKey` changes after every answer of the server: a token works once, so a used one is dropped and a new one is
 * asked for. The space of the widget is reserved per size (71 px for the flexible one, 146 px for the compact one,
 * measured on the widget of Cloudflare) so nothing jumps when it appears.
 *
 * The status line reserves two lines below 520 px and one from there. The usual texts (the longest, in Spanish, is about
 * 53 characters) wrap on a phone and fit on one line once the card has room; the rare load error text is longer and may
 * wrap to three lines, but then the retry button replaces the widget. The breakpoint is the viewport, and the text sits
 * inside the padding of the page and the card, so it is set wide on purpose.
 *
 * The flexible widget is never narrower than 300 px, so when the container is narrower than that (a 320 px phone inside
 * the padding of a card) the compact widget is used.
 */
export function CaptchaField({ resetKey }: { resetKey?: unknown }) {
  const siteKey = turnstileSiteKey();
  return siteKey ? <Widget siteKey={siteKey} resetKey={resetKey} /> : null;
}

type Status = "loading" | "ready" | "verified" | "error" | "expired" | "load_failed";

function Widget({ siteKey, resetKey }: { siteKey: string; resetKey: unknown }) {
  const t = useTranslations("Auth.captcha");
  const locale = useLocale();
  const group = useRef<HTMLDivElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const statusLine = useRef<HTMLParagraphElement>(null);
  const api = useRef<TurnstileApi | null>(null);
  const widgetId = useRef<string | null>(null);
  const refocus = useRef(false);
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<Status>("loading");
  // Counts the tries to load the script, a retry after a failed load starts the effect again
  const [attempt, setAttempt] = useState(0);
  // The widget starts when it is on screen. The account page has several forms inside closed sections, and a challenge for
  // each of them on page load would be wasteful. A hidden element never intersects, it does once its section is opened
  const [visible, setVisible] = useState(false);
  // Null until the room is measured. Without ResizeObserver the flexible one is used
  const [size, setSize] = useState<WidgetSize | null>(null);

  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    if (typeof ResizeObserver === "undefined") {
      setSize("flexible");
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const width = entries[entries.length - 1]?.contentRect.width ?? 0;
      // A hidden element is 0 wide: keep the last answer until it has room again
      if (width > 0) setSize(widgetSize(width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !size) return;
    let cancelled = false;
    setToken("");
    setStatus("loading");
    loadTurnstile({ document, window, nonce: pageNonce(document) }).then(
      (turnstile) => {
        if (cancelled || !container.current) return;
        api.current = turnstile;
        const id = turnstile.render(container.current, {
          sitekey: siteKey,
          theme: "light",
          size,
          language: locale,
          appearance: "always",
          "response-field": false,
          "refresh-expired": "manual",
          callback: (value) => {
            // The same check as the server, a strange value is never put in the form
            const valid = captchaTokenSchema.safeParse(value);
            setToken(valid.success ? valid.data : "");
            setStatus(valid.success ? "verified" : "error");
          },
          "error-callback": () => {
            setToken("");
            setStatus("error");
          },
          "expired-callback": () => {
            setToken("");
            setStatus("expired");
          },
          "timeout-callback": () => {
            setToken("");
            setStatus("expired");
          },
        });
        if (id === undefined) {
          setStatus("load_failed");
          return;
        }
        widgetId.current = id;
        setStatus("ready");
      },
      () => {
        if (!cancelled) setStatus("load_failed");
      },
    );
    return () => {
      cancelled = true;
      if (api.current && widgetId.current !== null) api.current.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [siteKey, locale, attempt, visible, size]);

  // After each answer of the server the token is used up, ask for a new one. Nothing to do if there was none
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (token && api.current && widgetId.current !== null) {
      setToken("");
      setStatus("ready");
      api.current.reset(widgetId.current);
    }
    // Only the answer of the server restarts it, not the token itself
  }, [resetKey]);

  const retry = useCallback(() => {
    refocus.current = true;
    setToken("");
    if (status === "load_failed" || !api.current || widgetId.current === null) {
      setStatus("loading");
      setAttempt((count) => count + 1);
      return;
    }
    setStatus("ready");
    api.current.reset(widgetId.current);
  }, [status]);

  const failed = status === "error" || status === "expired" || status === "load_failed";

  // Focus. A failure moves it to the retry button, but only when it is not in another field: a person typing the email must
  // not be pulled away, the status line announces the failure for them. After a retry the button is gone, so the focus goes
  // to the status line
  useEffect(() => {
    const root = group.current;
    if (!root) return;
    if (failed) {
      refocus.current = false;
      const active = document.activeElement;
      if (!active || active === document.body || root.contains(active)) root.querySelector("button")?.focus();
    } else if (refocus.current) {
      refocus.current = false;
      statusLine.current?.focus();
    }
  }, [failed]);

  const room = size === "compact" ? "min-h-[146px]" : "min-h-[71px]";
  const message = status === "verified" ? t("verified") : status === "ready" ? t("ready") : status === "loading" ? t("loading") : t(status);

  return (
    <div ref={group} role="group" aria-label={t("label")} className="flex flex-col gap-2">
      {/* The space of the widget is always there. On a failure the retry button takes its place */}
      <div ref={wrapper} className={`relative w-full ${room}`}>
        {/* Invisible, not hidden: the widget keeps its layout so a retry can reset it */}
        <div ref={container} className={failed ? "invisible absolute inset-x-0 top-0" : `w-full ${room}`} />
        {failed ? (
          <Button type="button" variant="secondary" onClick={retry} className="w-full">
            {t("retry")}
          </Button>
        ) : null}
      </div>
      <input type="hidden" name={CAPTCHA_FIELD} value={token} />
      <p ref={statusLine} tabIndex={-1} aria-live="polite" className={`min-h-10 min-[520px]:min-h-5 text-sm outline-offset-2 ${failed ? "text-red-800" : "text-gray"}`}>
        {message}
      </p>
    </div>
  );
}

type WithError = { error?: string | undefined };

/**
 * Wraps a form action so that, with the CAPTCHA on, a form without a token does not even reach the server: the person is
 * asked to complete the check, which covers a script that failed to load. With the CAPTCHA off it returns the action
 * itself, so nothing changes, not even the form that works without JavaScript. The server checks the token again.
 */
export function withCaptcha<S extends WithError>(action: (previous: S, formData: FormData) => Promise<S>): (previous: S, formData: FormData) => Promise<S> {
  if (!isCaptchaEnabled()) return action;
  return async (previous, formData) => {
    if (!captchaTokenSchema.safeParse(formData.get(CAPTCHA_FIELD)).success) return { error: "captcha_required" } as S;
    return action(previous, formData);
  };
}
