/**
 * Detector behind apps/web/src/default-passwords.test.ts (docs/admin-access.md). It is a test helper: no code of the app imports it.
 * It reports the line and the kind of a finding, never the value. Every pattern has bounded repeats and runs on one line at a time,
 * so a very long line cannot cause catastrophic backtracking (the test has a case for it).
 */

export type Hit = { line: number; kind: string };

/** Passwords that ship with software or that everybody tries first. Compared in lower case against a whole value */
const COMMON_DEFAULTS = new Set([
  "password", "passw0rd", "pass", "pw", "admin", "administrator", "root", "changeme", "change-me", "changeit", "default",
  "secret", "letmein", "welcome", "qwerty", "1234", "123456", "12345678", "123456789", "test", "temp", "temporary", "postgres", "supabase",
]);

/** The only literal placeholders accepted, besides the shapes below */
const PLACEHOLDER_WORDS = new Set(["your-password", "your_password"]);

/**
 * A value that stands for a real one: empty, a <placeholder>, `${NAME}`, `${{ secrets.X }}`, `{{ template }}`, `$NAME` in upper case
 * or `$(command)`. A lower case `$name` is NOT accepted: in a quoted string it is a literal that starts with a dollar sign.
 */
export function isPlaceholder(value: string): boolean {
  const v = value.trim();
  return (
    v === "" ||
    PLACEHOLDER_WORDS.has(v.toLowerCase()) ||
    /^<[^<>]{0,80}>$/.test(v) ||
    /^\$\{\{[^}]{0,120}\}\}$/.test(v) ||
    /^\{\{[^}]{0,120}\}\}$/.test(v) ||
    /^\$\{[A-Za-z_][A-Za-z0-9_.]{0,60}(?::?[-?+=][^}]{0,60})?\}$/.test(v) ||
    /^\$[A-Z_][A-Z0-9_]{0,60}$/.test(v) ||
    /^\$\([^)]{0,120}\)$/.test(v)
  );
}

export const isTestFile = (name: string) => /\.(test|spec)\.(ts|tsx|mts|cts|mjs|js|jsx)$/.test(name) || /(^|\/)(e2e|__tests__|testing)\//.test(name);
export const isDoc = (name: string) => /\.(md|mdx)$/.test(name);
export const isLock = (name: string) => /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/.test(name);
export const isMessages = (name: string) => /(^|\/)messages\//.test(name);
/** Text files that can hold code or configuration. JSON files are not scanned on purpose: the i18n messages are full of the word password */
export const isCode = (name: string) =>
  /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|ya?ml|sh|sql|toml|env|conf|ini|txt|properties)$/.test(name) || /(^|\/)(\.env[^/]*|Dockerfile[^/]*)$/.test(name);
/** Files where `KEY=value`, `KEY: value` and `ENV KEY value` lines are configuration. In code a bare word is not a literal */
const isEnvStyle = (name: string) => /\.(ya?ml|sh|toml|env|conf|ini|txt|properties)$/.test(name) || /(^|\/)(\.env[^/]*|Dockerfile[^/]*)$/.test(name);

const KEYWORD = "(?:password|passwd|pwd|passphrase)";

