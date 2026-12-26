import { describe, expect, it } from "vitest";
import { trustedOrigin } from "./origin";

const headers = (values: Record<string, string>) => new Headers(values);

describe("trustedOrigin", () => {
  it("accepts an origin that matches the host", () => {
    expect(trustedOrigin(headers({ origin: "https://app.example", host: "app.example" }))).toBe("https://app.example");
    expect(trustedOrigin(headers({ origin: "http://localhost:3000", host: "localhost:3000" }))).toBe("http://localhost:3000");
  });

  it("prefers the forwarded host and uses the first one of a list", () => {
    expect(
      trustedOrigin(headers({ origin: "https://app.example", host: "internal", "x-forwarded-host": "app.example, proxy" })),
    ).toBe("https://app.example");
  });

  it("rejects a forged origin", () => {
    expect(trustedOrigin(headers({ origin: "https://evil.example", host: "app.example" }))).toBeNull();
    expect(trustedOrigin(headers({ origin: "https://app.example.evil.example", host: "app.example" }))).toBeNull();
  });

  it("rejects plain http unless it is the local machine", () => {
    expect(trustedOrigin(headers({ origin: "http://app.example", host: "app.example" }))).toBeNull();
    expect(trustedOrigin(headers({ origin: "http://127.0.0.1:3000", host: "127.0.0.1:3000" }))).toBe("http://127.0.0.1:3000");
  });

  it("accepts http on the IPv6 loopback and rejects look alikes, LAN addresses and other schemes", () => {
    expect(trustedOrigin(headers({ origin: "http://[::1]:3000", host: "[::1]:3000" }))).toBe("http://[::1]:3000");
    expect(trustedOrigin(headers({ origin: "http://localhost.evil.example", host: "localhost.evil.example" }))).toBeNull();
    expect(trustedOrigin(headers({ origin: "http://192.168.1.5:3000", host: "192.168.1.5:3000" }))).toBeNull();
    expect(trustedOrigin(headers({ origin: "ftp://app.example", host: "app.example" }))).toBeNull();
    expect(trustedOrigin(headers({ origin: "javascript://app.example", host: "app.example" }))).toBeNull();
  });

  it("rejects missing headers and origins that are not web addresses", () => {
    expect(trustedOrigin(headers({ host: "app.example" }))).toBeNull();
    expect(trustedOrigin(headers({ origin: "https://app.example" }))).toBeNull();
    expect(trustedOrigin(headers({ origin: "null", host: "app.example" }))).toBeNull();
    expect(trustedOrigin(headers({ origin: "javascript:alert(1)", host: "app.example" }))).toBeNull();
  });
});
