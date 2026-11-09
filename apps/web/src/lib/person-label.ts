/** What the top bar shows about the person. A display name and an email, nothing else, and never used to authorize */
export type ShellPerson = { name: string | null; email: string | null };

/** Format (zero width, bidi marks and overrides) and control characters: they draw nothing or flip the text, so the label drops them */
const INVISIBLE = /[\p{Cf}\p{Cc}]/gu;

const clean = (value: string | null | undefined) => (value ?? "").replace(INVISIBLE, "").trim();

/**
 * Up to two letters for the avatar: the first letters of the first two words of the name, or the first letter of the email. At most two
 * code points, in capitals without a locale (so a Turkish browser and the server agree), and never a hidden character.
 */
export function initialsOf(person: ShellPerson | null): string | null {
  const words = clean(person?.name).split(/\s+/).filter(Boolean);
  const fromName = words.slice(0, 2).map((word) => Array.from(word)[0] ?? "");
  const source = fromName.length > 0 ? fromName.join("") : (Array.from(clean(person?.email))[0] ?? "");
  const letters = Array.from(source.toUpperCase()).slice(0, 2).join("");
  return letters === "" ? null : letters;
}

/** The text beside the avatar: the display name, or the email when there is no name, without hidden characters */
export function labelOf(person: ShellPerson | null): string | null {
  return clean(person?.name) || clean(person?.email) || null;
}
