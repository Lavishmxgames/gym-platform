/**
 * Text that PostgreSQL can store and that is safe to show back: no NUL, no other C0 or C1 control character (tab, line feed and carriage return are
 * fine) and no lone surrogate. Nothing else is refused, so names in any script keep working: joiners such as ZWJ (emoji sequences) and ZWNJ (Persian
 * and Indic names) pass.
 *
 * The import functions of a routine file (`hasUnsafeCharacters` in program-import.ts) are stricter on purpose: a file comes from outside and may hide
 * invisible or reordering characters (zero width, bidirectional controls, line separators) in a line. A person typing their own name in a form is
 * not that case, and refusing those characters would block real names.
 */
export function isStorableText(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || (code >= 127 && code <= 159)) return false;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index++;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}
