import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import { NUTRITION_IMPORT_CODES } from "@gym/shared";
import { ALLOWED, FORBIDDEN_EN, FORBIDDEN_ES, flattenMessages, holdsPhrase, normalize, scanText } from "./nutrition-copy-scan";

// The copy scan of ADR 0029: every key of the Nutrition namespace, in Spanish and in English, against the forbidden words and phrases. A human
// review by a person with health knowledge is still needed (docs/nutrition-copy-review.md). This test helps and does not replace it.

const spanish = flattenMessages(es.Nutrition as never, "Nutrition");
const english = flattenMessages(en.Nutrition as never, "Nutrition");

describe("the scanner", () => {
  it("matches whole words and phrases, ignoring accents and case", () => {
    expect(holdsPhrase(normalize("Qué BUENO es"), "bueno")).toBe(true);
    expect(holdsPhrase(normalize("Qué búeno es"), "bueno")).toBe(true);
    expect(holdsPhrase(normalize("Meta cumplida"), "meta cumplida")).toBe(true);
    expect(holdsPhrase(normalize("meta   cumplida"), "meta cumplida")).toBe(true);
    expect(holdsPhrase(normalize("Lo que falta por comer"), "lo que falta")).toBe(true);
    expect(holdsPhrase(normalize("Sigue así"), "sigue asi")).toBe(true);
  });

  it("does not match part of a longer word", () => {
    expect(holdsPhrase(normalize("buenos días"), "bueno")).toBe(false);
    expect(holdsPhrase(normalize("recover the cover"), "over")).toBe(false);
    expect(holdsPhrase(normalize("the culture"), "cut")).toBe(false);
    expect(holdsPhrase(normalize("remaining"), "remain")).toBe(false);
    expect(holdsPhrase(normalize("supervolumen"), "volumen")).toBe(false);
  });

  it("catches the pressure and the framing of the ADR, in both languages", () => {
    const es = ["Llevas una racha de 3 días", "Meta cumplida", "Te faltan 300 kcal", "Hoy comiste mal, mala semana", "Tu dieta de volumen", "Debes anotar hoy", "Sigue así", "Un premio por hoy"];
    const en = ["A 3 day streak", "Goal met", "You are over your target", "Good job, keep it up", "Your daily deficit", "Bulk and cut", "You should log today", "Healthy choices", "Burn it off"];
    for (const text of es) expect(scanText("Nutrition.x", text, "es"), text).not.toEqual([]);
    for (const text of en) expect(scanText("Nutrition.x", text, "en"), text).not.toEqual([]);
  });

  it("catches exclamation marks, dashes as punctuation and emoji", () => {
    for (const text of ["Listo!", "¡Listo", "Guardado - gracias", "Guardado — gracias", "Guardado 🎉", "Hecho ✅"]) expect(scanText("Nutrition.x", text, "es"), text).not.toEqual([]);
    // A hyphen inside a word is plain text
    expect(scanText("Nutrition.x", "Check-in de hoy", "en")).toEqual([]);
  });

  it("lets an allowed phrase through only in the key the allow list names", () => {
    expect(scanText("Nutrition.errors.number", "You must type a number", "en")).toEqual([]);
    expect(scanText("Nutrition.welcomeIntro", "You must type a number", "en")).not.toEqual([]);
    expect(scanText("Nutrition.errors.number", "Debes escribir un número", "es")).toEqual([]);
    expect(scanText("Nutrition.welcomeIntro", "Debes escribir un número", "es")).not.toEqual([]);
    // An entry with no key allows nothing yet
    expect(scanText("Nutrition.errors.number", "Over there", "en")).not.toEqual([]);
    expect(scanText("Nutrition.errors.number", "El volumen de agua", "es")).not.toEqual([]);
  });

  it("proves that every rule added by the review can fail", () => {
    const esSamples = ["Quema lo que comiste", "Se lo merece", "Debe anotar hoy", "Te quedan 300", "Un 50 por ciento", "Tu porcentaje", "Tu progreso", "Lo restante", "Ganas puntos", "Una insignia", "Calorías netas", "Otra dieta"];
    const enSamples = ["You earned it", "Burned today", "Stop cheating", "Feeling guilty", "Dieting again", "Two treats", "A percent", "Your percentage", "Your progress", "A badge", "Ten points", "Net calories", "Eat back"];
    for (const text of esSamples) expect(scanText("Nutrition.x", text, "es"), text).not.toEqual([]);
    for (const text of enSamples) expect(scanText("Nutrition.x", text, "en"), text).not.toEqual([]);
    expect(scanText("Nutrition.x", "Un 50% del total", "es")).not.toEqual([]);
    expect(scanText("Nutrition.x", "50 %", "en")).not.toEqual([]);
  });

  it("keeps the allow list narrow: exact keys only, no wildcard, and a new error key does not inherit the allowance", () => {
    for (const entry of ALLOWED) expect(entry.keys.some((key) => key.includes("*")), entry.phrase).toBe(false);
    expect(scanText("Nutrition.errors.range", "You must type a number", "en")).toEqual([]);
    expect(scanText("Nutrition.errors.save_failed", "You must type a number", "en")).not.toEqual([]);
    expect(scanText("Nutrition.errors.brand_new", "Debes escribir un número", "es")).not.toEqual([]);
  });

  it("has an allow list where every entry gives a reason, and the reviewer can see each one", () => {
    expect(ALLOWED.length).toBeGreaterThanOrEqual(10);
    for (const entry of ALLOWED) {
      expect(entry.reason.length).toBeGreaterThan(10);
      expect(entry.keys.every((key) => key.startsWith("Nutrition."))).toBe(true);
      // An allowed phrase is a forbidden one: the allow list never adds a word
      expect(entry.language === "es" ? FORBIDDEN_ES : FORBIDDEN_EN).toContain(entry.phrase);
    }
  });

  it("keeps the lists of the ADR", () => {
    for (const word of ["racha", "meta cumplida", "te faltan", "por encima", "trampa", "deberias", "sigue asi", "deficit", "dieta", "premio", "antojo", "permitirse"]) expect(FORBIDDEN_ES).toContain(word);
    for (const word of ["streak", "goal met", "on track", "left to eat", "make up for", "great job", "keep it up", "bulk", "cut", "junk", "indulge"]) expect(FORBIDDEN_EN).toContain(word);
  });
});

