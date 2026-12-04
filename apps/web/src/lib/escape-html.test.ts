import { describe, expect, it } from "vitest";
import { escapeHtml as alertEscape } from "../../worker/notify/alert.js";
import { escapeHtml } from "./escape-html";

describe("escapeHtml", () => {
  it("escapes every character that can break out of text or a quoted attribute", () => {
    expect(escapeHtml(`<a href="x">Tom & 'Jerry'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;"
    );
  });

  it("escapes the ampersand first so entities are not double-expanded wrongly", () => {
    expect(escapeHtml("&lt;")).toBe("&amp;lt;");
  });

  it("is the one definition the notify alert re-exports", () => {
    expect(alertEscape).toBe(escapeHtml);
  });
});
