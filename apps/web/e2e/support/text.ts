/** Escapes a text so it can sit inside a regular expression */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A message with its {name} placeholders filled, for texts that carry data: fmt(msg("BarSelector.summary"), { total: "100 kg" }) */
export function fmt(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_all, name: string) => String(values[name] ?? ""));
}

/** A regular expression for a message with placeholders: every {name} matches any text. For headings that carry a date or a name */
export function pattern(template: string): RegExp {
  // escapeRegExp turns "{name}" into "\{name\}"
  return new RegExp("^" + escapeRegExp(template).replace(/\\\{\w+\\\}/g, ".+") + "$");
}
