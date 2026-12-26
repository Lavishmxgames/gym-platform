import { z } from "zod";

/**
 * The one password policy of the app, for sign up, password change and reset. Sign in does not use it (an older
 * account may have a shorter password, see `currentPasswordSchema`). It follows NIST SP 800-63B: length over
 * composition rules, no forced mix of character types, no periodic change, a check against common and context
 * specific passwords, and nothing is trimmed or rewritten. Spaces and any Unicode text are allowed. See docs/passwords.md.
 */

/** In characters (Unicode code points). 15 is the minimum NIST asks when a password is the only factor. */
export const PASSWORD_MIN_LENGTH = 15;
/** In bytes of UTF-8. 72 is the limit of bcrypt, which Supabase uses: more is silently cut, so more is refused. */
export const PASSWORD_MAX_LENGTH = 72;

/** Length in bytes of the UTF-8 form of a text, bcrypt counts bytes and not characters. */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
}

export type PasswordIssue = "too_short" | "too_long" | "common" | "repetitive" | "context";

export const PASSWORD_ISSUES: readonly PasswordIssue[] = ["too_short", "too_long", "common", "repetitive", "context"];

/** What the password must not contain: the words that belong to the person and to the app. Every field is optional. */
export type PasswordContext = { email?: string | null | undefined; displayName?: string | null | undefined };

/** Words of the app itself, always refused inside a password. */
const APP_TERMS = ["gymplatform", "gymapp"];

/**
 * Whole passwords that are in every list of guesses, written in the folded form of `fold`. Small on purpose: with 15
 * characters as the minimum, a short password never gets here. The weight is on `COMMON_WORDS`.
 */
const COMMON_PASSWORDS = new Set([
  "correcthorsebatterystaple",
  "thequickbrownfox",
  "thequickbrownfoxjumps",
  "abcdefghijklmnop",
  "abcdefghijklmnopqrstuvwxyz",
  "qwertyuiopasdfgh",
  "qwertyuiopasdfghjkl",
  "qwertyuiopasdfghjklzxcvbnm",
  "asdfghjklqwertyuiop",
  "1q2w3e4r5t6y7u8i",
  "1q2w3e4r5t6y7u8i9o0p",
  "qazwsxedcrfvtgbyhn",
  "zaq12wsxcde34rfv",
  "iloveyouiloveyou",
  "letmeinletmein",
  "trustno1trustno1",
  "monkeymonkeymonkey",
  "holamundoholamundo",
  "tequieromuchotequiero",
  "mecontrasenasecreta",
  "estaesmicontrasena",
  "thisismypassword",
  "thisismypassword123",
  "mypasswordismypassword",
]);

/** Words that make a password a known guess when little else is left after taking them out. */
const COMMON_WORDS = [
  "password",
  "passwort",
  "passw0rd",
  "contrasena",
  "clave",
  "secret",
  "secreto",
  "qwerty",
  "azerty",
  "asdfgh",
  "letmein",
  "welcome",
  "bienvenido",
  "iloveyou",
  "tequiero",
  "admin",
  "administrator",
  "login",
  "master",
  "dragon",
  "football",
  "futbol",
  "baseball",
  "monkey",
  "shadow",
  "sunshine",
  "princess",
  "superman",
  "abc",
  "gym",
  "123456",
  "12345",
  "1234",
];

/** Lowercase, canonical form, with only letters and digits of any language. Used to compare, never to store. */
function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function codePointLength(text: string): number {
  return Array.from(text).length;
}

/** The whole text is one or a few characters, or one short unit repeated, such as `abababababababab`. A repeat inside a longer text is not looked for, on purpose. */
function isRepetitive(password: string): boolean {
  const characters = Array.from(password);
  if (new Set(characters).size <= 3) return true;
  for (let unit = 1; unit <= 4; unit += 1) {
    if (characters.length % unit !== 0 && characters.length < unit * 3) continue;
    let repeats = true;
    for (let index = unit; index < characters.length; index += 1) {
      if (characters[index] !== characters[index - unit]) {
        repeats = false;
        break;
      }
    }
    if (repeats) return true;
  }
  return false;
}

