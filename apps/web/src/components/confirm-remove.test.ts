import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ConfirmRemove } from "./confirm-remove";

const action = vi.fn();
const render = (look: "text" | "button") =>
  renderToStaticMarkup(
    createElement(ConfirmRemove, {
      action,
      fields: { setId: "s1", workoutLogId: "l1" },
      triggerLabel: "Remove",
      triggerName: "Remove set 2 of Bench",
      question: "Remove set 2 of Bench? It cannot be undone.",
      confirmLabel: "Yes, remove",
      cancelLabel: "Cancel",
      look,
    }),
  );

describe("the confirmation before removing a row of performed data", () => {
  it("starts closed and the first tap only opens the question, nothing is posted", () => {
    const html = render("text");
    expect(html).toMatch(/<details class="group[^"]*">\s*<summary/);
    expect(html).not.toMatch(/<details[^>]* open/);
    // The only form is the Yes one, and it sits after the summary that opens the details
    expect(html.match(/<form\b/g)).toHaveLength(1);
    expect(html.indexOf("<summary")).toBeLessThan(html.indexOf("<form"));
    expect(action).not.toHaveBeenCalled();
  });

  it("the Yes carries the ids the action reads and the Cancel is the summary text once open", () => {
    const html = render("button");
    expect(html).toContain('name="setId" value="s1"');
    expect(html).toContain('name="workoutLogId" value="l1"');
    expect(html).toMatch(/<button type="submit"[^>]*>Yes, remove<\/button>/);
    expect(html).toMatch(/group-open:inline">Cancel</);
    expect(html).toContain("It cannot be undone.");
  });

  it("keeps a full name for a screen reader and with a 44 px target", () => {
    const html = render("text");
    expect(html).toContain('<span aria-hidden="true">Remove</span><span class="sr-only">Remove set 2 of Bench</span>');
    expect(html).toContain("min-h-11");
  });
});
