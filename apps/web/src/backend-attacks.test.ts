import { erasePhrase } from "@gym/shared";
import { fileURLToPath } from "node:url";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIONS, METADATA_ROUTES, ROUTES } from "@/security-inventory";
import { makeSupabase, type Call } from "@/test-supabase";

// Direct attacks on the backend (issue 38). A server action is a public HTTP endpoint: a person can post to it by hand with any session and any
// field, whatever the screen shows. This file does three things:
//   1. the guard: every exported server action and every route handler of the code must be in src/security-inventory.ts with its protections
//   2. every action, called with no session, must stop before it reads or writes anything, even when the redirect does not throw
//   3. every id field of every action, filled with hostile text, must never reach the database
// What the database refuses to another signed in person is tested with PGlite in packages/db/src/backend-attacks.test.ts. Fictitious data only.

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  redirect: vi.fn(),
  prefs: { status: "on", hideCalories: false, hideMacros: false } as { status: string; hideCalories: boolean; hideMacros: boolean },
  authCalls: [] as string[],
  sessionChecks: 0,
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => mocks.client }));
vi.mock("@/lib/supabase/ephemeral", () => ({ createEphemeralClient: () => mocks.client }));
vi.mock("@/i18n/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/nutrition-preferences", () => ({ loadNutritionPreferences: async () => mocks.prefs }));

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const ROW = "33333333-3333-4333-8333-333333333333";
const OTHER_ROW = "44444444-4444-4444-8444-444444444444";

const here = fileURLToPath(new URL(".", import.meta.url));
const appDir = join(here, "app");
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]));
const slash = (path: string) => path.replaceAll("\\", "/");

describe("the guard: nothing reachable by hand is missing from the inventory", () => {
  const actionFiles = files(join(appDir, "actions")).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"));
  const exported = actionFiles.flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/^export (?:async )?function (\w+)|^export const (\w+)\s*=\s*(?:async\b|\()/gm)].map((match) => ({ name: (match[1] ?? match[2])!, file: slash(relative(join(appDir, "actions"), file)) })),
  );

  it("lists every exported server action, and nothing else", () => {
    expect(exported.map((entry) => entry.name).sort()).toEqual(Object.keys(ACTIONS).sort());
    for (const entry of exported) expect(ACTIONS[entry.name]?.file, entry.name).toBe(entry.file);
  });

  it("only exports async functions from a file that starts with use server (anything else would be a public endpoint or a build error)", () => {
    for (const file of actionFiles) {
      const source = readFileSync(file, "utf8");
      expect(source.startsWith('"use server";'), file).toBe(true);
      expect(source.match(/^export (?!async function|type |interface )/gm), `${file} exports a value that is not an async function`).toBeNull();
    }
  });

  it("lists every route handler with its methods", () => {
    const found = files(appDir)
      .filter((file) => /[\\/]route\.ts$/.test(file))
      .map((file) => ({ file: slash(relative(appDir, file)), methods: [...readFileSync(file, "utf8").matchAll(/^export (?:async )?function (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/gm)].map((match) => match[1]!) }));
    expect(found.map((entry) => entry.file).sort()).toEqual(ROUTES.map((entry) => entry.file).sort());
    for (const entry of found) expect(ROUTES.find((route) => route.file === entry.file)?.methods, entry.file).toEqual(entry.methods);
  });

  it("lists every metadata route and nothing else in the app folder that serves a path", () => {
    const metadata = files(appDir).filter((file) => /[\\/](manifest|sitemap|robots|opengraph-image|icon)\.(ts|tsx)$/.test(file) && !/[\\/]actions[\\/]/.test(file));
    expect(metadata.map((file) => slash(relative(appDir, file)))).toEqual(METADATA_ROUTES);
  });

  it("states a reason for every protection and keeps the private routes behind a session", () => {
    for (const [name, entry] of Object.entries(ACTIONS)) {
      expect(entry.ownership.length, `${name} ownership`).toBeGreaterThan(5);
      expect(entry.abuse.length, `${name} abuse`).toBeGreaterThan(5);
    }
    for (const route of ROUTES) {
      expect(route.protection.length, route.file).toBeGreaterThan(20);
      // A route under the private area is never public
      if (route.file.includes("/app/")) expect(route.access, route.file).toBe("session");
    }
  });

  it("matches the exclusions of the proxy with the routes that say they skip it", () => {
    const matcher = /matcher:\s*\n?\s*"([^"]+)"/.exec(readFileSync(join(here, "proxy.ts"), "utf8"))![1]!;
    const regex = new RegExp(`^${matcher}$`);
    const paths: Record<string, string> = {
      "api/csp-report/route.ts": "/api/csp-report",
      "auth/callback/route.ts": "/auth/callback",
      "[locale]/app/account/export/route.ts": "/es/app/account/export",
      "[locale]/manifest.webmanifest/route.ts": "/es/manifest.webmanifest",
    };
    for (const route of ROUTES) {
      expect(paths[route.file], `${route.file} needs a path in this test`).toBeDefined();
      // The matcher says which paths the proxy handles, a path it does not match skips the proxy
      expect(regex.test(paths[route.file]!), route.file).toBe(!route.skipsProxy);
    }
  });
});

