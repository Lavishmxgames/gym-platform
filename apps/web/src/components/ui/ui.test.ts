import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

import { Button } from "./button";
import { BlockError } from "./block-error";
import { Card, quietRowClass } from "./card";
import { Field, FormMessage, helpClass, inputClass, labelClass, selectClass, textareaClass, type Control } from "./field";
import { Page } from "./page";
import { PageHeader } from "./page-header";
import { Panel } from "./panel";
import { Section } from "./section";
import { StatusBadge } from "./status-badge";
import { StatusChip, StatusIcon, type ChipState, type ChipTone } from "./status-chip";
import { TextLink } from "./text-link";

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

describe("Field", () => {
  const field = (props: Partial<Parameters<typeof Field>[0]> = {}) =>
    html(
      createElement(Field, {
        id: "sleepQuality",
        label: "Sleep quality",
        children: (control: Control) => createElement("select", { ...control, name: "sleepQuality", className: selectClass }),
        ...props,
      }),
    );

  it("ties the label to the control with for and id", () => {
    const out = field();
    expect(out).toMatch(/<label for="sleepQuality"[^>]*>Sleep quality<\/label>/);
    expect(out).toMatch(/<select id="sleepQuality"/);
  });

  it("makes an id when none is given, the same one on the label and the control", () => {
    const out = html(createElement(Field, { label: "Sleep quality", children: (control: Control) => createElement("select", { ...control, className: selectClass }) }));
    const labelFor = out.match(/<label for="([^"]+)"/)?.[1];
    expect(labelFor).toBeTruthy();
    expect(out).toContain(`id="${labelFor}"`);
  });

  it("lists the help, the error and the extra ids in aria-describedby, and marks the control invalid only with an error", () => {
    const plain = field({ help: "Help text" });
    expect(plain).toMatch(/<select[^>]*aria-describedby="sleepQuality-help"/);
    expect(plain).not.toContain("aria-invalid");
    expect(plain).toContain('<p id="sleepQuality-help"');

    const full = field({ help: "Help text", error: "Pick one", describedBy: "form-status" });
    expect(full).toMatch(/<select[^>]*aria-describedby="sleepQuality-help sleepQuality-error form-status"/);
    expect(full).toMatch(/<select[^>]*aria-invalid="true"/);
    expect(full).toContain('id="sleepQuality-error"');
    expect(full).toContain("Pick one");
  });

  it("puts the help under the control and the error after the help", () => {
    const out = field({ help: "Help text", error: "Pick one" });
    expect(out.indexOf("<label")).toBeLessThan(out.indexOf("<select"));
    expect(out.indexOf("<select")).toBeLessThan(out.indexOf("Help text"));
    expect(out.indexOf("Help text")).toBeLessThan(out.indexOf("Pick one"));
  });

  it("can name the help id, for a help that something else points at", () => {
    expect(field({ help: "Help text", helpId: "effort-help" })).toMatch(/aria-describedby="effort-help"/);
  });

  it("writes an error with an icon and words, never colour alone", () => {
    const out = field({ error: "Pick one" });
    expect(out).toMatch(/<p id="sleepQuality-error"[^>]*><svg[^>]*aria-hidden="true"/);
    expect(out).toContain("text-danger");
  });
});

describe("the classes of the fields", () => {
  const source = readFileSync(join(import.meta.dirname, "field.tsx"), "utf8");

  it("keep 52 px, 16 px text and the access look on input, select and textarea", () => {
    for (const classes of [inputClass, selectClass, textareaClass]) {
      expect(classes).toContain("min-h-13");
      expect(classes).toContain("text-base");
      expect(classes).toContain("border-[1.5px]");
      expect(classes).toContain("border-gray");
      expect(classes).toContain("bg-surface");
    }
  });

  it("never truncate, cut or fix a small width on a field or its label", () => {
    expect(source).not.toMatch(/\btruncate\b|\btext-ellipsis\b|\bline-clamp-|\bwhitespace-nowrap\b|\boverflow-hidden\b/);
    expect(source).not.toMatch(/(?<![\w-])(?:max-)?w-(?:\d{1,2}|\[\d+px\])\b/);
    expect(source).not.toMatch(/\btext-xs\b/);
    expect(source).not.toMatch(/\bstyle=/);
  });

  it("keep the support text at 14 px and the label at 15 px", () => {
    expect(helpClass).toContain("text-sm");
    expect(labelClass).toContain("text-[15px]");
  });
});

