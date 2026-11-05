import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { announceMax, currentAnnouncement, MaxAnnouncer } from "./max-announcer";

describe("max announcer", () => {
  it("renders an empty polite live region that can take focus, before anything is announced", () => {
    const html = renderToString(createElement(MaxAnnouncer));
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('tabindex="-1"');
  });

  it("keeps the last message for the region to read", () => {
    announceMax("Correction saved");
    expect(currentAnnouncement()).toBe("Correction saved");
  });
});
