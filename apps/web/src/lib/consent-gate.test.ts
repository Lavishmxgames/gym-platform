import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type * as ConsentGate from "./consent-gate";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The consent gate of ADR 0021: the state read decides, a state that cannot be read fails closed, and the routes that must stay open
// (consent screen, sign out, notice, export and erase) do not pass through it.

const mocks = vi.hoisted(() => ({ state: { person: null, consent: "granted" } as { person: unknown; consent: string }, redirect: vi.fn(), reads: vi.fn() }));

vi.mock("@/lib/shell-person", () => ({
  loadShellState: async () => {
    mocks.reads();
    return mocks.state;
  },
}));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es" }));

type ActualGate = typeof ConsentGate;
// The setup file lets everybody pass in the page tests, here the real gate is under test
const { requireConsent, assertConsent, requireConsentForAction, ConsentUnreadableError, isConsentPath, CONSENT_PATH, PATHNAME_HEADER } = await vi.importActual<ActualGate>("./consent-gate");

beforeEach(() => {
  mocks.redirect.mockReset();
  mocks.reads.mockReset();
  mocks.state = { person: null, consent: "granted" };
});

describe("requireConsent", () => {
  it("lets a person with the consent through, with one read and no redirect", async () => {
    await expect(requireConsent("es")).resolves.toBeUndefined();
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(mocks.reads).toHaveBeenCalledTimes(1);
  });

  it("sends a person without the consent (NULL) to the consent screen, in their language", async () => {
    mocks.state = { person: null, consent: "missing" };
    await requireConsent("en");
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/consent", locale: "en" });
    expect(CONSENT_PATH).toBe("/app/consent");
  });

  it("fails closed when the state cannot be read: it throws, it never passes", async () => {
    mocks.state = { person: null, consent: "unknown" };
    await expect(requireConsent("es")).rejects.toBeInstanceOf(ConsentUnreadableError);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("fails closed on a signed out state too: a page calls the gate after its own login redirect, so it is an inconsistency", async () => {
    mocks.state = { person: null, consent: "signed_out" };
    await expect(requireConsent("es")).rejects.toBeInstanceOf(ConsentUnreadableError);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});

describe("the consent path", () => {
  it.each(["/es/app/consent", "/en/app/consent", "/en/app/consent/", "/app/consent"])("is the consent screen: %s", (path) => {
    expect(isConsentPath(path)).toBe(true);
  });

  it.each(["/es/app", "/es/app/consent/x", "/es/app/consentx", "/es/app/account", "/es/privacy", "/es/app/consent.x", "//evil/app/consent", "", null, undefined])("is not: %s", (path) => {
    expect(isConsentPath(path)).toBe(false);
  });

  it("has a header name that is the same in the proxy and the layout", () => {
    expect(PATHNAME_HEADER).toBe("x-gym-pathname");
    expect(readFileSync(join(import.meta.dirname, "..", "proxy.ts"), "utf8")).toMatch(/headers\.set\(PATHNAME_HEADER, original\.nextUrl\.pathname\)/);
  });
});

const root = join(import.meta.dirname, "..");
const appRoot = join(root, "app", "[locale]", "app");
const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    out.push(path);
    if (statSync(path).isDirectory()) walk(path, out);
  }
  return out;
};
const rel = (path: string) => relative(root, path).split(sep).join("/");
const everything = walk(appRoot);
/** The source without comments, so a line that only talks about the gate does not count as calling it */
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/([^:"'`])\/\/.*$/gm, "$1");

describe("every private page runs the gate", () => {
  const pages = everything.filter((path) => /(^|[\\/])page\.tsx$/.test(path)).map(rel);
  // The consent screen is the way out of the gate, the old settings page only redirects to the account page, which has it
  const open = ["app/[locale]/app/consent/page.tsx", "app/[locale]/app/settings/page.tsx"];

  it("found the pages", () => {
    expect(pages.length).toBeGreaterThan(15);
  });

  it.each(pages.filter((page) => !open.includes(page)))("%s calls requireConsent as a statement, after its login redirect and before any read", (page) => {
    const source = code(readFileSync(join(root, page), "utf8"));
    expect(source).toContain('import { requireConsent } from "@/lib/consent-gate"');
    const login = source.indexOf('redirect({ href: "/login", locale })');
    const gate = source.search(/^ {2}await requireConsent\(locale\);\s*$/m);
    expect(login).toBeGreaterThan(-1);
    expect(gate).toBeGreaterThan(login);
    // A query or a helper that loads data (not translations or the locale) comes after the gate
    const read = /\.from\(|\.rpc\(|await (?!getTranslations|getFormatter|getLocale|getTimeZone|getNow)(?:load|fetch|get|read|list)[A-Z]\w*\(/g;
    read.lastIndex = login;
    const first = read.exec(source);
    if (first) expect(gate, first[0]).toBeLessThan(first.index);
  });

  it("has no route handler, default, template or parallel route under /app that could skip the gate, except the export", () => {
    const allowed = ["app/[locale]/app/account/export/route.ts", "app/[locale]/app/account/export/route.test.ts"];
    const strange = everything.map(rel).filter((path) => /(^|\/)(route|default|template)\.tsx?$|(^|\/)@[^/]+(\/|$)|\(\.+\)/.test(path) && !allowed.includes(path));
    expect(strange).toEqual([]);
  });
});

describe("the layout and the routes that stay open", () => {
  const layout = readFileSync(join(root, "app", "[locale]", "app", "layout.tsx"), "utf8");

  it("redirects from the layout, fails closed and does not redirect from the consent screen", () => {
    expect(layout).toMatch(/loadShellState/);
    expect(layout).toMatch(/consent === "unknown"[\s\S]*ConsentUnavailable/);
    expect(layout).toMatch(/isConsentPath\(pathname\)/);
    expect(layout).toMatch(/redirect\(\{ href: CONSENT_PATH, locale \}\)/);
  });

  it("does not gate the export and erase routes, sign out or the public notice", () => {
    for (const file of ["app/[locale]/app/account/export/route.ts", "app/actions/account.ts", "app/actions/auth.ts", "app/[locale]/privacy/page.tsx"]) {
      expect(readFileSync(join(root, file), "utf8"), file).not.toMatch(/consent-gate|requireConsent|loadShellState/);
    }
  });

  it("keeps the export route as a route handler, which no layout wraps", () => {
    expect(readdirSync(join(root, "app", "[locale]", "app", "account", "export"))).toContain("route.ts");
  });

  it("never writes the consent anywhere but the RPC: no metadata, no service key, no admin call", () => {
    const sources = ["app/actions/consent.ts", "lib/consent-gate.ts", "lib/shell-person.ts", "components/consent-form.tsx"].map((file) => readFileSync(join(root, file), "utf8")).join("\n");
    expect(sources).not.toMatch(/updateUser|admin\.|SERVICE_ROLE|service_role|user_metadata|raw_user_meta_data|\.update\(|\.insert\(|\.upsert\(/);
    expect(readFileSync(join(root, "app/actions/consent.ts"), "utf8")).toMatch(/rpc\("record_privacy_consent"/);
  });
});

describe("assertConsent, the check of the write actions (issue 183)", () => {
  it("lets a person with the consent write: null, one cached read, no redirect", async () => {
    expect(await assertConsent()).toBeNull();
    expect(mocks.reads).toHaveBeenCalledTimes(1);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("refuses a person without the consent with a fixed code, and does not redirect (no loop, the form shows the message)", async () => {
    mocks.state = { person: null, consent: "missing" };
    expect(await assertConsent()).toBe("consent_required");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("fails closed when the state cannot be read", async () => {
    mocks.state = { person: null, consent: "unknown" };
    expect(await assertConsent()).toBe("unavailable");
  });

  it("sends a signed out request to log in and still refuses, so the write cannot go on if the redirect returns", async () => {
    mocks.state = { person: null, consent: "signed_out" };
    expect(await assertConsent()).toBe("unavailable");
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
  });

});

describe("requireConsentForAction, for the actions that only redirect", () => {
  it("passes with the consent", async () => {
    await expect(requireConsentForAction()).resolves.toBeUndefined();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("opens the consent screen without it, and does not go on even if the redirect returns", async () => {
    mocks.state = { person: null, consent: "missing" };
    await expect(requireConsentForAction()).rejects.toBeInstanceOf(ConsentUnreadableError);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/app/consent", locale: "es" });
  });

  it("sends a signed out request to login, not to the consent screen, and never lets the action go on", async () => {
    mocks.state = { person: null, consent: "signed_out" };
    mocks.redirect.mockImplementation(() => {
      throw new Error("NEXT_REDIRECT");
    });
    await expect(requireConsentForAction()).rejects.toThrow("NEXT_REDIRECT");
    expect(mocks.redirect).toHaveBeenCalledTimes(1);
    expect(mocks.redirect).toHaveBeenCalledWith({ href: "/login", locale: "es" });
    // If the redirect returns, the answer is still a refusal
    mocks.redirect.mockReset();
    await expect(requireConsentForAction()).rejects.toBeInstanceOf(ConsentUnreadableError);
  });

  it("throws on an unreadable state, with no redirect", async () => {
    mocks.state = { person: null, consent: "unknown" };
    await expect(requireConsentForAction()).rejects.toBeInstanceOf(ConsentUnreadableError);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});

describe("every server action that writes runs assertConsent first", () => {
  // Actions that must NOT be gated, with the reason: the person has to get out (sign out, export, erase), sign in or up before there is a
  // profile, and the consent action is how the consent gets recorded. Password and email changes are account security, not health data
  const open: Record<string, string> = {
    "app/actions/account.ts": "export, erase, password and email: the way out and account security (ADR 0021)",
    "app/actions/auth.ts": "sign in, sign up, reset and sign out: there is no consent yet",
    "app/actions/consent.ts": "it records the consent",
    "app/actions/second-factor.ts": "the code of the second step of sign in: the consent screen comes after it (ADR 0041)",
  };
  const files = walk(join(root, "app")).filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path));
  const serverFiles = files.filter((path) => /^\s*["']use server["']/.test(readFileSync(path, "utf8"))).map(rel);

  it("found the action files and every allowed one still exists", () => {
    expect(serverFiles.length).toBeGreaterThanOrEqual(10);
    for (const file of Object.keys(open)) expect(serverFiles, file).toContain(file);
  });

  it("finds no server action outside app/actions", () => {
    expect(serverFiles.filter((file) => !file.startsWith("app/actions/"))).toEqual([]);
  });

  it.each(serverFiles.filter((file) => !(file in open)))("%s calls the check as the first statement of each exported action", (file) => {
    const source = code(readFileSync(join(root, file), "utf8"));
    const starts = [...source.matchAll(/^export async function (\w+)\([^\n]*\{$/gm)];
    expect(starts.length).toBeGreaterThan(0);
    // Every export of a function is one the scan matched, so a signature on several lines cannot be skipped
    expect(source.match(/^export async function/gm)?.length ?? 0).toBe(starts.length);
    // No generator and no re-export that would hide an action from the scan
    expect(source.match(/^export\s*[{*]|export async function\s*\*/gm) ?? []).toEqual([]);
    // No other way to export an action that this scan would not see
    expect(source.match(/^export (?:default |const |let |var |function )/gm) ?? []).toEqual([]);
    for (const start of starts) {
      const body = source.slice(start.index! + start[0].length).split("\n").slice(1, 3).join("\n");
      expect(body, start[1]).toMatch(/^ {2}(?:const refusal = await assertConsent\(\);\n {2}if \(refusal\) return \{ error: refusal \};|await requireConsentForAction\(\);)/);
    }
    expect(source).toContain('from "@/lib/consent-gate"');
  });
});
