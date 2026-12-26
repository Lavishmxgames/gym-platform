import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { programFailure } from "@/lib/program-failure";
import { failure } from "@/lib/nutrition-write";
import { isRateLimited, WRITE_RATE_LIMITED } from "@/lib/write-limit";

// The refusal of the write limit (migration 0050, ADR 0046) is read by its SQLSTATE only, and every surface that can show it has a sentence in es and en.

const messages = (locale: string) => JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "messages", `${locale}.json`), "utf8")) as Record<string, Record<string, unknown>>;
const refusal = { code: WRITE_RATE_LIMITED, message: "write_rate_limited: too many writes, try again in a few minutes" };

describe("the write limit", () => {
  it("is recognised by its code and by nothing else", () => {
    expect(isRateLimited({ code: refusal.code })).toBe(true);
    expect(isRateLimited({ code: "23514" })).toBe(false);
    expect(isRateLimited({ code: "GY428" })).toBe(false);
    expect(isRateLimited({})).toBe(false);
  });

  it("is told apart from the caps and from an outage in the shared failure mappers", () => {
    expect(failure(refusal)).toBe("rate_limited");
    expect(programFailure(refusal)).toBe("rate_limited");
    expect(failure({ code: "23514", message: "limit_reached: at most 50" })).toBe("limit_reached");
    expect(failure({})).toBe("unavailable");
    expect(programFailure({ code: "23514", message: "limit_reached: x" })).toBe("limit_reached");
  });

  it("has a fixed sentence in Spanish and English in every place that can show it, with no counter or limit in it", () => {
    for (const locale of ["es", "en"]) {
      const all = messages(locale);
      const places: [string, unknown][] = [
        ["Log", all["Log"]?.["errors"]],
        ["Maxes", all["Maxes"]?.["errors"]],
        ["Programs", all["Programs"]?.["errors"]],
        ["Programs.import", (all["Programs"]?.["import"] as Record<string, unknown>)?.["errors"]],
        ["CheckIn", all["CheckIn"]?.["errors"]],
        ["CheckIn.weight", (all["CheckIn"]?.["weight"] as Record<string, unknown>)?.["errors"]],
        ["Nutrition", all["Nutrition"]?.["errors"]],
      ];
      for (const [name, errors] of places) {
        const text = (errors as Record<string, unknown>)?.["rate_limited"];
        expect(typeof text, `${locale} ${name}`).toBe("string");
        expect(text as string, `${locale} ${name}`).not.toMatch(/\d|GY429|write_rate|trigger|bucket/i);
      }
    }
  });
});
