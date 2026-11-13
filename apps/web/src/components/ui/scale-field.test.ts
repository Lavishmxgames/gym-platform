// @vitest-environment jsdom
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScaleField } from "./scale-field";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The radio group that replaces the selects of the check-in (issue 166): same name and values as before, an explicit no answer
// option, a legend, 44 px targets and the native keyboard behaviour of radios.

const options = [1, 2, 3, 4, 5].map((value) => ({ value: String(value), label: `${value} · Word ${value}` }));
const scale = (props: Partial<Parameters<typeof ScaleField>[0]> = {}) =>
  createElement(ScaleField, { name: "sleepQuality", id: "sleepQuality", legend: "Sleep quality", emptyLabel: "No answer", options, defaultValue: null, ...props });
const html = (props: Partial<Parameters<typeof ScaleField>[0]> = {}) => renderToString(scale(props));

describe("ScaleField markup", () => {
  it("is a fieldset with a legend, six labelled radios of one name, and the no answer option first with an empty value", () => {
    const out = html();
    expect(out).toMatch(/^<fieldset id="sleepQuality"/);
    expect(out).toMatch(/<legend[^>]*>Sleep quality<\/legend>/);
    const radios = out.match(/<input\b[^>]*>/g) ?? [];
    expect(radios).toHaveLength(6);
    for (const radio of radios) {
      expect(radio).toMatch(/type="radio"/);
      expect(radio).toMatch(/name="sleepQuality"/);
      // A positive tabindex would break the native order: radios have none, the browser puts the group in the tab order once
      expect(radio).not.toMatch(/tabindex/);
      const id = radio.match(/\sid="([^"]+)"/)?.[1];
      expect(out).toContain(`<label for="${id}"`);
    }
    expect(radios.map((radio) => radio.match(/value="(\d?)"/)?.[1])).toEqual(["", "1", "2", "3", "4", "5"]);
    expect(out.indexOf("No answer")).toBeLessThan(out.indexOf("1 · Word 1"));
  });

  it("checks the no answer option when nothing was saved, and the saved value otherwise", () => {
    const checked = (out: string) => (out.match(/<input\b[^>]*\bchecked=""[^>]*>/g) ?? []).map((radio) => radio.match(/value="(\d?)"/)?.[1]);
    expect(checked(html())).toEqual([""]);
    expect(checked(html({ defaultValue: 4 }))).toEqual(["4"]);
  });

  it("makes each chip 44 px or more, 16 px, with the state told by border, fill, weight and a check, not by colour alone", () => {
    const out = html();
    for (const label of out.match(/<label\b[^>]*>/g) ?? []) {
      expect(label).toMatch(/\bmin-h-11\b/);
      expect(label).toMatch(/\bmin-w-11\b/);
      expect(label).toMatch(/\btext-base\b/);
      expect(label).toContain("has-checked:border-royal");
      expect(label).toContain("has-checked:bg-tint");
      expect(label).toContain("has-checked:font-semibold");
      // The ring is drawn on the chip, because the radio itself is transparent
      expect(label).toContain("has-focus-visible:outline-focus");
    }
    expect(out.match(/<svg\b/g)).toHaveLength(6);
    expect(out).not.toMatch(/\bstyle=/);
  });

  it("links the help and the error to the group and shows the error with an icon and words", () => {
    const out = html({ help: "Help text", helpId: "quality-help", error: "Check this value" });
    expect(out).toMatch(/<fieldset[^>]*aria-describedby="quality-help sleepQuality-error"/);
    expect(out).toContain('<p id="quality-help"');
    expect(out).toMatch(/<p id="sleepQuality-error"[^>]*><svg[^>]*aria-hidden="true"/);
    expect(html()).not.toContain("aria-describedby");
  });

  it("renders the status region even when it is empty (null), so a later notice is announced, and none when status is not given", () => {
    expect(html({ status: null })).toMatch(/<div role="status"><\/div>/);
    expect(html({ status: "Careful" })).toMatch(/<div role="status">Careful<\/div>/);
    expect(html()).not.toContain('role="status"');
    expect(html({ status: undefined })).not.toContain('role="status"');
  });

  it("can take the focus by script, for the focus after a failed save", () => {
    expect(html()).toMatch(/<fieldset[^>]*tabindex="-1"/);
  });
});

describe("ScaleField in a browser", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });
  const mount = async (props: Partial<Parameters<typeof ScaleField>[0]> = {}) => {
    await act(async () => {
      root.render(createElement("form", null, scale(props)));
    });
  };
  const radio = (value: string) => host.querySelector<HTMLInputElement>(`input[value="${value}"]`)!;
  const sent = () => new FormData(host.querySelector("form")!).get("sleepQuality");

  it("sends an empty value for no answer, as the select did, and the chosen number as text", async () => {
    await mount();
    expect(sent()).toBe("");
    await act(async () => radio("3").click());
    expect(sent()).toBe("3");
    await act(async () => radio("").click());
    expect(sent()).toBe("");
  });

  it("starts on the saved value", async () => {
    await mount({ defaultValue: 5 });
    expect(sent()).toBe("5");
    expect(radio("5").checked).toBe(true);
  });

  it("keeps exactly one option checked in the group", async () => {
    await mount();
    await act(async () => radio("2").click());
    await act(async () => radio("4").click());
    expect([...host.querySelectorAll<HTMLInputElement>("input:checked")].map((input) => input.value)).toEqual(["4"]);
  });

  it("tells the form which value was chosen, once per change", async () => {
    const onSelect = vi.fn();
    await mount({ onSelect });
    await act(async () => radio("2").click());
    await act(async () => radio("").click());
    expect(onSelect.mock.calls).toEqual([["2"], [""]]);
  });

  it("reaches the whole group with one tab stop and no script: every radio is a native radio in one group", async () => {
    await mount();
    const radios = [...host.querySelectorAll<HTMLInputElement>("input")];
    expect(radios).toHaveLength(6);
    // Native radios of one name: the browser moves with the arrow keys and tabs into the group once
    expect(new Set(radios.map((input) => input.name))).toEqual(new Set(["sleepQuality"]));
    expect(radios.every((input) => input.tabIndex === 0)).toBe(true);
    expect(host.querySelector("fieldset")?.getAttribute("tabindex")).toBe("-1");
  });
});
