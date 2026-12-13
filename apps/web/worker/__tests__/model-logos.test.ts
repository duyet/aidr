import { existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  curatedLogo,
  LAB_SLUGS,
  labLogoPath,
  labOf,
  modelOrgLogo,
  orgKey,
} from "../model-releases/logos.js";
import {
  fetchOrgAvatar,
  ORG_AVATAR_REFRESH_SEC,
  resolveOrgAvatars,
} from "../model-releases/org-avatars.js";

const publicFile = (path: string) =>
  new URL(`../../public${path}`, import.meta.url);
const migration = readFileSync(
  new URL("../../migrations/0100_hf_org_avatars.sql", import.meta.url),
  "utf8"
);

describe("lab aliases", () => {
  it("reads one lab from every spelling of its name that /api/models has returned", () => {
    // Organization strings as the model_releases table holds them: Hugging
    // Face ids and OpenRouter display names.
    const seen: Record<string, string> = {
      OpenAI: "openai",
      google: "google",
      Google: "google",
      DeepMind: "google",
      Qwen: "qwen",
      alibaba: "qwen",
      facebook: "meta",
      "meta-llama": "meta",
      CohereLabs: "cohere",
      CohereForAI: "cohere",
      thinkingmachines: "thinkingmachines",
      "Z.AI": "zai",
      "z-ai": "zai",
      "zai-org": "zai",
      xAI: "xai",
      "x-ai": "xai",
      mistralai: "mistral",
      "deepseek-ai": "deepseek",
      MiniMaxAI: "minimax",
      "ByteDance Seed": "bytedance",
      "bytedance-seed": "bytedance",
      MoonshotAI: "moonshotai",
      Amazon: "amazon",
      AI21: "ai21",
      ai21labs: "ai21",
      Reka: "reka",
      RekaAI: "reka",
      IBM: "ibm",
      "ibm-granite": "ibm",
      "Stability AI": "stability",
      stabilityai: "stability",
      "black-forest-labs": "blackforestlabs",
      "Black Forest Labs": "blackforestlabs",
    };
    for (const [org, slug] of Object.entries(seen)) {
      expect(labOf(org), org).toBe(slug);
    }
  });

  it("leaves other organizations to the Hugging Face avatar", () => {
    for (const org of [
      "ideogram-ai",
      "ACE-Music",
      "Nanbeige",
      "googlefan",
      "",
    ]) {
      expect(labOf(org), org).toBeNull();
      expect(curatedLogo(org), org).toBeNull();
    }
    expect(orgKey("Black-Forest Labs!")).toBe("blackforestlabs");
  });

  it("serves a curated mark from our own host at a versioned name", () => {
    expect(curatedLogo("OpenAI")).toBe(
      "https://aidr.today/media/providers/openai-v1.png"
    );
  });

  it("has a real PNG for every curated lab (a missing file answers 200 with the SPA shell)", () => {
    expect(LAB_SLUGS.length).toBeGreaterThan(15);
    for (const slug of LAB_SLUGS) {
      const path = labLogoPath(slug);
      expect(existsSync(publicFile(path)), path).toBe(true);
      const head = readFileSync(publicFile(path)).subarray(0, 8);
      expect([...head], path).toEqual([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ]);
    }
  });

  it("keeps the render script and the alias table on the same labs", () => {
    const script = readFileSync(
      new URL("../../scripts/render-model-logos.sh", import.meta.url),
      "utf8"
    );
    const rendered = [...script.matchAll(/^\s+(\w+):[\w-]+/gm)]
      .map((m) => m[1])
      .sort();
    expect(rendered).toEqual([...LAB_SLUGS].sort());
  });

  it("prefers the curated mark, then a stored avatar on Hugging Face's CDN, then nothing", () => {
    const avatar =
      "https://cdn-avatars.huggingface.co/v1/production/uploads/a/b.png";
    expect(modelOrgLogo("Qwen", avatar)).toBe(curatedLogo("Qwen"));
    expect(modelOrgLogo("SteelmanLabs", avatar)).toBe(avatar);
    expect(
      modelOrgLogo("SteelmanLabs", "https://example.com/a.png")
    ).toBeNull();
    expect(modelOrgLogo("SteelmanLabs", null)).toBeNull();
    expect(modelOrgLogo("SteelmanLabs", undefined)).toBeNull();
  });
});

const AVATAR =
  "https://cdn-avatars.huggingface.co/v1/production/uploads/x/y.png";