// The routes that do not skip the proxy still protect themselves: the proxy only refreshes the session and sets headers, it never decides access
describe("route handlers called by hand", () => {
  const body = (text: string) => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example", host: "gym.example" }, body: text });

  it("refuses a request for the export from another origin before anything else", async () => {
    mocks.client = makeSupabase({}, { id: ME }).client;
    const { POST } = await import("@/app/[locale]/app/account/export/route");
    const response = await POST(new Request("https://gym.example/es/app/account/export", body("currentPassword=x")));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "bad_origin" });
  });

  it("refuses the export without a session, with a fixed code and no detail", async () => {
    mocks.client = makeSupabase({}, null).client;
    const { POST } = await import("@/app/[locale]/app/account/export/route");
    const request = new Request("https://gym.example/es/app/account/export", { ...body("currentPassword=SomePassword123"), headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://gym.example", host: "gym.example" } });
    const response = await POST(request);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "unauthenticated" });
  });

  it("answers the other methods of the routes with 405 by leaving them out", async () => {
    const csp = await import("@/app/api/csp-report/route");
    const callback = await import("@/app/auth/callback/route");
    const exportRoute = await import("@/app/[locale]/app/account/export/route");
    const handlers = (module: object) => Object.keys(module).filter((key) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(key));
    expect(handlers(csp)).toEqual(["POST"]);
    expect(handlers(callback)).toEqual(["GET"]);
    expect(handlers(exportRoute)).toEqual(["POST"]);
  });

  it("does not follow an address outside this site in the callback", async () => {
    mocks.client = { auth: { exchangeCodeForSession: async () => ({ error: null }) } };
    const { GET } = await import("@/app/auth/callback/route");
    for (const next of ["//evil.example", "https://evil.example", "/\\evil.example", "/\t/evil.example", "javascript:alert(1)", "evil.example"]) {
      const response = await GET(new Request(`https://gym.example/auth/callback?code=abc&next=${encodeURIComponent(next)}`) as never);
      const location = new URL(response.headers.get("location")!);
      expect(location.origin, next).toBe("https://gym.example");
    }
  });

  it("does not echo the code or the database error in the callback failure", async () => {
    mocks.client = { auth: { exchangeCodeForSession: async () => ({ error: { message: "secret detail abc", code: "x" } }) } };
    const { GET } = await import("@/app/auth/callback/route");
    const response = await GET(new Request("https://gym.example/auth/callback?code=abc") as never);
    expect(response.headers.get("location")).not.toContain("secret");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

type Action = (...args: never[]) => Promise<unknown>;
const WRITES = ["insert", "update", "upsert", "delete"];
const loaders = import.meta.glob("./app/actions/*.ts", { eager: false }) as Record<string, () => Promise<Record<string, Action>>>;
const load = async (name: string): Promise<Action> => {
  const module = await loaders[`./app/actions/${ACTIONS[name]!.file}`]!();
  return module[name]!;
};
/** Both call shapes: with a previous state and a form, or with the form only. The form always goes last, extra arguments are ignored */
const call = (action: Action, formData: FormData) => (action as unknown as (...args: unknown[]) => Promise<unknown>)(...(action.length >= 2 ? [{}, formData] : action.length === 1 ? [formData] : []));

const NUTRITION_FILE = JSON.stringify({ version: 1, name: "Example menu", targets: [{ kcal: 2000, proteinG: 100 }], foods: [{ name: "Example oats", kcalPer100g: 380, portions: [{ label: "cup", grams: 90 }] }], menu: [{ meals: [{ meal: "breakfast", items: [{ food: "Example oats", amount: 1, unit: "portion", portion: "cup" }] }] }] });
const PROGRAM_FILE = JSON.stringify({
  version: 1, name: "Small", weeks: 1,
  sessions: [{ weekday: 1, title: "Day", sections: [{ label: "Main", kind: "strength", exercises: [{ name: "Mystery lift", fixed: { text: "5 min" } }] }] }],
  progressions: {},
});
const TODAY = new Date().toISOString().slice(0, 10);
/** A form with a valid value for every field any action reads, so an action gets past its validation and reaches the session and the database */
const everyField = (value: string, name = "") => {
  const data = new FormData();
  const names = new Set(Object.values(ACTIONS).flatMap((entry) => entry.ids));
  for (const id of names) data.set(id, value);
  const base: Record<string, string> = {
    currentPassword: "OldPassword123!", password: "a quiet river runs north", confirm: "yes", email: "someone@x.test", confirmation: erasePhrase("en"), privacy_consent: "on", useTargets: "on", decisions: "{}", file: NUTRITION_FILE, name: "Name", goal: "strength", template: "blank",
    day: TODAY, startsOn: TODAY, validFrom: TODAY, measuredOn: TODAY, checkedOn: TODAY, source: "manual", weightValue: "100", weightUnit: "kg", weightMode: "total", reps: "5", rpe: "7", measure: "reps",
    nameEs: "Nombre", nameEn: "Name", descriptionEs: "", descriptionEn: "", category: "strength", equipment: "", defaultMeasure: "", defaultLoadRule: "",
    sleepHours: "7", sleepQuality: "3", sessionEffort: "6", digestiveTolerance: "3", notes: "ok", displayName: "Person", locale: "es", distanceUnit: "km", timeZone: "UTC",
    code: "123456", label: "Phone", factorId: ROW, kcal: "200", proteinG: "10", carbsG: "20", fatG: "5", amount: "100", meal: "lunch",
  };
  for (const [key, text] of Object.entries(base)) data.set(key, text);
  // The password forms type the new password twice
  if (name === "updatePasswordAction") data.set("confirm", "a quiet river runs north");
  if (name === "importProgramAction") data.set("file", PROGRAM_FILE);
  // Merging needs a public exercise that is not the own one
  if (name === "mergeExerciseAction") data.set("targetId", OTHER_ROW);
  return data;
};

function instrument(user: { id: string } | null) {
  const supabase = makeSupabase({}, user);
  const client = supabase.client as unknown as { auth: Record<string, unknown> };
  const auth = client.auth;
  // Every other method of auth is a write or a login attempt: it is recorded and answers like a refusal
  client.auth = new Proxy(auth, {
    get: (target, key: string) => (key === "getUser" ? async () => (mocks.sessionChecks++, (target.getUser as () => Promise<unknown>)()) : key in target ? target[key] : async () => (mocks.authCalls.push(key), { data: { user: null, session: null }, error: { message: "refused", status: 400 } })),
  });
  mocks.client = client;
  return supabase;
}
/** Every string anywhere inside a value */
const strings = (value: unknown): string[] =>
  typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(strings) : value && typeof value === "object" ? Object.entries(value).flatMap(([key, item]) => [key, ...strings(item)]) : [];
const writes = (calls: Call[]) => calls.filter((call) => call.table === "rpc" || WRITES.includes(call.method));

beforeEach(() => {
  mocks.redirect.mockReset();
  vi.stubEnv("NUTRITION_ENABLED", "true");
  mocks.authCalls.length = 0;
  mocks.sessionChecks = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("every action called with no session", () => {
  // signIn, signUp, requestPasswordReset and signOut are public on purpose: they are the way in. Their protection is Supabase and the CAPTCHA
  const names = Object.entries(ACTIONS).filter(([, entry]) => entry.session === "required").map(([name]) => name);

  it.each(names)("%s stops before any read or write", async (name) => {
    const supabase = instrument(null);
    const action = await load(name);
    // A redirect throws in a real request, here it does not: the action itself must stop
    await call(action, everyField(ROW, name)).catch(() => undefined);
    expect(supabase.calls.filter((entry) => entry.table === "rpc" || WRITES.includes(entry.method)), "writes").toEqual([]);
    expect(supabase.calls.filter((entry) => entry.method === "select"), "reads").toEqual([]);
    expect(mocks.authCalls, "auth calls").toEqual([]);
    // Not vacuous: the action itself asked Supabase who the caller is, it did not stop earlier on its input
    expect(mocks.sessionChecks, "getUser was called").toBeGreaterThan(0);
  });

  it.each(names)("%s sends the person to log in or refuses", async (name) => {
    instrument(null);
    const action = await load(name);
    const result = await call(action, everyField(ROW, name)).catch(() => undefined);
    const toLogin = mocks.redirect.mock.calls.some(([target]) => (target as { href: string }).href === "/login");
    // An empty object is what success returns too, so only an explicit error code counts
    const refused = typeof result === "object" && result !== null && typeof (result as { error?: unknown }).error === "string";
    expect(toLogin || refused, "must redirect to /login or return a refusal").toBe(true);
  });
});

describe("every id field of every action with hostile text", () => {
  const HOSTILE = ["not-a-uuid", "' OR '1'='1", "../../etc/passwd", "99999999-9999-4999-8999-99999999999", "x".repeat(5000), ROW.toUpperCase().replace(/-/g, "_"), "[]", "{\"a\":1}"];
  const cases = Object.entries(ACTIONS).filter(([, entry]) => entry.ids.length > 0).flatMap(([name, entry]) => HOSTILE.map((text) => [name, entry.ids, text] as const));

  it.each(cases)("%s ignores %#", async (name, ids, text) => {
    const supabase = instrument({ id: ME });
    const action = await load(name);
    const data = everyField(ROW, name);
    for (const id of ids) data.set(id, text);
    await call(action, data).catch(() => undefined);
    // The hostile text never reaches the database or the auth service, as a value or in any other place
    const carries = (entry: Call) => strings([entry.table, entry.method, entry.args]).some((candidate) => candidate === text || (text.length > 8 && candidate.includes(text.slice(0, 40))));
    expect(supabase.calls.filter(carries)).toEqual([]);
    expect(mocks.authCalls).toEqual([]);
  });
});

describe("positive control: the same calls with valid ids do reach the database", () => {
  const names = Object.entries(ACTIONS).filter(([, entry]) => entry.session === "required" && entry.ids.length > 0).map(([name]) => name);
  it.each(names)("%s", async (name) => {
    const supabase = instrument({ id: ME });
    const action = await load(name);
    await call(action, everyField(ROW, name)).catch(() => undefined);
    // If this fails the form of the tests is too poor to get past the validation, and the hostile cases above would prove nothing
    expect(supabase.calls.length, "reached the database").toBeGreaterThan(0);
  });
});

describe("an owner or role sent in the form", () => {
  const FORGED = { user_id: OTHER, userId: OTHER, created_by: OTHER, owner_id: OTHER, id: OTHER, role: "admin", is_public: "true", status: "active", privacy_consent_at: "2020-01-01" };

  it.each(Object.entries(ACTIONS).filter(([, entry]) => entry.session === "required").map(([name]) => name))("%s never takes them from the form", async (name) => {
    const supabase = instrument({ id: ME });
    const action = await load(name);
    const data = everyField(ROW, name);
    for (const [key, value] of Object.entries(FORGED)) data.set(key, value);
    await call(action, data).catch(() => undefined);
    // Control: the action got as far as the database (see the positive control above), so a forged value had its chance
    if (ACTIONS[name]!.ids.length > 0) expect(supabase.calls.length, "reached the database").toBeGreaterThan(0);
    for (const entry of writes(supabase.calls)) {
      const text = JSON.stringify(entry.args);
      expect(text, `${entry.table}.${entry.method}`).not.toContain(OTHER);
      expect(text, `${entry.table}.${entry.method}`).not.toContain("admin");
    }
  });
});
