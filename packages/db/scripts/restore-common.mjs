// The pure parts of the restore check (restore-check.mjs, docs/backups.md), unit tested in src/restore-check.test.ts.

/** Roles a Supabase dump may grant to or own objects with. The disposable cluster creates them without login. `postgres` is its superuser */
export const SUPABASE_ROLES = ["anon", "authenticated", "service_role", "authenticator", "supabase_admin", "supabase_auth_admin", "dashboard_user"];

/** Tables that change by only signing in or exporting. A difference with the source is reported and does not fail the check */
export const VOLATILE_TABLES = [
  "auth.audit_log_entries",
  "auth.flow_state",
  "auth.mfa_amr_claims",
  "auth.mfa_challenges",
  "auth.one_time_tokens",
  "auth.refresh_tokens",
  "auth.saml_relay_states",
  "auth.sessions",
  "public.auth_attempts",
];

/** Quoted text after these words is the name of a database object. Any other quoted text may be a stored value and is hidden */
const NAMED = /\b(role|schema|extension|relation|table|function|type|constraint|column)\s+$/i;

/**
 * An error message of PostgreSQL without anything that could be personal data. Key details are hidden. Only the quoted name of a database
 * object is kept: from the first other quote on, also an unclosed or a nested one, the rest of the line is hidden
 */
export function redactMessage(message) {
  const text = String(message).replace(/\(.*\)=\(.*\)/, "(...)=(...)");
  const quote = /["']/g;
  for (let match = quote.exec(text); match; match = quote.exec(text)) {
    const name = match[0] === '"' && NAMED.test(text.slice(0, match.index)) ? /^"[A-Za-z0-9_.-]+"(?![A-Za-z0-9_])/.exec(text.slice(match.index)) : null;
    if (!name) return `${text.slice(0, match.index)}"..."`;
    quote.lastIndex = match.index + name[0].length;
  }
  return text;
}

/** One file and, at most, --compare. Anything else is refused, so a mistyped option never ends in an OK without comparing. null when wrong */
export function parseRestoreArgs(args) {
  const rest = args.filter((a) => a !== "--");
  const files = rest.filter((a) => !a.startsWith("-"));
  const flags = rest.filter((a) => a.startsWith("-"));
  if (files.length !== 1 || flags.some((flag) => flag !== "--compare")) return null;
  return { file: files[0], compare: flags.length > 0 };
}

/**
 * The errors of a pg_restore run, as safe lines. Only the first line of each error is kept: DETAIL, CONTEXT and "Command was" can hold rows.
 * Returns the distinct messages with how many times each one appeared
 */
export function parseRestoreErrors(stderr) {
  const counts = new Map();
  for (const line of String(stderr).split(/\r?\n/)) {
    const match = /^pg_restore: error: (.*)$/.exec(line);
    if (!match) continue;
    const message = redactMessage(match[1].replace(/^could not execute query: ERROR:\s*/, ""));
    counts.set(message, (counts.get(message) ?? 0) + 1);
  }
  return [...counts].map(([message, count]) => ({ message, count }));
}

/** Tables that must be compared: all of public and drizzle, and the accounts */
const isEssential = (name) => name.startsWith("public.") || name.startsWith("drizzle.") || name === "auth.users" || name === "auth.identities";

/**
 * Decides if a restored copy is good. `restored` and `source` are summaries: { tables: { "schema.name": rows }, facts: { name: number },
 * noRls: [table] }. Without a source only the copy itself is judged. Returns { problems, notes, compared }, with names and counts only.
 * `compared` is how many tables were read on both sides
 */
export function judgeRestore(restored, source = null) {
  const problems = [];
  const notes = [];
  const publicTables = Object.keys(restored.tables).filter((name) => name.startsWith("public."));
  if (publicTables.length === 0) problems.push("the copy has no table in the public schema");
  if (!restored.tables["auth.users"] && restored.tables["auth.users"] !== 0) problems.push("the copy has no auth.users table");
  if (!restored.facts.migrations) problems.push("the copy has no applied migration");
  if (restored.noRls.length > 0) problems.push(`tables of public without row level security: ${restored.noRls.join(", ")}`);
  if (!source) {
    if (restored.tables["auth.users"] === 0) notes.push("the copy has no account, check that this is expected");
    return { problems, notes, compared: 0 };
  }

  for (const [name, rows] of Object.entries(source.tables)) {
    const copy = restored.tables[name];
    if (copy === undefined) problems.push(`${name} is in the source and not in the copy`);
    else if (copy !== rows) {
      const difference = `${name}: source ${rows}, copy ${copy}`;
      if (VOLATILE_TABLES.includes(name)) notes.push(`expected to change by itself, ${difference}`);
      else problems.push(difference);
    }
  }
  // A table the source role cannot read is not in its summary: it was NOT compared, and that is never silent
  for (const name of Object.keys(restored.tables)) {
    if (source.tables[name] === undefined) (isEssential(name) ? problems : notes).push(`${name} was not compared: it is not in the source or cannot be read there`);
  }
  for (const [name, value] of Object.entries(source.facts)) {
    if (restored.facts[name] !== value) problems.push(`${name}: source ${value}, copy ${restored.facts[name]}`);
  }
  const compared = Object.keys(restored.tables).filter((name) => source.tables[name] !== undefined).length;
  return { problems, notes, compared };
}