function d1() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(
    "CREATE TABLE model_releases (key TEXT PRIMARY KEY, org TEXT NOT NULL, released_at INTEGER NOT NULL, weights_url TEXT)"
  );
  raw.exec(migration);
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...next: unknown[]) => statement(sql, next),
    all: async () => ({ results: raw.prepare(sql).all(...(args as never[])) }),
    run: () => raw.prepare(sql).run(...(args as never[])),
  });
  const db = {
    prepare: (sql: string) => statement(sql),
    batch: async (stmts: { run: () => unknown }[]) => stmts.map((s) => s.run()),
  } as unknown as D1Database;
  const model = (
    org: string,
    over: { weights?: string | null; at?: number } = {}
  ) =>
    raw
      .prepare(
        "INSERT INTO model_releases (key, org, released_at, weights_url) VALUES (?, ?, ?, ?)"
      )
      .run(
        `k:${org}`,
        org,
        over.at ?? 1_000_000,
        over.weights === undefined
          ? `https://huggingface.co/${org}/m`
          : over.weights
      );
  const stored = () =>
    raw
      .prepare(
        "SELECT org, avatar_url, checked_at FROM hf_org_avatars ORDER BY org"
      )
      .all();
  return { raw, db, model, stored };
}

const answer = (status: number, body: unknown = {}) =>
  (async () => new Response(JSON.stringify(body), { status })) as never;

describe("fetchOrgAvatar", () => {
  it("reads the avatar URL, treats 404 as no avatar, and refuses a foreign host", async () => {
    expect(
      await fetchOrgAvatar("qwen", answer(200, { avatarUrl: AVATAR }))
    ).toBe(AVATAR);
    expect(await fetchOrgAvatar("jesdga", answer(404))).toBeNull();
    expect(
      await fetchOrgAvatar(
        "x",
        answer(200, { avatarUrl: "https://evil.example/a.png" })
      )
    ).toBeNull();
  });

  it("throws on a Hugging Face failure, so an outage is not stored as a miss", async () => {
    await expect(fetchOrgAvatar("qwen", answer(503))).rejects.toThrow("503");
  });
});

describe("resolveOrgAvatars", () => {
  const NOW = 1_000_000 + 86400;

  it("resolves only Hugging Face organizations without a curated mark, once, and stores a miss", async () => {
    const { db, model, stored } = d1();
    model("Qwen");
    model("SteelmanLabs");
    model("jesdga");
    model("Z.AI", { weights: null });
    const asked: string[] = [];
    const fetcher = (async (url: string) => {
      asked.push(url.split("/organizations/")[1].split("/")[0]);
      return asked.at(-1) === "jesdga"
        ? new Response("{}", { status: 404 })
        : new Response(JSON.stringify({ avatarUrl: AVATAR }));
    }) as never;

    expect(await resolveOrgAvatars(db, NOW, { fetcher })).toBe(2);
    expect(asked.sort()).toEqual(["jesdga", "steelmanlabs"]);
    expect(stored()).toEqual([
      { org: "jesdga", avatar_url: null, checked_at: NOW },
      { org: "steelmanlabs", avatar_url: AVATAR, checked_at: NOW },
    ]);

    asked.length = 0;
    expect(await resolveOrgAvatars(db, NOW + 60, { fetcher })).toBe(0);
    expect(asked).toEqual([]);
    expect(
      await resolveOrgAvatars(db, NOW + ORG_AVATAR_REFRESH_SEC + 1, { fetcher })
    ).toBe(2);
  });

  it("stops at a Hugging Face failure and writes nothing for it, so the next run asks again", async () => {
    const { db, model, stored } = d1();
    model("alpha", { at: 1_000_300 });
    model("beta", { at: 1_000_200 });
    model("gamma", { at: 1_000_100 });
    let calls = 0;
    const fetcher = (async () => {
      calls += 1;
      return calls === 2
        ? new Response("", { status: 503 })
        : new Response(JSON.stringify({ avatarUrl: AVATAR }));
    }) as never;
    expect(await resolveOrgAvatars(db, NOW, { fetcher })).toBe(1);
    expect(calls).toBe(2);
    expect(stored().map((r) => r.org)).toEqual(["alpha"]);
  });

  it("asks for at most the limit per run, newest model first", async () => {
    const { db, model, stored } = d1();
    for (let i = 0; i < 5; i++) model(`org${i}`, { at: 1_000_000 + i });
    const fetcher = (async () =>
      new Response(JSON.stringify({ avatarUrl: AVATAR }))) as never;
    expect(await resolveOrgAvatars(db, NOW, { limit: 2, fetcher })).toBe(2);
    expect(stored().map((r) => r.org)).toEqual(["org3", "org4"]);
  });
});