describe("the Nutrition messages", () => {
  it("are many, and the same keys exist in Spanish and English", () => {
    expect(spanish.length).toBeGreaterThan(60);
    expect(spanish.map(([key]) => key).sort()).toEqual(english.map(([key]) => key).sort());
  });

  it.each(spanish)("%s has no forbidden word, symbol or exclamation mark in Spanish", (key, text) => {
    expect(scanText(key, text, "es")).toEqual([]);
  });

  it.each(english)("%s has no forbidden word, symbol or exclamation mark in English", (key, text) => {
    expect(scanText(key, text, "en")).toEqual([]);
  });

  it("holds the professional help notice of ADR 0029 as the proposal, word for word", () => {
    expect(es.Nutrition.professionalNotice).toBe(
      "Este espacio es solo para anotar lo que comes. No da consejos ni evalúa tu alimentación. Si comer o el peso te generan angustia, o si necesitas un plan de alimentación, habla con un profesional de la salud.",
    );
    expect(en.Nutrition.professionalNotice).toBe(
      "This space is only for noting what you eat. It gives no advice and does not judge your eating. If food or weight causes you distress, or if you need an eating plan, talk to a health professional.",
    );
  });

  it("never mention a weight rule, a workout or calories burned", () => {
    for (const [key, text] of [...spanish, ...english]) {
      expect(normalize(text), key).not.toMatch(/entrenamiento|rutina|workout|routine|calories burned|calorias quemadas/);
    }
  });
});

// The components of the nutrition screens: no colour that means good or bad, no red outside a form validation, no bar, ring or gauge, no inline style
const root = join(import.meta.dirname, "..");
const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
};
const sources = [join(root, "components", "nutrition"), join(root, "app", "[locale]", "app", "nutrition")]
  .flatMap((dir) => walk(dir))
  .filter((path) => /\.tsx$/.test(path) && !/\.test\./.test(path))
  .map((path) => ({ file: relative(root, path).split(sep).join("/"), source: readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "") }));

