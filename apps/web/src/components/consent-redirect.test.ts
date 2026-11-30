// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsentRedirect } from "./consent-redirect";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => vi.unstubAllGlobals());

describe("ConsentRedirect (issue 231)", () => {
  it("replaces the document with the consent screen once, and keeps a link for a browser that did not move", () => {
    const replace = vi.fn();
    vi.stubGlobal("location", { replace });
    const host = document.createElement("div");
    const root = createRoot(host);
    const element = () => createElement(ConsentRedirect, { href: "/es/app/consent", title: "Antes de empezar", label: "Abrir" });
    act(() => root.render(element()));
    act(() => root.render(element()));
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/es/app/consent");
    expect(host.querySelector("h1")?.textContent).toBe("Antes de empezar");
    const link = host.querySelector("a")!;
    expect([link.getAttribute("href"), link.textContent]).toEqual(["/es/app/consent", "Abrir"]);
    act(() => root.unmount());
  });
});