describe("FormMessage", () => {
  it("has an icon and the words, danger for an error and success for a result, 14 px or 16 px", () => {
    const error = html(createElement(FormMessage, { tone: "error", children: "Check the answers" }));
    expect(error).toContain("text-danger");
    expect(error).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(error).toContain("Check the answers");
    expect(error).toContain("text-sm");
    const saved = html(createElement(FormMessage, { tone: "success", size: "base", id: "saved", role: "status", children: "Saved" }));
    expect(saved).toContain("text-success");
    expect(saved).toContain("text-base");
    expect(saved).toContain('id="saved"');
    expect(saved).toContain('role="status"');
  });

  it("draws a different icon for an error and for a result", () => {
    const icon = (tone: "error" | "success") => html(createElement(FormMessage, { tone, children: "x" })).match(/<path d="[^"]*"/)?.[0];
    expect(icon("error")).not.toBe(icon("success"));
  });
});

describe("PageHeader", () => {
  it("has one h1, an eyebrow and an intro, and is not a banner", () => {
    const out = html(createElement(PageHeader, { eyebrow: "Progress", title: "One rep max", intro: "Your best single" }));
    expect(out.match(/<h1\b/g)).toHaveLength(1);
    expect(out).toContain("Progress");
    expect(out).toContain("Your best single");
    expect(out).not.toMatch(/<header\b/);
    expect(out).not.toMatch(/<h[2-6]\b/);
  });

  it("uses the royal eyebrow at 14 px and the gray intro at 16 px, and leaves out what it does not get", () => {
    const out = html(createElement(PageHeader, { eyebrow: "Progress", title: "Title", intro: "Intro" }));
    expect(out).toMatch(/<p class="[^"]*text-sm[^"]*text-royal/);
    expect(out).toMatch(/<p class="[^"]*text-base[^"]*text-gray/);
    const bare = html(createElement(PageHeader, { title: "Title" }));
    expect(bare.match(/<p\b/g)).toBeNull();
    expect(bare.match(/<h1\b/g)).toHaveLength(1);
  });
});

describe("Panel", () => {
  it("is a section by default, can be another element and takes a tone, with no hover lift", () => {
    expect(html(createElement(Panel, { children: "x" }))).toMatch(/^<section /);
    const tint = html(createElement(Panel, { tone: "tint", as: "div", role: "note", children: "x" }));
    expect(tint).toMatch(/^<div [^>]*bg-tint/);
    expect(tint).toContain('role="note"');
    expect(html(createElement(Panel, { children: "x" }))).not.toContain("card-lift");
  });
});

describe("Button, extra pieces of this step", () => {
  it("has a danger variant and passes aria props and autofocus to a real button", () => {
    const out = html(createElement(Button, { variant: "danger", "aria-label": "Remove", "aria-describedby": "hint", autoFocus: true, children: "Yes" }));
    expect(out).toContain("border-danger");
    expect(out).toContain('aria-label="Remove"');
    expect(out).toContain('aria-describedby="hint"');
  });
});

describe("Page", () => {
  it("is the one main landmark, the target of the skip link, up to 1040 px wide with the rhythm of the anatomy", () => {
    const out = html(createElement(Page, { children: "x" }));
    expect(out).toMatch(/^<main id="main-content" tabindex="-1"/);
    expect(out).toContain("max-w-260");
    // 28 px between blocks on a phone, 32 on a tablet and 40 on a desktop
    for (const gap of ["gap-7", "sm:gap-8", "lg:gap-10"]) expect(out).toContain(gap);
  });
});

describe("PageHeader with an action", () => {
  it("puts the one action beside the title from 640 px and full width below, and has no banner", () => {
    const out = html(createElement(PageHeader, { title: "Programs", intro: "One line", action: createElement("a", { href: "/new" }, "New") }));
    expect(out).toContain("sm:flex-row");
    expect(out).toContain('href="/new"');
    expect(out.match(/<h1\b/g)).toHaveLength(1);
    expect(out).not.toMatch(/<header\b/);
  });

  it("draws no wrapper for the action when a page only reads", () => {
    const out = html(createElement(PageHeader, { title: "Progress", intro: "One line" }));
    expect(out).not.toContain("shrink-0");
  });

  it("uses the title scale of the anatomy: 30, 36 from 640 px, 40 from 1024 px", () => {
    const out = html(createElement(PageHeader, { title: "Today" }));
    expect(out).toContain("text-title");
    expect(out).toContain("sm:text-title-md");
    expect(out).toContain("lg:text-title-lg");
  });
});

describe("Section", () => {
  it("is a region named by its h2, with the title on the background and the help in gray 14 px", () => {
    const out = html(createElement(Section, { id: "week", title: "This week", subtitle: "1 of 4", children: createElement("p", null, "content") }));
    expect(out).toMatch(/^<section aria-labelledby="week-title"/);
    expect(out).toMatch(/<h2 id="week-title"[^>]*text-section[^>]*>This week<\/h2>/);
    expect(out).toMatch(/<p id="week-subtitle" class="text-sm text-gray">1 of 4<\/p>/);
    expect(out.indexOf("<h2")).toBeLessThan(out.indexOf("content"));
    expect(out).not.toContain("bg-");
  });

  it("leaves out the help and the link it does not get, and takes a link with a 44 px target", () => {
    const bare = html(createElement(Section, { id: "a", title: "A", children: "x" }));
    expect(bare).not.toContain("<p");
    expect(bare).not.toContain("<a ");
    const linked = html(createElement(Section, { id: "a", title: "A", link: { href: "/app/programs/1", label: "See" }, children: "x" }));
    expect(linked).toMatch(/<a href="\/app\/programs\/1"[^>]*min-h-11/);
  });
});

describe("Card levels", () => {
  it("has three levels that do not move: no hover lift", () => {
    for (const level of ["primary", "secondary", "quiet"] as const) {
      const out = html(createElement(Card, { level, children: "x" }));
      expect(out).toMatch(/^<div /);
      expect(out).not.toContain("card-lift");
      expect(out).not.toContain("transition");
    }
  });

  it("makes the primary one navy with the light focus ring, the secondary one a surface with a thin border and the quiet one hairlines only", () => {
    const primary = html(createElement(Card, { level: "primary", children: "x" }));
    expect(primary).toContain("bg-navy");
    expect(primary).toContain("on-dark");
    expect(primary).toContain("rounded-[28px]");
    const secondary = html(createElement(Card, { level: "secondary", children: "x" }));
    expect(secondary).toContain("bg-surface");
    expect(secondary).toContain("border border-gray/25");
    const quiet = html(createElement(Card, { level: "quiet", as: "ul", children: "x" }));
    expect(quiet).toMatch(/^<ul /);
    expect(quiet).toContain("border-t");
    expect(quiet).not.toMatch(/\bbg-/);
    expect(quietRowClass).toContain("border-b");
    expect(quietRowClass).toContain("min-h-18");
  });

  it("keeps the old tones for the public home page", () => {
    expect(html(createElement(Card, { tone: "navy", children: "x" }))).toContain("card-lift");
  });
});

describe("StatusChip", () => {
  const states: ChipState[] = ["done", "pending", "partial", "missed", "active"];
  const tones: ChipTone[] = ["dark", "tint", "light"];

  it("carries an icon, a word and a state in every tone, never colour alone", () => {
    for (const state of states) {
      for (const tone of tones) {
        const out = html(createElement(StatusChip, { state, tone, children: "Word" }));
        expect(out).toMatch(/<svg[^>]*aria-hidden="true"/);
        expect(out).toContain("Word");
        expect(out).toContain(`data-state="${state}"`);
      }
    }
  });

  it("gives each state its own icon", () => {
    const paths = states.map((state) => html(createElement(StatusChip, { state, children: "x" })).match(/<path d="([^"]*)"/)?.[1]);
    expect(new Set(paths).size).toBe(states.length);
  });

  it("changes the shape as well: a dashed outline for pending, a plain one for missed, a fill for done", () => {
    const shape = (state: ChipState) => html(createElement(StatusChip, { state, children: "x" }));
    expect(shape("pending")).toContain("border-dashed");
    expect(shape("missed")).toContain("border-[1.5px]");
    expect(shape("missed")).not.toContain("border-dashed");
    expect(shape("done")).toMatch(/bg-accent/);
    expect(shape("done")).not.toContain("border-");
  });

  it("is at least 14 px and uses no red or green of judgment", () => {
    for (const state of states) {
      const out = html(createElement(StatusChip, { state, children: "x" }));
      expect(out).toContain("text-sm");
      expect(out).not.toMatch(/red|green|danger|success/);
    }
  });

  it("draws the icon of a day of rest too, as a plain dash", () => {
    expect(html(createElement(StatusIcon, { state: "rest" }))).toContain('d="M4.5 8h7"');
  });
});

describe("TextLink", () => {
  it("is a link with a 44 px target and an arrow that assistive technology skips", () => {
    const out = html(createElement(TextLink, { href: "/app/progress", children: "See it" }));
    expect(out).toMatch(/^<a href="\/app\/progress"[^>]*min-h-11[^>]*min-w-11/);
    expect(out).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(out).toContain("text-royal");
  });

  it("has a light variant for the navy card", () => {
    expect(html(createElement(TextLink, { href: "/x", tone: "dark", children: "x" }))).toContain("text-surface");
  });
});

describe("BlockError", () => {
  it("says what happened with an icon and words, and links to load the page again", () => {
    const out = html(createElement(BlockError, { message: "Could not load", retry: "Try again", href: "/app" }));
    expect(out).toContain("Could not load");
    expect(out).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(out).toContain('href="/app"');
    expect(out).toContain("Try again");
  });
});
