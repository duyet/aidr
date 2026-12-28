import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SITE_NAME, SITE_TITLE_VI } from "./site";

const cli = readFileSync(
  new URL(
    "../../../../.agents/skills/verify-aidr/bin/verify-aidr",
    import.meta.url
  ),
  "utf8"
);

function homeIdentity(): string[] {
  const block = /const HOME_IDENTITY = \[([\s\S]*?)\];/.exec(cli)?.[1];
  if (!block) throw new Error("HOME_IDENTITY not found in verify-aidr");
  return [...block.matchAll(/"([^"]*)"/g)].map((match) => match[1]);
}

describe("verify-aidr homepage identity", () => {
  it("checks for the title the homepage serves", () => {
    expect(homeIdentity()).toContain(SITE_TITLE_VI);
    expect(homeIdentity()).toContain(SITE_NAME);
  });

  it("checks no other homepage title", () => {
    const titles = homeIdentity().filter((s) => s.endsWith("| AI;DR"));
    expect(titles).toEqual([SITE_TITLE_VI]);
  });
});