describe("the nutrition components", () => {
  it("found the files", () => {
    expect(sources.length).toBeGreaterThanOrEqual(5);
  });

  it.each(sources.map((entry) => [entry.file, entry.source]))("%s uses no colour of good or bad and no progress drawing", (_file, source) => {
    // Error colours come from FormMessage and the field classes of the design system, which are for a form validation only
    expect(source).not.toMatch(/\b(?:text|bg|border|ring|fill|stroke|outline|from|to)-(?:danger|success|red|green|amber|yellow|orange|emerald|rose|lime|teal)\b/);
    expect(source).not.toMatch(/role="(?:progressbar|meter)"|<progress|<meter|conic-gradient|<circle|<svg[^>]*(?:gauge|ring)/i);
    // The colour of a FormMessage comes from its tone: never green, and red only inside a form that validates a field
    expect(source).not.toMatch(/tone="success"/);
    if (/tone="error"/.test(source)) expect(source).toMatch(/useActionState/);
    expect(source).not.toMatch(/\sstyle=/);
    expect(source).not.toMatch(/dangerouslySetInnerHTML/);
  });
});

describe("the review list for the health reviewer", () => {
  const doc = readFileSync(join(root, "..", "..", "..", "docs", "nutrition-copy-review.md"), "utf8");

  it("lists every key of the Nutrition namespace, so a new string cannot skip the review", () => {
    const missing = spanish.map(([key]) => key).filter((key) => !doc.includes(`| \`${key}\` |`));
    expect(missing).toEqual([]);
  });

  it("lists no key that does not exist any more", () => {
    const listed = [...doc.matchAll(/^\| `(Nutrition\.[^`]+)` \|/gm)].map((match) => match[1]);
    const known = new Set(spanish.map(([key]) => key));
    expect(listed.filter((key) => !known.has(key ?? ""))).toEqual([]);
    expect(listed).toHaveLength(spanish.length);
  });

  it("marks the professional notice as a proposal that needs the reviewer, and names the two open gates", () => {
    expect(doc).toMatch(/`Nutrition\.professionalNotice`[^\n]*PROPOSAL/);
    expect(doc).toContain("Low target note");
    expect(doc).toContain("Water hide flag");
  });
});

describe("every namespace that the nutrition screens use", () => {
  const nutritionFiles = [join(root, "components", "nutrition"), join(root, "app", "[locale]", "app", "nutrition")]
    .flatMap((dir) => walk(dir))
    .filter((path) => /\.tsx$/.test(path) && !/\.test\./.test(path))
    .map((path) => readFileSync(path, "utf8"));
  const used = [...new Set(nutritionFiles.flatMap((source) => [...source.matchAll(/(?:useTranslations|getTranslations)\("([^"]+)"\)/g)].map((match) => match[1] ?? "")))];
  const at = (tree: unknown, path: string) => path.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], tree);
  // The shell label of the fifth navigation entry is the one string of the nutrition screens that lives outside the namespace
  const extra = ["AppShell.nav.nutrition"];

  it("found the namespaces, and they are all inside Nutrition", () => {
    expect(used.length).toBeGreaterThanOrEqual(2);
    expect(used.filter((namespace) => namespace !== "Nutrition" && !namespace.startsWith("Nutrition."))).toEqual([]);
  });

  it.each(["es", "en"] as const)("scans every message of those namespaces and the extra keys in %s", (language) => {
    const messages = language === "es" ? es : en;
    const entries = [...used, ...extra].flatMap((path) => {
      const node = at(messages, path);
      return typeof node === "string" ? [[path, node] as [string, string]] : flattenMessages(node as never, path);
    });
    expect(entries.length).toBeGreaterThan(60);
    const findings = entries.flatMap(([key, text]) => scanText(key, text, language));
    expect(findings).toEqual([]);
  });
});

describe("the copy of the daily log, own foods and water (issue 210)", () => {
  const groups = ["meals", "units", "log", "entry", "water", "totals", "foods"] as const;
  const all = (messages: typeof es | typeof en) => groups.flatMap((group) => flattenMessages(messages.Nutrition[group] as never, `Nutrition.${group}`));

  it("uses the meal names of the owner decision", () => {
    expect(Object.values(es.Nutrition.meals)).toEqual(["Desayuno", "Comida", "Cena", "Colación"]);
    expect(Object.values(en.Nutrition.meals)).toEqual(["Breakfast", "Lunch", "Dinner", "Snack"]);
  });

  it("words the totals as a sum of the entries that have the number, never as a count or against a target", () => {
    expect(es.Nutrition.totals.kcal).toBe("Suma de las entradas con kcal");
    expect(en.Nutrition.totals.kcal).toBe("Sum of the entries with kcal");
    for (const [key, text] of [...all(es), ...all(en)]) {
      expect(text, key).not.toMatch(/\d+ (?:de|of) \d+/);
      expect(normalize(text), key).not.toMatch(/tienen calor|have calories|objetivo|target|referencia|reference|restante|remaining/);
    }
  });

  it("has no quick amount for water, the hide flag for water only in My account and no search of foods in an outside database", () => {
    for (const [key] of [...flattenMessages(es.Nutrition.water as never, "Nutrition.water"), ...flattenMessages(en.Nutrition.water as never, "Nutrition.water")]) {
      expect(key, key).not.toMatch(/quick|chip|hide|ocultar/i);
    }
    // The water flag is the reviewer decision 2: its switch is in My account, next to the other two, with a neutral sentence
    expect(Object.keys(es.Nutrition.account)).toContain("hideWater");
    expect(Object.keys(en.Nutrition.account)).toContain("hideWaterHelp");
    expect(es.Nutrition.account.hideWater).toBe("No mostrar agua");
    expect(en.Nutrition.account.hideWater).toBe("Do not show water");
    for (const [key, text] of [...flattenMessages(es.Nutrition.foods as never, "Nutrition.foods"), ...flattenMessages(en.Nutrition.foods as never, "Nutrition.foods")]) {
      expect(normalize(text), key).not.toMatch(/buscar|search|usda|open food/);
    }
  });

  it("scans every new group, in both languages, with the same rules as the rest", () => {
    expect(all(es).length).toBeGreaterThan(100);
    expect(all(es).map(([key]) => key).sort()).toEqual(all(en).map(([key]) => key).sort());
    for (const [key, text] of all(es)) expect(scanText(key, text, "es"), key).toEqual([]);
    for (const [key, text] of all(en)) expect(scanText(key, text, "en"), key).toEqual([]);
    for (const [key, text] of [...flattenMessages(es.Nutrition.errors as never, "Nutrition.errors"), ...flattenMessages(es.Nutrition.aria as never, "Nutrition.aria")]) expect(scanText(key, text, "es"), key).toEqual([]);
    for (const [key, text] of [...flattenMessages(en.Nutrition.errors as never, "Nutrition.errors"), ...flattenMessages(en.Nutrition.aria as never, "Nutrition.aria")]) expect(scanText(key, text, "en"), key).toEqual([]);
  });

  it("keeps the errors of the log blame free: none tells the person what they should have done", () => {
    for (const [key, text] of flattenMessages(en.Nutrition.errors as never, "Nutrition.errors")) expect(normalize(text), key).not.toMatch(/you (?:should|must|forgot|failed)|your fault|wrong/);
    for (const [key, text] of flattenMessages(es.Nutrition.errors as never, "Nutrition.errors")) expect(normalize(text), key).not.toMatch(/deberias|debes|olvidaste|fallaste|tu culpa|incorrecto/);
  });

  it("covers the new components in the scan of colours and drawings", () => {
    const files = sources.map((entry) => entry.file);
    for (const file of ["components/nutrition/log-board.tsx", "components/nutrition/entry-sheet.tsx", "components/nutrition/water-sheet.tsx", "components/nutrition/day-totals.tsx", "components/nutrition/day-picker.tsx", "components/nutrition/food-list.tsx", "components/nutrition/food-form.tsx"]) {
      expect(files).toContain(file);
    }
    for (const file of ["app/[locale]/app/nutrition/log/page.tsx", "app/[locale]/app/nutrition/foods/page.tsx", "app/[locale]/app/nutrition/foods/[id]/page.tsx"]) expect(files).toContain(file);
  });

  it("never puts a nutrition value in an address: the log builds links with a day only", () => {
    for (const entry of sources) {
      expect(entry.source, entry.file).not.toMatch(/\?(?:q|kcal|name|food|amount|search)=/);
    }
  });
});

describe("the copy of the reviewer decisions (2026-11-27)", () => {
  it("says the macros start hidden whatever the answer, and no longer that a No hides them", () => {
    expect(en.Nutrition.caloriesQuestionHelp).toMatch(/start hidden/);
    expect(es.Nutrition.caloriesQuestionHelp).toMatch(/empiezan ocultos/);
    expect(normalize(en.Nutrition.caloriesQuestionHelp)).not.toMatch(/if you say no/);
    expect(normalize(es.Nutrition.caloriesQuestionHelp)).not.toMatch(/si dices que no/);
  });

  it("has one neutral sentence for a menu with a future date, in both languages, with no number and no verdict", () => {
    expect(en.Nutrition.menus.activation.replacesFuture).toBe("If the start date is later than today, the previous menu ends at once and this one starts on that day.");
    expect(es.Nutrition.menus.activation.replacesFuture).toBe("Si la fecha de inicio es posterior a hoy, el menú anterior termina de inmediato y este empieza ese día.");
  });

  it("has a neutral sentence for a row of targets whose numbers are all hidden, in the preview and as an error", () => {
    for (const messages of [es, en]) {
      expect(messages.Nutrition.import.targetsBlocked.length).toBeGreaterThan(20);
      expect(messages.Nutrition.import.errors.targets_hidden.length).toBeGreaterThan(20);
    }
  });
});

describe("the copy of the import from a file (issue 211)", () => {
  const importEs = flattenMessages(es.Nutrition.import as never, "Nutrition.import");
  const importEn = flattenMessages(en.Nutrition.import as never, "Nutrition.import");
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)[,}]/g)].map((match) => match[1]).sort();

  it("has the same keys and the same placeholders in Spanish and English", () => {
    expect(importEs.map(([key]) => key).sort()).toEqual(importEn.map(([key]) => key).sort());
    const english = new Map(importEn);
    for (const [key, text] of importEs) expect(placeholders(text), key).toEqual(placeholders(english.get(key) ?? ""));
  });

  it("has a fixed sentence for every code of the import, so an error never shows text of the file or of the database", () => {
    for (const messages of [es.Nutrition.import.errors, en.Nutrition.import.errors] as Record<string, string>[]) {
      for (const code of NUTRITION_IMPORT_CODES) expect(Object.keys(messages), code).toContain(code);
    }
  });

  it("scans every string with the same rules as the rest, in both languages", () => {
    expect(importEs.length).toBeGreaterThan(100);
    for (const [key, text] of importEs) expect(scanText(key, text, "es"), key).toEqual([]);
    for (const [key, text] of importEn) expect(scanText(key, text, "en"), key).toEqual([]);
  });

  it("says in neutral words that hidden numbers are not shown, and that they are kept as written", () => {
    expect(es.Nutrition.import.hiddenValues).toMatch(/no se muestran porque elegiste ocultarlos/);
    expect(en.Nutrition.import.hiddenValues).toMatch(/not shown because you chose to hide them/);
    expect(es.Nutrition.import.hiddenValues).toMatch(/Se guardan tal como/);
    expect(en.Nutrition.import.hiddenValues).toMatch(/saved as written/);
  });

  it("has no assistant prompt, and tells the person NOT to paste the file into a third party assistant", () => {
    for (const [key] of importEs) expect(key, key).not.toMatch(/prompt|assistant|asistente/i);
    expect(normalize(es.Nutrition.import.privacyNote)).toMatch(/no lo pegues en un asistente de terceros/);
    expect(normalize(en.Nutrition.import.privacyNote)).toMatch(/do not paste it into a third party assistant/);
  });

  it("holds no total, comparison, percentage or verdict, and never mentions the other area of the app", () => {
    for (const [key, text] of [...importEs, ...importEn]) {
      expect(normalize(text), key).not.toMatch(/\btotal\b|\bsuma de\b|porcentaje|percent|restante|remaining|objetivo alcanzado|target reached|goal met|cumplid|entrenamiento|rutina|workout|routine/);
    }
  });

  it("words the targets step as a separate step that starts off, and the menu as a draft", () => {
    expect(en.Nutrition.import.targetsStepHelp).toMatch(/separate step and it starts off/);
    expect(es.Nutrition.import.targetsStepHelp).toMatch(/paso aparte y viene apagado/);
    expect(en.Nutrition.import.saveMenu).toMatch(/draft/);
    expect(es.Nutrition.import.saveMenu).toMatch(/borrador/);
    expect(en.Nutrition.import.useTargets).toBe("Use these targets from {date}");
  });

  it("shows no calorie number or example in any import string, because a person who hides calories reads these too", () => {
    for (const [key, text] of [...importEs, ...importEn]) expect(text, key).not.toMatch(/kcal\s*:?\s*\d|\d\s*kcal|\bkcal\b/i);
  });

  it("sends the person to the screen that exists for each cap: Menus for a menu, My foods for a food, Targets for a target", () => {
    for (const messages of [es.Nutrition.import.errors, en.Nutrition.import.errors] as Record<string, string>[]) {
      expect(messages.limit_menus).toMatch(/Menús|Menus/);
      expect(messages.limit_foods).toMatch(/Mis alimentos|My foods/);
      expect(messages.limit_targets).toMatch(/Objetivos|Targets/);
    }
  });

  it("covers the import components in the scan of colours, drawings and inline styles", () => {
    const files = sources.map((entry) => entry.file);
    for (const file of ["components/nutrition/import-form.tsx", "components/nutrition/import-preview.tsx", "app/[locale]/app/nutrition/import/page.tsx"]) expect(files).toContain(file);
  });

  it("puts nothing from the file in an address", () => {
    for (const entry of sources.filter((item) => /import/.test(item.file))) {
      expect(entry.source, entry.file).not.toMatch(/\?(?:file|text|data|kcal|name|food)=/);
      expect(entry.source, entry.file).not.toMatch(/localStorage|sessionStorage|indexedDB|console\./);
    }
  });
});

describe("the copy of the menus, the menu of the day and the Today block (issue 212)", () => {
  const groups = [["menus"], ["menuDay"], ["today"]] as const;
  const of = (messages: typeof es | typeof en) => groups.flatMap(([group]) => flattenMessages(messages.Nutrition[group] as never, `Nutrition.${group}`));
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)[,}]/g)].map((match) => match[1]).sort();

  it("has the same keys and the same placeholders in Spanish and English", () => {
    const spanishKeys = of(es).map(([key]) => key).sort();
    expect(spanishKeys).toEqual(of(en).map(([key]) => key).sort());
    expect(spanishKeys.length).toBeGreaterThan(50);
    const english = new Map(of(en));
    for (const [key, text] of of(es)) expect(placeholders(text), key).toEqual(placeholders(english.get(key) ?? ""));
    for (const key of ["out_of_window", "not_found", "plan_finished", "plan_empty", "plan_not_active", "conflict", "session", "invalid_line"]) {
      expect((es.Nutrition.errors as Record<string, string>)[key], key).toBeTruthy();
      expect((en.Nutrition.errors as Record<string, string>)[key], key).toBeTruthy();
    }
    expect(es.Nutrition.sections.menus).toBe("Menús");
    expect(en.Nutrition.sections.menus).toBe("Menus");
    expect(es.Nutrition.log.copiedEntry).toBeTruthy();
    expect(en.Nutrition.log.copiedEntry).toBeTruthy();
  });

  it("scans every new string with the rules of the ADR, in both languages", () => {
    for (const [key, text] of of(es)) expect(scanText(key, text, "es"), key).toEqual([]);
    for (const [key, text] of of(en)) expect(scanText(key, text, "en"), key).toEqual([]);
    for (const key of ["out_of_window", "not_found", "plan_finished", "plan_empty", "plan_not_active", "conflict", "session", "invalid_line"]) {
      expect(scanText(`Nutrition.errors.${key}`, (es.Nutrition.errors as Record<string, string>)[key] ?? "", "es"), key).toEqual([]);
      expect(scanText(`Nutrition.errors.${key}`, (en.Nutrition.errors as Record<string, string>)[key] ?? "", "en"), key).toEqual([]);
    }
  });

  it("shows no remaining, percentage, progress, total or comparison with the log or a target, and no count", () => {
    const banned = /\b(?:restante|restantes|faltan?|te quedan?|lo que queda|porcentaje|progreso|avance|total|suma|objetivos?|meta|compara\w*|remaining|left to eat|percent\w*|progress|sum|goals?|targets?|compar\w*)\b|\b\d+ (?:de|of) \d+\b|\b\d+ lines?\b|\b\d+ l[ií]neas?\b/;
    for (const [key, text] of [...of(es), ...of(en)]) expect(normalize(text), key).not.toMatch(banned);
    for (const [key, text] of [...of(es), ...of(en)]) expect(text, key).not.toMatch(/%|\d/);
  });

  it("words the state of a menu with plain nouns, never as a verdict, and the confirm questions short and without loss framing", () => {
    expect(Object.values(en.Nutrition.menus.status)).toEqual(["Draft", "Active", "Finished"]);
    expect(Object.values(es.Nutrition.menus.status)).toEqual(["Borrador", "Activo", "Terminado"]);
    for (const text of [en.Nutrition.menus.activation.finishQuestion, es.Nutrition.menus.activation.finishQuestion, en.Nutrition.menus.activation.removeQuestion, es.Nutrition.menus.activation.removeQuestion]) {
      expect(normalize(text), text).not.toMatch(/seguro|are you sure|give up|rendirte|perder|lose|waste/);
    }
    expect(en.Nutrition.menus.activation.removeQuestion).toContain("What you logged stays");
    expect(es.Nutrition.menus.activation.removeQuestion).toContain("Lo que anotaste en el registro se queda");
  });

  it("keeps the errors blame free: none tells the person what they should have done", () => {
    for (const key of ["out_of_window", "not_found", "plan_finished", "plan_empty", "plan_not_active", "conflict", "session", "invalid_line"]) {
      expect(normalize((en.Nutrition.errors as Record<string, string>)[key] ?? ""), key).not.toMatch(/you (?:should|must|forgot|failed)|your fault|wrong/);
      expect(normalize((es.Nutrition.errors as Record<string, string>)[key] ?? ""), key).not.toMatch(/deberias|debes|olvidaste|fallaste|tu culpa|incorrecto/);
    }
  });

  it("covers the new components and pages in the scan of colours, drawings and inline styles", () => {
    const files = sources.map((entry) => entry.file);
    for (const file of [
      "components/nutrition/menu-actions.tsx",
      "components/nutrition/menu-list.tsx",
      "components/nutrition/menu-lines.tsx",
      "components/nutrition/menu-line.tsx",
      "components/nutrition/menu-of-the-day.tsx",
      "components/nutrition/copy-to-log.tsx",
      "components/nutrition/today-menu.tsx",
      "app/[locale]/app/nutrition/menus/page.tsx",
      "app/[locale]/app/nutrition/menus/[id]/page.tsx",
    ]) expect(files, file).toContain(file);
  });

  it("never puts a menu line, a name or a value in an address: the links hold a menu id or a day only", () => {
    for (const entry of sources.filter((item) => /menu|today-menu|copy-to-log/.test(item.file))) {
      expect(entry.source, entry.file).not.toMatch(/\?(?:q|kcal|name|food|amount|search|line)=/);
      expect(entry.source, entry.file).not.toMatch(/localStorage|sessionStorage|indexedDB|console\./);
    }
  });

  it("never colours a quantity: the menu screens use no red, and a message is plain ink", () => {
    for (const entry of sources.filter((item) => /menu|today-menu|copy-to-log/.test(item.file))) {
      expect(entry.source, entry.file).not.toMatch(/tone="error"|tone="success"|text-danger|text-success/);
    }
  });
});
