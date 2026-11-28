/**
 * Joins short facts into one line of sentences (issue 328). A fact the person wrote may already end with punctuation, so the period is
 * added only where there is none. The texts themselves are not changed, apart from the space around them.
 */
export function joinSentences(parts: readonly string[]): string {
  return parts
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .reduce((line, part) => (line === "" ? part : `${line}${/[.!?…:;]$/u.test(line) ? "" : "."} ${part}`), "");
}
