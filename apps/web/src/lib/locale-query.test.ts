import { describe, expect, it } from "vitest";
import { pathWithKeptQuery } from "./locale-query";

const search = (query: string) => new URLSearchParams(query);

describe("the query a language switch keeps", () => {
  it("keeps reset=1 and saved=1 and nothing else", () => {
    expect(pathWithKeptQuery("/app/account", search("reset=1"))).toBe("/app/account?reset=1");
    // The notice of "sign out on all devices" has its own value
    expect(pathWithKeptQuery("/login", search("signedout=all"))).toBe("/login?signedout=all");
    expect(pathWithKeptQuery("/login", search("signedout=1"))).toBe("/login");
    expect(pathWithKeptQuery("/app/account", search("saved=1&reset=1"))).toBe("/app/account?reset=1&saved=1");
    expect(pathWithKeptQuery("/app/progress", search("range=6m&token=abc&saved=1"))).toBe("/app/progress?saved=1");
  });

  it("drops every other name and every other value", () => {
    expect(pathWithKeptQuery("/app/log", search("error=x&day=2026-11-04"))).toBe("/app/log");
    expect(pathWithKeptQuery("/app/account", search("reset=2"))).toBe("/app/account");
    expect(pathWithKeptQuery("/app/account", search("saved=<script>"))).toBe("/app/account");
    expect(pathWithKeptQuery("/app/account", search("reset=1&reset=2"))).toBe("/app/account?reset=1");
  });

  it("works without any query", () => {
    expect(pathWithKeptQuery("/app", search(""))).toBe("/app");
    expect(pathWithKeptQuery("/app", null)).toBe("/app");
  });
});
