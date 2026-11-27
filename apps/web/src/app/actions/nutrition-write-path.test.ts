import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Issue 210, "Actions with zod, POST only, owner from the session": every write of nutrition is a server action (a POST that Next.js sends and
// no other method), it validates with zod, and there is no route handler under nutrition. The only form that uses GET is the day picker, and it
// carries a date only.

const actionsDir = import.meta.dirname;
const webSrc = join(actionsDir, "..", "..");
const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
};
const actionFiles = readdirSync(actionsDir).filter((name) => /^nutrition(?:-[a-z]+)?\.ts$/.test(name));

describe("the write path of nutrition", () => {
  it("finds the six action files", () => {
    expect([...actionFiles].sort()).toEqual(["nutrition-foods.ts", "nutrition-import.ts", "nutrition-log.ts", "nutrition-menus.ts", "nutrition-targets.ts", "nutrition.ts"]);
  });

  it.each(actionFiles)("%s is a server action file that validates with zod and takes the owner from the session", (name) => {
    const source = readFileSync(join(actionsDir, name), "utf8");
    expect(source.startsWith('"use server"')).toBe(true);
    expect(source).toMatch(/from "zod"|from "@gym\/shared"/);
    expect(source).toMatch(/\.safeParse\(|\.parse\(/);
    expect(source, "no owner from a form field").not.toMatch(/formData\.get\(["'](?:user_id|userId|owner)["']\)/);
  });

  it("has no route handler under the pages of nutrition, so no write has a GET or any other method of its own", () => {
    const files = walk(join(webSrc, "app", "[locale]", "app", "nutrition"));
    expect(files.length).toBeGreaterThan(5);
    expect(files.filter((path) => /(?:^|[\\/])route\.tsx?$/.test(path))).toEqual([]);
  });

  it("uses a GET form in one place only, the day picker, and it holds only the day", () => {
    const files = [...walk(join(webSrc, "components", "nutrition")), ...walk(join(webSrc, "app", "[locale]", "app", "nutrition"))].filter((path) => /\.tsx$/.test(path));
    const getForms = files.filter((path) => /method="get"/i.test(readFileSync(path, "utf8")));
    expect(getForms.map((path) => path.split(/[\\/]/).pop())).toEqual(["day-picker.tsx"]);
    const source = readFileSync(getForms[0] as string, "utf8");
    expect([...source.matchAll(/<input[^>]*\sname="([^"]+)"/g)].map((match) => match[1])).toEqual(["day"]);
  });
});
