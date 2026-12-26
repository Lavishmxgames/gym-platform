// A static scan of the body of a SECURITY DEFINER function, used by definer-scope.test.ts.
// It is a HEURISTIC and an inventory aid: it reads the text of the body. It does not prove the behaviour. Tests that call
// each function as different people belong to the deeper hardening, issue 63.

/** What ties a body to the caller: the session identity, the role helpers, or a helper that already uses them */
const CALLER = /auth\.uid\s*\(\s*\)|app\.is_(admin|coach)\s*\(|app\.(coach_can|can_read_program|can_write_program|user_of_workout_log)\s*\(/i;

/** Verbs that change data, structure, rights or session settings, or run text built at run time */
const WRITES = /\b(INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALTER|CREATE|GRANT|REVOKE|COPY|MERGE|CALL|EXECUTE|PERFORM)\b|\bset_config\s*\(/i;

// FOR UPDATE, FOR NO KEY UPDATE, FOR SHARE and FOR KEY SHARE only lock rows, they do not write
const ROW_LOCK = /\bFOR\s+(NO\s+KEY\s+)?(UPDATE|SHARE)\b|\bFOR\s+KEY\s+SHARE\b/gi;

/**
 * Removes comments and the text of string literals, so a word inside them counts for nothing. It walks the text once, so a
 * `--` inside a string is part of the string and a quote inside a comment is part of the comment.
 */
export function stripNoise(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    if (rest.startsWith("--")) {
      const end = src.indexOf("\n", i);
      i = end === -1 ? src.length : end;
    } else if (rest.startsWith("/*")) {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 2;
      out += " ";
    } else if (src[i] === "'") {
      // '' inside a string is an escaped quote
      let j = i + 1;
      while (j < src.length && !(src[j] === "'" && src[j + 1] !== "'")) j += src[j] === "'" ? 2 : 1;
      i = j + 1;
      out += "''";
    } else {
      const tag = /^\$([A-Za-z_]\w*)?\$/.exec(rest);
      if (tag) {
        const end = src.indexOf(tag[0], i + tag[0].length);
        i = end === -1 ? src.length : end + tag[0].length;
        out += "''";
      } else {
        out += src[i];
        i += 1;
      }
    }
  }
  return out;
}

export type DefinerScan = {
  /** The body names the caller (auth.uid() or a caller helper) outside comments and strings */
  hasCaller: boolean;
  /** The body has a verb that writes or runs built text */
  writes: boolean;
  /** A write comes in a statement before the first statement that names the caller. The same statement is fine */
  writesBeforeCaller: boolean;
};

export function scanDefiner(src: string): DefinerScan {
  const statements = stripNoise(src)
    .replace(ROW_LOCK, " ")
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
  const caller = statements.findIndex((statement) => CALLER.test(statement));
  const write = statements.findIndex((statement) => WRITES.test(statement));
  return {
    hasCaller: caller !== -1,
    writes: write !== -1,
    writesBeforeCaller: write !== -1 && (caller === -1 || caller > write),
  };
}
