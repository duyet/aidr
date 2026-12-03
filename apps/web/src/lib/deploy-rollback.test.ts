import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(
  fileURLToPath(
    new URL("../../../../.github/workflows/deploy-web.yml", import.meta.url)
  ),
  "utf-8"
);
const deployJob = workflow.slice(workflow.indexOf("\n  deploy:\n"));
const steps = new Map(
  deployJob
    .split(/\n {6}- name: /)
    .slice(1)
    .map((block) => [block.slice(0, block.indexOf("\n")), block])
);
const order = [...steps.keys()];

describe("deploy-web.yml rollback", () => {
  it("never cancels a running deploy, so a newer push cannot cut it part way", () => {
    expect(deployJob).toMatch(/\n {6}cancel-in-progress: false\n/);
    expect(deployJob).not.toMatch(/cancel-in-progress: true/);
  });

  it("records the live version before the deploy replaces it", () => {
    const record = steps.get("Record previous Worker version") ?? "";
    expect(record).toMatch(/\n {8}id: previous\n/);
    expect(record).toContain("wrangler deployments list");
    expect(record).toContain("GITHUB_OUTPUT");
    expect(order.indexOf("Record previous Worker version")).toBeLessThan(
      order.indexOf("Deploy @aidr/web")
    );
  });

  it("rolls back to that version when a step fails after a successful deploy", () => {
    const rollback = steps.get("Roll back Worker after failed smoke") ?? "";
    expect(rollback).toMatch(
      /\n {8}if: \$\{\{ failure\(\) && steps\.deploy\.outcome == 'success' \}\}/
    );
    expect(rollback).toContain("wrangler rollback");
    expect(rollback).toContain("steps.previous.outputs.version_id");
    expect(order.indexOf("Roll back Worker after failed smoke")).toBe(
      order.length - 1
    );
  });
});
