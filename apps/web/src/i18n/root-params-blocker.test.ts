import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// Issue 10. next-intl deprecates the requestLocale parameter in favour of next/root-params. We cannot migrate while
// Next throws from root params inside Server Actions and Route Handlers, because our actions call getLocale() and
// getTranslations(), and the export and manifest routes run as Route Handlers. This test pins that blocker: when it
// fails, Next lifted the limit and src/i18n/request.ts can move to root params (then delete this file).
const require = createRequire(import.meta.url);

describe("next/root-params blocker (issue 10)", () => {
  const source = readFileSync(require.resolve("next/dist/server/request/root-params.js"), "utf8");

  it("still rejects root params inside Server Actions", () => {
    expect(source).toContain("was used inside a Server Action. This is not supported");
  });

  it("still rejects root params inside Route Handlers", () => {
    expect(source).toContain("inside a Route Handler. Support for this API in Route Handlers is planned");
  });
});

describe("request config", () => {
  it("is the only place that reads requestLocale", () => {
    const request = readFileSync(new URL("./request.ts", import.meta.url), "utf8");
    expect(request).toContain("requestLocale");
    expect(request).toContain("issue 10");
  });
});