// 1. A key that ends in password, then : or = (an optional type annotation is fine), then a quoted literal. A dash before the word is skipped
// (`"current-password"` is an autocomplete value). When a quote closes the key it must touch the separator, so a ternary such as
// `x ? "wrong_password" : "other"` is not a key. passwordVar, PASSWORD_FILE, PASSWORD_HASH and the like do not match: the key must END here
const QUOTED = new RegExp(
  `(?<!-)${KEYWORD}(?:["'\`](?::=|=|:)|\\s*(?::\\s*[A-Za-z_][A-Za-z0-9_<>\\[\\]| ]{0,40}\\s*=|:=|=|:))\\s*(?:"([^"]*)"|'([^']*)'|\`([^\`]*)\`)`,
  "gi",
);
// 2. The same key in an env, shell, yaml, ini or Docker file: `KEY=value`, `KEY: value`, `export KEY=value`, `- KEY=value`, `ENV KEY=value`, `ENV KEY value`
const ENV_LINE = new RegExp(`^\\s*(?:export\\s+|-\\s+|ENV\\s+|ARG\\s+)?[A-Za-z0-9_.-]{0,60}?${KEYWORD}\\s*(?:[:=]\\s*|\\s+(?=\\S))(.*)$`, "i");
const DOCKER_SPACE = new RegExp(`^\\s*(?:ENV|ARG)\\s+[A-Za-z0-9_]{0,60}?${KEYWORD}\\s+(\\S.*)$`, "i");
// 3. SQL: the word password followed by a quoted literal (CREATE or ALTER ROLE or USER, WITH PASSWORD, ENCRYPTED PASSWORD)
const SQL_PASSWORD = /\bpassword\s+'([^'\n]{0,200})'/gi;
// 4. A connection URL with user:password@host, also with an empty user (an empty user before the colon), and a password in the query string
const URL_CREDENTIALS = /\b[a-z][a-z0-9+.-]{1,15}:\/\/[^\s/@:"'`?#]{0,100}:([^\s/@"'`]{1,200})@/gi;
const URL_QUERY = /[?&;](?:password|passwd|pwd)=([^&\s"'`#]{1,200})/gi;
// 5. In documents: "temporary password is `value`", "default admin password: **value**", "password for admin is value", "contraseña temporal es: valor"
const DOC_EN = /\b(?:temporary|temp|default|initial|shared|factory)(?:\s+\w{1,20}){0,2}?\s+password(?:\s+for\s+\S{1,40})?\s*(?:(?:is|was)\s*:?|=|:)\s*/gi;
const DOC_ES = /contraseñas?\s+(?:temporal|por\s+defecto|inicial|compartida|de\s+fábrica)(?:\s+\w{1,20}){0,2}?\s*(?:(?:es|era|fue)\s*:?|=|:)\s*/giu;

const kindOf = (value: string) => (COMMON_DEFAULTS.has(value.toLowerCase()) ? "common default password" : "password literal");

/** The value that follows a document phrase: in backticks, quotes, bold, or a bare word that looks like a secret (digit or symbol) */
function docValue(rest: string): string | null {
  for (const [open, close] of [["`", "`"], ["**", "**"], ['"', '"'], ["'", "'"], ["“", "”"], ["«", "»"]] as const) {
    if (rest.startsWith(open)) {
      const end = rest.indexOf(close, open.length);
      return end === -1 ? null : rest.slice(open.length, end);
    }
  }
  const word = (/^[^\s,;)]{1,200}/.exec(rest)?.[0] ?? "").replace(/[.:]+$/, "");
  // Prose such as "is set by the owner" must stay clean: a bare word counts only when it has a digit or a symbol
  return word.length >= 6 && /[0-9!@#$%^&*_]/.test(word) ? word : null;
}

function strip(value: string): string {
  const v = value.trim();
  const quote = /^["'`]/.exec(v)?.[0];
  if (quote) {
    const end = v.indexOf(quote, 1);
    return end === -1 ? v.slice(1) : v.slice(1, end);
  }
  const hash = v.indexOf(" #");
  return (hash === -1 ? v : v.slice(0, hash)).trim();
}

function scanCodeLine(text: string, envStyle: boolean, hits: string[]): void {
  for (const m of text.matchAll(QUOTED)) {
    const value = m[1] ?? m[2] ?? m[3] ?? "";
    if (!isPlaceholder(value)) hits.push(kindOf(value));
  }
  if (envStyle) {
    const m = ENV_LINE.exec(text);
    if (m && m[1] !== undefined) {
      const value = strip(m[1]);
      if (!isPlaceholder(value)) hits.push(kindOf(value));
    }
    const d = DOCKER_SPACE.exec(text);
    if (d && d[1] !== undefined && !isPlaceholder(strip(d[1]))) hits.push(kindOf(strip(d[1])));
  }
  for (const m of text.matchAll(SQL_PASSWORD)) {
    if (!isPlaceholder(m[1] ?? "")) hits.push(kindOf(m[1] ?? ""));
  }
}

function scanUrlLine(text: string, hits: string[]): void {
  for (const m of text.matchAll(URL_CREDENTIALS)) {
    if (!isPlaceholder(m[1] ?? "")) hits.push("password inside a URL");
  }
  for (const m of text.matchAll(URL_QUERY)) {
    if (!isPlaceholder(m[1] ?? "")) hits.push("password inside a URL");
  }
}

function scanDocLine(text: string, hits: string[]): void {
  for (const re of [DOC_EN, DOC_ES]) {
    for (const m of text.matchAll(re)) {
      const value = docValue(text.slice((m.index ?? 0) + m[0].length));
      if (value !== null && !isPlaceholder(value)) hits.push("password value in a document");
    }
  }
}

/** What the guard reports for one file. Places and kinds only, never values */
export function findPasswordLiterals(name: string, text: string): Hit[] {
  const out: Hit[] = [];
  const lines = text.split("\n");
  let fenced = false;
  lines.forEach((text, index) => {
    const hits: string[] = [];
    if (isDoc(name)) {
      if (/^\s*(```|~~~)/.test(text)) {
        fenced = !fenced;
        return;
      }
      scanUrlLine(text, hits);
      // A fenced block is code or configuration: the same rules as a code file apply, with the env style ones too
      if (fenced) scanCodeLine(text, true, hits);
      else scanDocLine(text, hits);
    } else if (isCode(name)) {
      scanCodeLine(text, isEnvStyle(name), hits);
      scanUrlLine(text, hits);
    }
    for (const kind of new Set(hits)) out.push({ line: index + 1, kind });
  });
  return out;
}

// The Admin API of the auth service creates users and sets passwords with the service key. The app has no service key (ADR 0011) and no
// script of the repository uses it. The names are built from pieces so this file does not trip its own check
const ADMIN_NAMES = [["create", "User"], ["update", "User", "ById"], ["auth", "/v1/admin/", "users"]].map((parts) => parts.join(""));
const ADMIN_API = new RegExp(`(?:${ADMIN_NAMES.map((n) => n.replace(/[/]/g, "\\/")).join("|")})`, "g");

/** Lines that name the Admin API calls (call, destructuring, optional chaining, generics, bracket access or a REST path) */
export function findAdminApiUse(text: string): number[] {
  const lines: number[] = [];
  text.split("\n").forEach((line, index) => {
    ADMIN_API.lastIndex = 0;
    if (ADMIN_API.test(line)) lines.push(index + 1);
  });
  return lines;
}
