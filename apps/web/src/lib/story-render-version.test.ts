import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  storyRenderFiles,
  storyRenderVersion,
} from "../../scripts/story-render-version";

const roots: string[] = [];

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "story-render-"));
  roots.push(root);
  const base: Record<string, string> = {
    "src/routes/$slug.tsx":
      'import { Page } from "../components/story-page/Page";',
    "src/components/story-page/Page.tsx":
      'import { Chip } from "../Chip";\nimport "../../lib/copy";\nexport const Page = 1;',
    "src/components/Chip.tsx": "export const Chip = 'chip';",
    "src/components/Unused.tsx": "export const Unused = 1;",
    "src/components/story-page/Page.test.tsx": "test",
    "src/lib/copy.ts": "export const copy = 'a';",
  };
  for (const [path, text] of Object.entries({ ...base, ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

describe("storyRenderVersion", () => {
  it("covers the story route and the components it reaches, not tests or other files", () => {
    expect(storyRenderFiles(tree({}))).toEqual([
      "src/components/Chip.tsx",
      "src/components/story-page/Page.tsx",
      "src/routes/$slug.tsx",
    ]);
  });

  it("changes when a reached component changes, so a story UI edit cannot go unnoticed", () => {
    const before = storyRenderVersion(tree({}));
    expect(
      storyRenderVersion(
        tree({ "src/components/Chip.tsx": "export const Chip = 'wide chip';" })
      )
    ).not.toBe(before);
    expect(
      storyRenderVersion(
        tree({ "src/components/story-page/Page.tsx": "export const Page = 2;" })
      )
    ).not.toBe(before);
  });

  it("holds still for files the page does not render from", () => {
    const before = storyRenderVersion(tree({}));
    const changes: Record<string, string>[] = [
      { "src/components/Unused.tsx": "export const Unused = 2;" },
      { "src/components/story-page/Page.test.tsx": "other test" },
      { "src/lib/copy.ts": "export const copy = 'b';" },
    ];
    for (const change of changes) {
      expect(storyRenderVersion(tree(change))).toBe(before);
    }
  });

  it("follows a component added to the story page later", () => {
    const before = storyRenderVersion(tree({}));
    const after = tree({
      "src/components/story-page/Page.tsx":
        'import { New } from "../New";\nexport const Page = 1;',
      "src/components/New.tsx": "export const New = 1;",
    });
    expect(storyRenderFiles(after)).toContain("src/components/New.tsx");
    expect(storyRenderVersion(after)).not.toBe(before);
  });

  it("finds the real story page files in this repo", () => {
    const files = storyRenderFiles();
    expect(files).toContain("src/routes/$slug.tsx");
    expect(files).toContain("src/components/story-page/StoryPage.tsx");
    expect(files).toContain("src/components/story-page/StorySourceLine.tsx");
    expect(files.some((f) => f.includes(".test."))).toBe(false);
    expect(storyRenderVersion()).toMatch(/^[0-9a-f]{12}$/);
  });
});
