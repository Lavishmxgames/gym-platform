// The copy scan of ADR 0029, "How the scan matches". The lists are DATA: the health reviewer owns them and can extend them. Matching is by whole
// word (or whole phrase) and accent insensitive, so `bueno` also catches `búeno` spelled with an accent and does not catch `buenos`. A phrase
// that must be allowed goes in ALLOWED with the key where it is used and the reason, and the reviewer approves the list.

/** Spanish, accents removed and lower case. The first lines are the list of the ADR, the last are its body framing words */
export const FORBIDDEN_ES: readonly string[] = [
  "racha", "rachas", "meta cumplida", "objetivo alcanzado", "objetivo cumplido", "te falta", "te faltan", "lo que queda", "lo que falta",
  "por encima", "por debajo", "de mas", "bueno", "buena", "malo", "mala", "limpio", "limpia", "trampa", "hacer trampa", "culpa", "culpable",
  "merecer", "mereces", "quemar", "quemado", "compensar", "deberias", "debes", "tienes que", "excelente", "perfecto", "fallaste", "sigue asi",
  "deficit", "superavit", "volumen", "definicion", "dieta", "saludable", "no saludable", "chatarra", "premio", "antojo", "permitirse",
  // Forms and stems the first list missed (review of PR 220), and the patterns of progress, percentages and points
  "quema", "quemadas", "merece", "debe", "te quedan", "dietas", "porcentaje", "porcentajes", "por ciento", "progreso", "restante", "restantes", "puntos", "insignia", "insignias",
  "calorias netas", "comer de vuelta",
];

/** English, lower case. The first lines are the list of the ADR, the last are its body framing words */
export const FORBIDDEN_EN: readonly string[] = [
  "streak", "streaks", "goal met", "target reached", "on track", "off track", "remaining", "left to eat", "over", "under", "good", "bad", "clean",
  "cheat", "guilt", "earn", "deserve", "burn", "make up for", "should", "must", "great job", "perfect", "keep it up",
  "deficit", "surplus", "bulk", "cut", "diet", "healthy", "unhealthy", "junk", "treat", "indulge",
  // Forms and stems the first list missed (review of PR 220), and the patterns of progress, percentages and points
  "earned", "burned", "burning", "cheating", "guilty", "dieting", "diets", "treats", "percent", "percentage", "progress", "badge", "badges", "points",
  "net calories", "eat back",
];

export type Allowed = { language: "es" | "en"; phrase: string; /** Keys (a trailing `*` matches a whole group) where the phrase may appear. Empty means it is reserved and allowed nowhere yet */ keys: readonly string[]; reason: string };

/** The exact keys that are validation errors about a form field. No wildcard: a new error key does not inherit the allowance, the reviewer adds it */
const VALIDATION_KEYS = ["Nutrition.errors.number", "Nutrition.errors.range", "Nutrition.errors.empty"] as const;

/** The allow list of ADR 0029, from day one. An entry with no key allows nothing: add the exact key when a string needs it, and the reviewer approves it */
export const ALLOWED: readonly Allowed[] = [
  { language: "es", phrase: "debes", keys: VALIDATION_KEYS, reason: "only inside validation errors about a form field" },
  { language: "es", phrase: "tienes que", keys: VALIDATION_KEYS, reason: "only inside validation errors about a form field" },
  { language: "es", phrase: "volumen", keys: [], reason: "when it means a volume of liquid, not a body goal" },
  { language: "es", phrase: "definicion", keys: [], reason: "when it means the definition of a word, not a body goal" },
  { language: "en", phrase: "must", keys: VALIDATION_KEYS, reason: "only inside validation errors about a form field" },
  { language: "en", phrase: "should", keys: VALIDATION_KEYS, reason: "only inside validation errors about a form field" },
  { language: "en", phrase: "over", keys: [], reason: "normal copy such as over there, never next to food or body words" },
  { language: "en", phrase: "under", keys: [], reason: "normal copy such as under the form, never next to food or body words" },
  { language: "en", phrase: "cut", keys: [], reason: "normal copy such as cut a text, never next to food or body words" },
  { language: "en", phrase: "treat", keys: [], reason: "normal copy such as treat a value, never next to food or body words" },
];

/** Lower case with the accents taken off, so `Búeno` and `bueno` are the same word */
export function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const escape = (phrase: string) => phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a normalized text holds the phrase as whole words: a letter or a digit on either side makes it part of a longer word */
export function holdsPhrase(normalized: string, phrase: string): boolean {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escape(phrase).replace(/ /g, "\\s+")}(?![\\p{L}\\p{N}])`, "u").test(normalized);
}

function keyMatches(pattern: string, key: string): boolean {
  return pattern.endsWith("*") ? key.startsWith(pattern.slice(0, -1)) : key === pattern;
}

export type Finding = { key: string; problem: string };

// Symbols that carry pressure or decoration: an exclamation mark, a percent sign (no percentages of a target), dashes as punctuation, emoji and pictographs
const SYMBOLS = /[!¡%]|\s[-–—]\s|[–—]|\p{Extended_Pictographic}/u;

/** Every problem of one text. `key` is the full key of the message, for the allow list and for the report */
export function scanText(key: string, text: string, language: "es" | "en"): Finding[] {
  const findings: Finding[] = [];
  const normalized = normalize(text);
  for (const phrase of language === "es" ? FORBIDDEN_ES : FORBIDDEN_EN) {
    if (!holdsPhrase(normalized, phrase)) continue;
    const allowed = ALLOWED.some((entry) => entry.language === language && entry.phrase === phrase && entry.keys.some((pattern) => keyMatches(pattern, key)));
    if (!allowed) findings.push({ key, problem: `forbidden phrase "${phrase}"` });
  }
  if (SYMBOLS.test(text)) findings.push({ key, problem: "exclamation mark, percent sign, dash as punctuation or emoji" });
  return findings;
}

type Tree = { [key: string]: string | Tree };

/** Every message of a namespace as [full key, text] */
export function flattenMessages(tree: Tree, prefix: string): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) => (typeof value === "string" ? [[`${prefix}.${key}`, value] as [string, string]] : flattenMessages(value, `${prefix}.${key}`)));
}
