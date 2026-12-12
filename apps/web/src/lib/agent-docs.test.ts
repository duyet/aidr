import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = execFileSync("git", ["rev-parse", "--show-toplevel"], {
  encoding: "utf8",
}).trim();

const SKILLS = join(ROOT, ".agents/skills");
const REPO_SKILL = /^(aidr-|verify-)|^(changelog|bugsink-triage)$/;

const skillNames = readdirSync(SKILLS).filter((d) => REPO_SKILL.test(d));

function docFiles(): string[] {
  const dirs = (parent: string, file: string) =>
    readdirSync(join(ROOT, parent), { withFileTypes: true })
      .filter(
        (e) => e.isDirectory() && existsSync(join(ROOT, parent, e.name, file))
      )
      .map((e) => `${parent}/${e.name}/${file}`);
  return [
    "AGENTS.md",
    "CLAUDE.md",
    ".agents/skills/README.md",
    ...skillNames.map((d) => `.agents/skills/${d}/SKILL.md`),
    ...dirs("apps", "README.md"),
    ...readdirSync(join(ROOT, "docs/decisions")).map(
      (f) => `docs/decisions/${f}`
    ),
  ].filter((f) => f.endsWith(".md"));
}

function ignored(path: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "-q", path], { cwd: ROOT });
    return true;
  } catch {
    return false;
  }
}

function brokenReferences(file: string): string[] {
  const text = readFileSync(join(ROOT, file), "utf8");
  const here = dirname(join(ROOT, file));
  const skillRoot = file.startsWith(".agents/skills/")
    ? join(ROOT, file.split("/").slice(0, 3).join("/"))
    : here;
  const bases = [
    ROOT,
    here,
    skillRoot,
    join(ROOT, "apps/web"),
    join(ROOT, "apps/ios"),
  ];
  const out: string[] = [];
  for (const m of text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
    if (/^[a-z]+:/.test(m[1])) continue;
    if (!existsSync(resolve(here, m[1]))) out.push(`${file} link ${m[1]}`);
  }
  const quoted =
    /`((?:apps|packages|docs|scripts|\.agents|\.github|videos|plans)\/[A-Za-z0-9_./@-]+)`/g;
  for (const m of text.matchAll(quoted)) {
    const ref = m[1].replace(/[.,]$/, "");
    if (/[<>{}*]|\bX\.Y\.Z\b|vX/.test(ref)) continue;
    if (bases.some((b) => existsSync(join(b, ref)))) continue;
    if (ignored(ref)) continue;
    out.push(`${file} path ${ref}`);
  }
  return out;
}

describe("agent-facing docs", () => {
  it.each(skillNames)(
    "%s opens with its own name and a description",
    (name) => {
      const text = readFileSync(join(SKILLS, name, "SKILL.md"), "utf8");
      expect(text).toMatch(new RegExp(`^---\\n\\n?name: ${name}\\n`));
      expect(text).toMatch(/^description: \S/m);
    }
  );

  it("serves one skills directory to every agent harness", () => {
    for (const harness of [".claude", ".cursor", ".devin"]) {
      const link = join(ROOT, harness, "skills");
      expect(lstatSync(link).isSymbolicLink(), link).toBe(true);
      expect(realpathSync(link)).toBe(realpathSync(SKILLS));
    }
  });

  it("points only at files that exist", () => {
    const broken = docFiles().flatMap(brokenReferences);
    expect(broken).toEqual([]);
  });

  it("keeps the always-loaded root files short", () => {
    const size = (f: string) => readFileSync(join(ROOT, f)).length;
    expect(size("AGENTS.md") + size("CLAUDE.md")).toBeLessThan(5000);
  });
});
