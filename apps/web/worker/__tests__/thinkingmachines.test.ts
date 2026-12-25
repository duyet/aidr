import { describe, expect, it } from "vitest";
import { parseThinkingMachinesBlog } from "../sources/thinkingmachines.js";

const HTML = `
<ol>
  <li><a class="post-item-link" href="/blog/taming-reward-seeking/">
    <h2>Taming Reward Seeking</h2>
    <time datetime="2026-12-23">Dec 23, 2026</time>
  </a></li>
  <li><a class="post-item-link" href="/blog/lora/">
    <h2>LoRA Without Regret</h2>
  </a></li>
  <li><a href="/blog/not-a-card/"><h2>Skipped</h2><time datetime="2026-01-01">Jan 1</time></a></li>
</ol>
`;

describe("parseThinkingMachinesBlog", () => {
  it("keeps dated post cards and drops a card with no datetime", () => {
    const items = parseThinkingMachinesBlog(HTML);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      url: "https://thinkingmachines.ai/blog/taming-reward-seeking/",
      title: "Taming Reward Seeking",
    });
    expect(items[0].publishedAt).toBe(Date.parse("2026-12-23"));
  });
});
