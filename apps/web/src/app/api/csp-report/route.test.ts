import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as RouteModule from "./route";

type Route = typeof RouteModule;

// The route keeps a counter in module state, so every test loads a fresh copy
let POST: Route["POST"];
beforeEach(async () => {
  vi.resetModules();
  ({ POST } = await import("./route"));
});

const post = (body: string, headers: Record<string, string> = {}) =>
  POST(new Request("http://localhost:3000/api/csp-report", { method: "POST", body, headers }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("csp report endpoint", () => {
  it("logs the known fields without the query string and answers 204", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = JSON.stringify({
      "csp-report": { "violated-directive": "script-src", "document-uri": "http://x.test/es?token=SECRET", extra: "ignored" },
    });
    const response = await post(body);
    expect(response.status).toBe(204);
    const logged = String(warn.mock.calls[0]?.[1]);
    expect(logged).toContain("script-src");
    expect(logged).not.toContain("SECRET");
    expect(logged).not.toContain("ignored");
  });

  it("masks ids in paths before logging", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = JSON.stringify({
      "csp-report": { "document-uri": "http://x.test/es/app/log/3f2b8c1e-1234-4abc-9def-0123456789ab/12" },
    });
    await post(body);
    const logged = String(warn.mock.calls[0]?.[1]);
    expect(logged).toContain("/es/app/log/:id/:id");
    expect(logged).not.toContain("3f2b8c1e");
  });

  it("drops unknown directive and disposition values", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await post(JSON.stringify({ "csp-report": { "violated-directive": "<script>x</script>", disposition: "evil" } }));
    const logged = String(warn.mock.calls[0]?.[1]);
    expect(logged).not.toContain("script>");
    expect(logged).not.toContain("evil");
  });

  it("limits a streamed body that has no content-length", async () => {
    const stream = new ReadableStream({
      start(controller) {
        for (let i = 0; i < 20; i++) controller.enqueue(new TextEncoder().encode("x".repeat(1000)));
        controller.close();
      },
    });
    const request = new Request("http://localhost:3000/api/csp-report", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect((await POST(request)).status).toBe(413);
  });

  it("counts bytes, not characters", async () => {
    expect((await post("é".repeat(5000))).status).toBe(413);
  });

  it("stops logging after too many reports in a minute", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    for (let i = 0; i < 40; i++) await post(JSON.stringify({ "csp-report": { "violated-directive": "script-src" } }));
    vi.useRealTimers();
    expect(warn.mock.calls.length).toBe(30);
  });

  it("rejects a large body", async () => {
    const response = await post("x".repeat(9000));
    expect(response.status).toBe(413);
  });

  it("ignores malformed input without failing", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await post("not json")).status).toBe(204);
  });

  it("logs only the first token of a directive", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await post(JSON.stringify({ "csp-report": { "violated-directive": "script-src <img src=x> /es/app/log/99" } }));
    const logged = String(warn.mock.calls[0]?.[1]);
    expect(logged).toContain('"violated-directive":"script-src"');
    expect(logged).not.toContain("img");
  });

  it("masks an id that sits at the cut limit and strips credentials", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const uri = `http://user:pass@x.test/${"a".repeat(170)}/3f2b8c1e-1234-4abc-9def-0123456789ab`;
    await post(JSON.stringify({ "csp-report": { "document-uri": uri } }));
    const logged = String(warn.mock.calls[0]?.[1]);
    expect(logged).not.toContain("3f2b8c1e");
    expect(logged).not.toContain("pass");
  });

  it("starts a new window when the clock goes backwards and reports what was dropped", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-01T00:10:00Z"));
    const report = JSON.stringify({ "csp-report": { "violated-directive": "script-src" } });
    for (let i = 0; i < 35; i++) await post(report);
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    await post(report);
    vi.useRealTimers();
    expect(warn.mock.calls.filter((c) => c[0] === "csp reports suppressed")).toEqual([["csp reports suppressed", 5]]);
    expect(warn.mock.calls.filter((c) => c[0] === "csp violation").length).toBe(31);
  });

  it("answers 400 when the client aborts the stream", async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.error(new Error("aborted"));
      },
    });
    const request = new Request("http://localhost:3000/api/csp-report", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect((await POST(request)).status).toBe(400);
  });

  it("ignores a body that is null, an array or a non object report", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const body of ["null", "[]", '{"csp-report":"x"}', '{"csp-report":[1]}', ""]) {
      expect((await post(body)).status).toBe(204);
    }
  });

  it("refuses requests over the budget of the minute before it reads the body, and starts again with the next minute", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-26T10:00:00Z"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = JSON.stringify({ "csp-report": { "violated-directive": "script-src" } });
    for (let i = 0; i < 120; i++) expect((await post(body)).status, `request ${i + 1}`).toBe(204);
    const refused = await post(body);
    expect(refused.status).toBe(429);
    expect(await refused.text()).toBe("");
    // Not even an oversized body is read once the budget is spent
    const huge = new Request("http://localhost:3000/api/csp-report", { method: "POST", body: "x".repeat(9000) });
    const read = vi.spyOn(huge.body as ReadableStream, "getReader");
    expect((await POST(huge)).status).toBe(429);
    expect(read).not.toHaveBeenCalled();
    vi.setSystemTime(new Date("2026-12-26T10:01:01Z"));
    expect((await post(body)).status).toBe(204);
  });
});
