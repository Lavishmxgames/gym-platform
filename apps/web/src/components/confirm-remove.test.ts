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
    // The form is inside the details and after the summary closes, never inside the summary
    expect(html.indexOf("</summary>")).toBeLessThan(html.indexOf("<form"));
    expect(html.indexOf("<form")).toBeLessThan(html.indexOf("</details>"));
    expect(action).not.toHaveBeenCalled();
  });

  it("the Yes carries the ids the action reads and the Cancel is the summary text once open", () => {
    const html = render("button");
    expect(html).toContain('name="setId" value="s1"');
    expect(html).toContain('name="workoutLogId" value="l1"');
    expect(html).toContain('name="confirm" value="yes"');
    expect(html).toMatch(/<form[^>]*role="group"[^>]*aria-label="Remove set 2 of Bench\? It cannot be undone\."/);
    expect(html).toMatch(/<button type="submit"[^>]*>Yes, remove<\/button>/);
    expect(html).toMatch(/group-open:inline">Cancel</);
    expect(html).toContain("It cannot be undone.");
  });

  it("keeps a full name for a screen reader and with a 44 px target", () => {
    const html = render("text");
    expect(html).toContain('<span aria-hidden="true">Remove</span><span class="sr-only">Remove set 2 of Bench</span>');
    expect(html).toContain("min-h-11");
  });

  it.each(["text", "button"] as const)("hides the disclosure marker in the %s look, also in Safari", (look) => {
    const html = render(look);
    expect(html).toMatch(/<summary[^>]*list-none[^>]*-webkit-details-marker/);
  });

  it("escapes a hostile name in the screen reader name, the question and the hidden value", () => {
    const hostile = `Bench "x" <b>&</b> it's 😀`;
    const html = renderToStaticMarkup(
      createElement(ConfirmRemove, { action, fields: { setId: hostile }, triggerLabel: "Remove", triggerName: hostile, question: hostile, confirmLabel: "Yes", cancelLabel: "No", look: "text" }),
    );
    expect(html).not.toContain("<b>");
    expect(html).not.toContain(`"x"`);
    expect(html).toContain("&lt;b&gt;&amp;&lt;/b&gt;");
    expect(html).toContain("&quot;x&quot;");
    expect(html).toContain("it&#x27;s 😀");
    expect(html.match(/&lt;b&gt;/g)).toHaveLength(4);
  });
});
