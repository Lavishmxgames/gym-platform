import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const post = (body: string, headers: Record<string, string> = {}) =>
  POST(new Request("http://localhost:3000/api/csp-report", { method: "POST", body, headers }));

afterEach(() => vi.restoreAllMocks());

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
});
