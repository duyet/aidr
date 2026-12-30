import { describe, expect, it } from "vitest";
import {
  htmlToMarkdown,
  MARKDOWN_MAX_BYTES,
  truncateMarkdown,
  utf8Bytes,
} from "./html-to-markdown";

const BASE = "https://aidr.today/mcp?lang=en";
const page = (inner: string) =>
  `<html><head><title>x</title><script>var a=1</script></head><body><header>Skip me</header><main class="a">${inner}</main><footer>Foot</footer></body></html>`;
const md = (inner: string) => htmlToMarkdown(page(inner), { baseUrl: BASE });

describe("htmlToMarkdown", () => {
  it("reads only the first <main> and maps headings, paragraphs and lists", () => {
    const out = md(
      "<h1>Title</h1><p>One <strong>bold</strong> and <em>soft</em> <code>code</code>.</p><h2>Part</h2><ul><li>a</li><li>b<ol><li>x</li></ol></li></ul>"
    );
    expect(out).not.toContain("Skip me");
    expect(out).not.toContain("Foot");
    expect(out).toBe(
      "# Title\n\nOne **bold** and *soft* `code`.\n\n## Part\n\n- a\n- b\n  1. x"
    );
  });

  it("makes links absolute and drops javascript, empty and fragment-only links", () => {
    const out = md(
      '<a href="/privacy?lang=en">Privacy</a> <a href="https://x.dev/y">X</a> <a href="javascript:void(0)">JS</a> <a href="#top">Top</a> <a href="/empty"></a>'
    );
    expect(out).toContain("[Privacy](https://aidr.today/privacy?lang=en)");
    expect(out).toContain("[X](https://x.dev/y)");
    expect(out).toContain("JS");
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain("(#top)");
    expect(out).not.toContain("/empty");
  });

  it("drops script, style, svg, nav, form, button and hidden elements with their children", () => {
    const out = md(
      '<p>Keep</p><script>alert(1)</script><style>p{}</style><svg><title>icon</title><g><text>svgtext</text></g></svg><nav><a href="/">navlink</a></nav><form><input/>formtext</form><button>Click<span>deep</span></button><div aria-hidden="true"><div>nested</div>hidden1</div><span hidden>hidden2</span><template><p>tpl</p></template><noscript>ns</noscript><iframe src="/f"></iframe><p>End</p>'
    );
    expect(out).toBe("Keep\n\nEnd");
  });

  it("decodes entities and keeps non-empty image alt only", () => {
    const out = md(
      '<p>Tom &amp; Jerry &lt;3 &#8212; &#x41; &quot;q&quot; &nbsp;ok</p><img alt="Logo" src="/a.png"/><img alt="" src="/b.png"/>'
    );
    expect(out).toContain('Tom & Jerry <3 — A "q" ok');
    expect(out).toContain("Logo");
    expect(out).not.toContain("b.png");
  });

  it("fences pre blocks, quotes blockquotes and renders tables as pipes", () => {
    const out = md(
      "<pre><code>{\n  &quot;a&quot;: 1\n}</code></pre><blockquote><p>Quote</p></blockquote><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>x|y</td></tr></table>"
    );
    expect(out).toContain('```\n{\n  "a": 1\n}\n```');
    expect(out).toContain("> Quote");
    expect(out).toContain("| A | B |\n| --- | --- |\n| 1 | x\\|y |");
  });

  it("collapses whitespace and never leaves two blank lines in a row", () => {
    const out = md("<p>a   \n  b</p>\n\n\n<div></div><div></div><p>c</p>");
    expect(out).toBe("a b\n\nc");
  });
});

describe("truncateMarkdown", () => {
  it("returns short text unchanged", () => {
    expect(truncateMarkdown("a\nb", 100, "cut")).toBe("a\nb");
  });

  it("cuts at a line boundary, stays under the cap and ends with the notice", () => {
    const body = Array.from({ length: 5000 }, (_, i) => `line ${i} é`).join(
      "\n"
    );
    const out = truncateMarkdown(body, MARKDOWN_MAX_BYTES, "NOTICE here");
    expect(utf8Bytes(out)).toBeLessThanOrEqual(MARKDOWN_MAX_BYTES);
    expect(out.endsWith("\n\nNOTICE here")).toBe(true);
    const lines = out.slice(0, -"\n\nNOTICE here".length).split("\n");
    expect(lines.every((line) => /^line \d+ é$/.test(line))).toBe(true);
  });

  it("closes a code fence it cut inside", () => {
    const body = `\`\`\`\n${"x\n".repeat(100)}\`\`\``;
    const out = truncateMarkdown(body, 120, "n");
    expect((out.match(/^```/gm) ?? []).length % 2).toBe(0);
  });
});