/** A run of consecutive digits or letters, up or down, such as `123456789012345` or `abcdefghijklmnop`. */
function isSequence(folded: string): boolean {
  const characters = Array.from(folded);
  if (characters.length < 8) return false;
  let steps = 0;
  for (let index = 1; index < characters.length; index += 1) {
    const diff = (characters[index]?.codePointAt(0) ?? 0) - (characters[index - 1]?.codePointAt(0) ?? 0);
    const wraps = characters[index - 1] === "9" && characters[index] === "0";
    if (Math.abs(diff) === 1 || wraps) steps += 1;
  }
  return steps >= (characters.length - 1) * 0.9;
}

/** Common substitutions of a guess, such as `p@ssw0rd`. Only used to look the password up in the lists. */
function unLeet(text: string): string {
  const swaps: Record<string, string> = { "@": "a", "$": "s", "0": "o", "1": "l", "3": "e", "5": "s", "7": "t", "!": "i" };
  return Array.from(text.toLowerCase())
    .map((character) => swaps[character] ?? character)
    .join("");
}

function isCommon(folded: string): boolean {
  if (COMMON_PASSWORDS.has(folded) || COMMON_PASSWORDS.has(folded.replace(/\d+$/u, ""))) return true;
  let rest = folded;
  for (const word of COMMON_WORDS) rest = rest.split(word).join("");
  // What remains once the known words are gone. Digits alone add nothing a guess would not try
  return rest.replace(/\d/gu, "").length < 4;
}

/** Terms taken from the person: the part of the email before the @ and each word of the name, with at least 4 characters. */
export function contextTerms(context: PasswordContext): string[] {
  const terms = new Set<string>(APP_TERMS);
  const add = (value: string) => {
    const folded = fold(value);
    if (codePointLength(folded) >= 4) terms.add(folded);
  };
  const email = context.email?.trim();
  if (email) {
    const local = email.split("@")[0] ?? "";
    add(local);
    for (const part of local.split(/[^\p{L}\p{N}]+/u)) add(part);
  }
  const name = context.displayName?.trim();
  if (name) {
    add(name);
    for (const part of name.split(/\s+/u)) add(part);
  }
  return [...terms];
}

/**
 * Checks a new password against the policy. Returns the first problem or null. The text is used exactly as typed: it is
 * not trimmed, not cut and not normalized. Only the comparisons with the lists use a folded copy.
 */
export function checkPassword(password: string, context: PasswordContext = {}): PasswordIssue | null {
  if (codePointLength(password) < PASSWORD_MIN_LENGTH) return "too_short";
  if (utf8ByteLength(password) > PASSWORD_MAX_LENGTH) return "too_long";
  if (isRepetitive(password)) return "repetitive";
  const folded = fold(password);
  if (isSequence(folded)) return "repetitive";
  // A password of symbols or emoji folds to little or nothing, and then the lists have nothing to say about it
  if (folded.length >= 4 && (isCommon(folded) || isCommon(fold(unLeet(password))))) return "common";
  // The same swaps count here: `j0hn` is John
  const swapped = fold(unLeet(password));
  if (contextTerms(context).some((term) => folded.includes(term) || swapped.includes(term))) return "context";
  return null;
}

/** A new password as zod text. The message of an issue is its code, which the screens turn into words in es and en. */
export function newPasswordFor(context: PasswordContext = {}) {
  return z.string().superRefine((password, ctx) => {
    const issue = checkPassword(password, context);
    if (issue) ctx.addIssue({ code: "custom", message: issue });
  });
}

/**
 * Reads the code of the first password problem out of a zod error. It is null when anything else is wrong too, such as
 * the email or the confirmation, so the person fixes that first and the answer is the plain "check the data".
 */
export function passwordIssueOf(error: z.ZodError): PasswordIssue | null {
  if (error.issues.some((issue) => issue.path[0] !== "password")) return null;
  for (const issue of error.issues) {
    const known = PASSWORD_ISSUES.find((code) => code === issue.message);
    if (known) return known;
  }
  return null;
}
