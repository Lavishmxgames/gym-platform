import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

import { Button } from "./button";
import { Card } from "./card";
import { StatusBadge } from "./status-badge";

const html = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);

describe("Button", () => {
  it("is a link to a route of the app when it gets an href", () => {
    const out = html(createElement(Button, { href: "/signup", children: "Go" }));
    expect(out).toMatch(/^<a href="\/signup"/);
    expect(out).toContain("min-h-11");
  });

  it("is an anchor of the same page when the href starts with a hash", () => {
    expect(html(createElement(Button, { href: "#datos", variant: "outline", children: "Data" }))).toMatch(/^<a href="#datos"/);
  });

  it("is a real button, type button by default, without an href", () => {
    expect(html(createElement(Button, { children: "Save" }))).toMatch(/^<button type="button"/);
    expect(html(createElement(Button, { type: "submit", children: "Save" }))).toMatch(/^<button type="submit"/);
  });

  it("keeps 44 px at the large size and takes the variant classes", () => {
    const out = html(createElement(Button, { href: "/login", size: "lg", variant: "accent", children: "Go" }));
    expect(out).toContain("h-14");
    expect(out).toContain("min-h-11");
    expect(out).toContain("bg-accent");
  });
});

describe("StatusBadge", () => {
  it("shows an icon and the word for Available, never colour alone", () => {
    const out = html(createElement(StatusBadge, { status: "available", children: "Disponible" }));
    expect(out).toContain("Disponible");
    expect(out).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(out).toContain('data-status="available"');
  });

  it("shows a different shape for Soon: a dashed outline, a clock and the word", () => {
    const soon = html(createElement(StatusBadge, { status: "soon", children: "Pronto" }));
    const available = html(createElement(StatusBadge, { status: "available", children: "Disponible" }));
    expect(soon).toContain("Pronto");
    expect(soon).toContain("border-dashed");
    expect(soon).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(soon.match(/<path d="[^"]*"/)?.[0]).not.toBe(available.match(/<path d="[^"]*"/)?.[0]);
  });
});

describe("Card", () => {
  it("is an article by default, can be another element and takes a tone", () => {
    expect(html(createElement(Card, { children: "x" }))).toMatch(/^<article /);
    expect(html(createElement(Card, { as: "li", tone: "royal", children: "x" }))).toMatch(/^<li [^>]*bg-royal/);
    expect(html(createElement(Card, { tone: "dashed", children: "x" }))).toContain("border-dashed");
  });
});
