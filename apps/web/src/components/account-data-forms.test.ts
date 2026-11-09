import { NextIntlClientProvider } from "next-intl";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

vi.mock("@/app/actions/account", () => ({ eraseAccountAction: async () => ({}) }));

import { EraseForm, ExportForm } from "./account-data-forms";

const render = (locale: "en" | "es", messages: object, child: ReturnType<typeof createElement>) =>
  renderToString(
    createElement(NextIntlClientProvider, {
      locale,
      messages,
      timeZone: "UTC",
      onError: (error: Error) => {
        throw error;
      },
      children: child,
    }),
  );

const cases = [
  ["en", en, "DELETE MY ACCOUNT"],
  ["es", es, "ELIMINAR MI CUENTA"],
] as const;

describe("the export and erase forms, server rendered", () => {
  for (const [locale, messages, phrase] of cases) {
    it(`posts, never gets, and cannot be sent before hydration (${locale})`, () => {
      for (const form of [ExportForm, EraseForm]) {
        const html = render(locale, messages, createElement(form));
        const tag = html.match(/<form[^>]*>/)?.[0] ?? "";
        expect(tag).toMatch(/method="post"/i);
        expect(tag).not.toMatch(/method="get"/i);
        // No action prop: the guarded submit sends by hand once the page is alive
        expect(tag).not.toMatch(/\saction=/);
        const button = html.match(/<button[^>]*type="submit"[^>]*>/)?.[0] ?? "";
        expect(button).toMatch(/disabled/);
        expect(button).toMatch(/min-h-11/);
        // The outline and danger buttons of the account page: the only filled button there is the save of the profile (ADR 0019)
        expect(button).not.toMatch(/(^|[\s"])bg-(primary|royal|accent|sky|danger|neutral-900)\b/);
      }
    });

    it(`keeps every field at text-base and min-h-11, with a label and a description (${locale})`, () => {
      for (const form of [ExportForm, EraseForm]) {
        const html = render(locale, messages, createElement(form));
        const fields = html.match(/<input\b[^>]*>/g) ?? [];
        expect(fields.length).toBeGreaterThan(0);
        for (const tag of fields) {
          // The shared field of the private app is 52 px tall, min-h-13, above the 44 px floor
          expect(tag, tag).toMatch(/min-h-(11|13)/);
          expect(tag, tag).toMatch(/text-base/);
          expect(tag, tag).toMatch(/aria-describedby="[^"]+"/);
          expect(tag, tag).toMatch(/autoComplete|autocomplete/i);
        }
        expect(html).toMatch(/<label/);
      }
    });

    it(`announces the result in a live region that exists before the message (${locale})`, () => {
      for (const form of [ExportForm, EraseForm]) {
        const html = render(locale, messages, createElement(form));
        const region = html.match(/<div id="([^"]+)" role="status" aria-live="polite"/);
        expect(region?.[1]).toBeTruthy();
        // The fields point at that region
        expect(html).toContain(region![1]!);
        expect(html.match(new RegExp(`aria-describedby="[^"]*${region![1]!}`, "g"))?.length).toBeGreaterThan(0);
      }
    });

    it(`shows the phrase to type for this language, and what is and is not erased (${locale})`, () => {
      const html = render(locale, messages, createElement(EraseForm));
      expect(html).toContain(phrase);
      expect(html).not.toContain(phrase === "DELETE MY ACCOUNT" ? "ELIMINAR MI CUENTA" : "DELETE MY ACCOUNT");
      const account = (messages as unknown as { Account: Record<string, string> }).Account;
      for (const key of ["deleteWarning", "deleteWhat1", "deleteWhat3", "deleteWhat5", "deleteExportFirst"]) {
        expect(html, key).toContain((account[key] ?? "").replaceAll("'", "&#x27;"));
      }
      // The password field is never prefilled and is not text
      const password = html.match(/<input[^>]*name="currentPassword"[^>]*>/)?.[0] ?? "";
      expect(password).toMatch(/type="password"/);
      expect(password).toMatch(/autoComplete="current-password"|autocomplete="current-password"/i);
      expect(password).not.toMatch(/value=/);
    });
  }

  it("marks the erase button as the dangerous one, apart from the export button", () => {
    const erase = render("en", en, createElement(EraseForm));
    const exportHtml = render("en", en, createElement(ExportForm));
    // The danger variant: a danger outline and danger text, never the filled look of the primary button
    expect(erase.match(/<button[^>]*>/)?.[0]).toMatch(/border-danger/);
    expect(erase.match(/<button[^>]*>/)?.[0]).toMatch(/text-danger/);
    expect(exportHtml.match(/<button[^>]*>/)?.[0]).not.toMatch(/danger/);
  });
});

describe("the export form cannot send twice", () => {
  it("takes a ref lock before the first await and releases it in a finally, so a fast double click sends one request", () => {
    const source = readFileSync(join(import.meta.dirname, "account-data-forms.tsx"), "utf8");
    const send = source.slice(source.indexOf("async function send"), source.indexOf("const guard = useGuardedSubmit((data) => void send(data))"));
    expect(send.indexOf("if (sending.current) return;")).toBeGreaterThan(0);
    expect(send.indexOf("sending.current = true;")).toBeLessThan(send.indexOf("await fetch"));
    expect(send).toMatch(/finally \{\s*sending\.current = false;/);
    expect(source).toContain("useRef(false)");
  });
});

describe("the messages", () => {
  const keys = (value: unknown, prefix = ""): string[] =>
    typeof value === "object" && value !== null
      ? Object.entries(value).flatMap(([key, inner]) => keys(inner, `${prefix}${key}.`))
      : [prefix.slice(0, -1)];

  it("has every new key in both languages, and nothing is left empty", () => {
    for (const namespace of ["Account", "AccountDeleted"] as const) {
      expect(keys((es as Record<string, unknown>)[namespace]).sort()).toEqual(keys((en as Record<string, unknown>)[namespace]).sort());
    }
    const account = (es as { Account: { exportErrors: Record<string, string>; deleteErrors: Record<string, string> } }).Account;
    for (const text of [...Object.values(account.exportErrors), ...Object.values(account.deleteErrors)]) expect(text.length).toBeGreaterThan(10);
  });

  it("covers every error the route and the action can return", async () => {
    const { EXPORT_ERRORS } = await import("@/lib/account-export");
    for (const messages of [es, en]) {
      expect(Object.keys((messages as { Account: { exportErrors: object } }).Account.exportErrors).sort()).toEqual([...EXPORT_ERRORS].sort());
    }
    const source = readFileSync(join(import.meta.dirname, "..", "app", "actions", "account.ts"), "utf8");
    const union = source.match(/export type EraseState = \{\s*error\?:([\s\S]*?);\s*retryMinutes/)?.[1] ?? "";
    const codes = [...union.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]!);
    expect(codes.length).toBeGreaterThan(5);
    for (const messages of [es, en]) {
      expect(Object.keys((messages as { Account: { deleteErrors: object } }).Account.deleteErrors).sort()).toEqual([...codes].sort());
    }
  });

  it("tells the person plainly that an erasure may have finished when the answer was lost", () => {
    for (const [messages, expected] of [
      [es, /no pudimos confirmar/i],
      [en, /could not confirm/i],
    ] as const) {
      const text = (messages as unknown as { Account: { deleteErrors: Record<string, string> } }).Account.deleteErrors.unconfirmed ?? "";
      expect(text).toMatch(expected);
      expect(text).toMatch(/sign in|iniciar sesión/i);
      expect(text).toMatch(/deleted|eliminada/i);
    }
  });

  it("names what stays outside our control in the warning and on the page after the erasure", () => {
    for (const messages of [es, en]) {
      const m = messages as unknown as { Account: Record<string, string>; AccountDeleted: Record<string, string> };
      for (const text of [m.Account.deleteWhat5, m.AccountDeleted.body]) {
        expect(text).toMatch(/hosting|alojamiento/i);
        expect(text).toMatch(/email|correo/i);
        expect(text).toMatch(/network|red de distribución/i);
      }
    }
  });

  it("does not use dashes as punctuation or emoji in the new texts", () => {
    for (const messages of [es, en]) {
      const account = (messages as { Account: Record<string, unknown> }).Account;
      const text = JSON.stringify([
        Object.entries(account).filter(([key]) => /^(export|delete)/.test(key)),
        (messages as { AccountDeleted: object }).AccountDeleted,
      ]);
      expect(text).not.toMatch(/ [-–—] /);
      expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });
});
