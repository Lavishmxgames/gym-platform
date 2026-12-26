import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Guards for the data leak review (issue 41, docs/security.md). Health data and personal identifiers must not leave through a log, a thrown
 * error, an error response, a third party script or a source map. The scan reads the source text, it does not run the app.
 */

// Scope: the web app source (apps/web/src). packages/shared holds schemas and helpers with no logging, the guard below checks that too.
const SRC = fileURLToPath(new URL(".", import.meta.url));
const ROOT = fileURLToPath(new URL("..", import.meta.url));

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

const SHARED = fileURLToPath(new URL("../../../packages/shared/src/", import.meta.url));
const sharedFiles = sourceFiles(SHARED).map((path) => ({ name: `shared/${relative(SHARED, path).replaceAll("\\", "/")}`, text: readFileSync(path, "utf8") }));

const files = sourceFiles(SRC).map((path) => ({ name: relative(SRC, path).replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));

/** Text of a call, from its opening parenthesis to the matching one, so a call that spans lines is read whole */
function callsOf(text: string, callee: RegExp): { call: string; args: string }[] {
  const out: { call: string; args: string }[] = [];
  for (const match of text.matchAll(new RegExp(callee.source, "g"))) {
    const open = (match.index ?? 0) + match[0].length - 1;
    let depth = 0;
    let end = open;
    for (; end < text.length; end += 1) {
      if (text[end] === "(") depth += 1;
      if (text[end] === ")") depth -= 1;
      if (depth === 0) break;
    }
    out.push({ call: text.slice(match.index, end + 1), args: text.slice(open + 1, end).replace(/\s+/g, " ").trim() });
  }
  return out;
}

const CONSOLE = /console\.(?:log|info|warn|error|debug|trace|dir)\(/;

/**
 * Every argument a console call may print, by file. All are fixed words, counters, error codes or error names. A value that holds user input,
 * a row or an error message is never on this list. Adding to it needs a written reason.
 */
const LOG_ALLOWLIST: Record<string, { args: string; why: string }[]> = {
  "app/api/csp-report/route.ts": [
    { args: '"csp reports suppressed", logged - MAX_LOGS_PER_MINUTE', why: "a count" },
    { args: '"csp violation", JSON.stringify(summary)', why: "summary holds only a directive name and uris without query, with ids masked" },
  ],
  "app/[locale]/app/account/export/route.ts": [{ args: '"account export refused", result.error.code ?? "no code"', why: "an error code, never the message or the details" }],
  "lib/block-trace.ts": [{ args: '"block failed", { block, code }', why: "a block name and a checked error code" }],
  "proxy.ts": [{ args: '"session refresh failed", error instanceof Error ? error.name : "unknown error"', why: "the kind of error, not its message" }],
};

describe("logs carry no data", () => {
  it("finds source files to scan", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it("prints only the arguments of the allowlist", () => {
    const bad: string[] = [];
    for (const f of files) {
      const allowed = (LOG_ALLOWLIST[f.name] ?? []).map((entry) => entry.args);
      const seen = new Map<string, number>();
      for (const { args } of callsOf(f.text, CONSOLE)) {
        seen.set(args, (seen.get(args) ?? 0) + 1);
        // Each allowlist entry covers exactly one call: a second identical call needs its own entry
        if (!allowed.includes(args) || (seen.get(args) ?? 0) > allowed.filter((a) => a === args).length) bad.push(`${f.name}: console(${args.slice(0, 80)})`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("has no console reference that is not a direct call, and no other way to write to the output", () => {
    const bad: string[] = [];
    for (const f of [...files, ...sharedFiles]) {
      const direct = (f.text.match(/\bconsole\.(?:log|info|warn|error|debug|trace|dir)\(/g) ?? []).length;
      const all = (f.text.match(/\bconsole\b/g) ?? []).length;
      // Words in comments and strings also match, so only a file with more references than direct calls is read by a person
      if (all > direct && /(?:=|\(|,|\[)\s*(?:globalThis\.|window\.|self\.)?console\b(?!\.(?:log|info|warn|error|debug|trace|dir)\()|console\s*\[|(?:globalThis|window|self)\.console/.test(f.text)) bad.push(`${f.name}: console used in another way`);
      if (/process\.std(?:out|err)\.write|\bstd(?:out|err)\.write\(/.test(f.text)) bad.push(`${f.name}: writes to the output`);
      if (f.name.startsWith("shared/") && direct > 0) bad.push(`${f.name}: logs`);
    }
    expect(bad).toEqual([]);
  });

  it("sees an aliased console (self check)", () => {
    const re = /(?:=|\(|,|\[)\s*(?:globalThis\.|window\.|self\.)?console\b(?!\.(?:log|info|warn|error|debug|trace|dir)\()|console\s*\[|(?:globalThis|window|self)\.console/;
    for (const code of ["const log = console.error;", 'console["error"](x)', "globalThis.console.log(x)", "run(console)"]) expect(re.test(code), code).toBe(true);
    expect(re.test("console.error('x');")).toBe(false);
  });

  it("has no stale allowlist entry and every entry has a reason", () => {
    for (const [name, entries] of Object.entries(LOG_ALLOWLIST)) {
      const file = files.find((f) => f.name === name);
      expect(file, `${name} exists`).toBeDefined();
      const found = callsOf(file?.text ?? "", CONSOLE).map((c) => c.args);
      for (const entry of entries) {
        expect(entry.why.length).toBeGreaterThan(5);
        expect(found, `${name} still logs ${entry.args}`).toContain(entry.args);
      }
    }
  });

  it("never logs an error message, details or hint, a body, form data, a row or a header", () => {
    const bad: string[] = [];
    for (const f of files) {
      for (const { args } of callsOf(f.text, CONSOLE)) {
        if (/\.(message|details|hint|stack)\b|formData|FormData|request\.|\bbody\b|\bdata\b|\brow\b|headers|cookie/i.test(args)) bad.push(`${f.name}: ${args.slice(0, 80)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("detects a log of input (self check)", () => {
    expect(callsOf("console.error('x', error.message);", CONSOLE).map((c) => c.args)).toEqual(["'x', error.message"]);
    expect(callsOf("a(); console.log(\n  'x',\n  fn(1),\n);", CONSOLE).map((c) => c.args)).toEqual(["'x', fn(1),"]);
  });
});

describe("thrown errors carry no data", () => {
  it("throws only fixed messages, never a template, a concatenation or an error of the database", () => {
    const bad: string[] = [];
    for (const f of files) {
      for (const { args } of callsOf(f.text, /throw new (?:\w*Error)\(/)) {
        if (args !== "" && !/^"[^"$`+]*",?$/.test(args) && !/^'[^'$`+]*',?$/.test(args)) bad.push(`${f.name}: throw ${args.slice(0, 80)}`);
      }
      if (/throw\s+(?:error|err|result\.error|\w+Error)\s*;/.test(f.text)) bad.push(`${f.name}: rethrows an error it did not build`);
    }
    expect(bad).toEqual([]);
  });
});

describe("responses carry no database text", () => {
  it("never puts an error message, details or hint into a response body or a redirect", () => {
    const bad: string[] = [];
    for (const f of files) {
      for (const { args } of callsOf(f.text, /(?:Response\.json|NextResponse\.json|new Response|new NextResponse|redirect|return \{ ?error:|JSON\.stringify)\(/)) {
        if (/\b(?:error|err|result\.error|failure)\.(?:message|details|hint|stack)\b/.test(args)) bad.push(`${f.name}: ${args.slice(0, 80)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("returns an error code, not an error message, from the server actions", () => {
    const bad: string[] = [];
    for (const f of files.filter((file) => file.name.startsWith("app/actions/"))) {
      if (/\berror:\s*[A-Za-z_.]*(?:error|err)\.(?:message|details|hint)\b/.test(f.text)) bad.push(f.name);
      if (/\bmessage:\s*[A-Za-z_.]*(?:error|err)\.(?:message|details|hint)\b/.test(f.text)) bad.push(f.name);
    }
    expect(bad).toEqual([]);
  });
});

describe("nothing else carries data out of the app", () => {
  it("has no analytics, error reporting or third party script", () => {
    const bad: string[] = [];
    for (const f of files) {
      if (/@vercel\/(?:analytics|speed-insights)|@sentry|posthog|mixpanel|amplitude|googletagmanager|google-analytics|gtag\(|next\/script|<script\b|dangerouslySetInnerHTML/i.test(f.text)) bad.push(f.name);
    }
    // The CAPTCHA widget loads from its own helper, see docs/security.md. It is the only script and carries no data of ours
    expect(bad.filter((name) => name !== "lib/turnstile.ts" && name !== "components/turnstile.tsx")).toEqual([]);
  });

  it("does not depend on an analytics or error reporting package", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
    const names = Object.keys(pkg.dependencies ?? {});
    expect(names.filter((name) => /analytics|sentry|posthog|mixpanel|amplitude|datadog|logrocket|hotjar|speed-insights/i.test(name))).toEqual([]);
  });

  it("does not publish source maps of the browser code", () => {
    const config = readFileSync(join(ROOT, "next.config.mjs"), "utf8");
    expect(config).not.toMatch(/productionBrowserSourceMaps\s*:\s*true/);
    expect(config).not.toMatch(/withSentry|sentry/i);
  });

  it("keeps the error page from showing the error", () => {
    const page = readFileSync(join(SRC, "app/[locale]/error.tsx"), "utf8");
    expect(page).not.toMatch(/\berror\.(message|stack|digest)\b/);
    expect(page).toMatch(/ErrorPage\(\{ reset \}/);
  });
});
