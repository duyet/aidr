import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { consumePushBatch, PAGE_SIZE } from "../push/consume.js";
import { parseRegistration, upsertDevice } from "../push/devices.js";
import {
  assertPushConfig,
  enqueuePushes,
  type PushMessage,
} from "../push/jobs.js";
import type { Env } from "../types.js";
import { apnsVars, deviceToken, installId, pushDb } from "./push-harness.js";

const NOW = 1_800_000_000_000;

let vars: Record<string, string>;
let db: ReturnType<typeof pushDb>;
let queued: PushMessage[];
let env: Env;

beforeAll(async () => {
  vars = (await apnsVars()).vars;
});

beforeEach(() => {
  db = pushDb();
  queued = [];
  env = {
    DB: db.DB,
    PUSH_ENABLED: "true",
    PUSH_QUEUE: {
      send: async (message: PushMessage) => {
        queued.push(message);
      },
    },
    ...vars,
  } as unknown as Env;
});

function posted(
  channel: string,
  itemId: string,
  status = "sent",
  at = NOW - 60_000
) {
  db.sqlite
    .prepare(
      "INSERT INTO notifications (channel, item_id, target, status, posted_at) VALUES (?, ?, '@t', ?, ?)"
    )
    .run(channel, itemId, status, at);
}

function story(id: string) {
  db.sqlite
    .prepare(
      `INSERT INTO items (id, source_id, url, title, summary, published_at,
                          fetched_at, status, source_lang)
       VALUES (?, 'hn', ?, ?, 'A summary.', 1, 1, 'published', 'en')`
    )
    .run(id, `https://example.test/${id}`, `Title ${id}`);
}

const PAPER_DATE = "2027-01-15";

function paper(date = PAPER_DATE, langs: ("en" | "vi")[] = ["en", "vi"]) {
  const explainer = (tldr: string) =>
    JSON.stringify({
      tldr,
      problem: "p",
      idea: "i",
      steps: ["a", "b"],
      result: "r",
      limits: "l",
    });
  db.sqlite
    .prepare(
      `INSERT INTO paper_of_day (date, item_id, title, paper_url, abstract,
                                 explainer_en, explainer_vi, created_at, updated_at)
       VALUES (?, 'a', 'A paper title', 'https://arxiv.org/abs/2701.00001', 'x', ?, ?, 1, 1)`
    )
    .run(
      date,
      langs.includes("en") ? explainer("English one-liner.") : null,
      langs.includes("vi") ? explainer("Một dòng tiếng Việt.") : null
    );
}

function jobs() {
  return db.sqlite
    .prepare(
      "SELECT kind, lang, ref, status FROM push_jobs WHERE lang != '*' ORDER BY rowid"
    )
    .all();
}

/** The first run only seeds; this gets past it. */
async function started() {
  await enqueuePushes(env, NOW - 3_600_000);
}

describe("enqueuePushes", () => {
  it("does nothing while PUSH_ENABLED is unset", async () => {
    posted("telegram", "a");
    env.PUSH_ENABLED = undefined;
    expect(await enqueuePushes(env, NOW)).toEqual({ skipped: "disabled" });
    expect(jobs()).toEqual([]);
    expect(queued).toEqual([]);
  });

  it("only remembers what is already posted on the first run", async () => {
    posted("telegram", "a");
    await enqueuePushes(env, NOW);
    expect(jobs()).toEqual([
      { kind: "trending", lang: "vi", ref: "a", status: "seeded" },
    ]);
    expect(queued).toEqual([]);
  });

  it("sends the first post after an empty first run", async () => {
    await started();
    posted("telegram", "a");
    await enqueuePushes(env, NOW);
    expect(queued).toHaveLength(1);
  });

  it("makes one job per sent Telegram post and a silent one per edition, once", async () => {
    await started();
    posted("telegram", "a");
    posted("telegram-en", "b");
    posted("telegram", "digest:2027-01-15");
    posted("telegram", "digest:2027-01-15:top");
    posted("telegram-en", "c", "failed");
    posted("facebook-en", "d");
    await enqueuePushes(env, NOW);
    await enqueuePushes(env, NOW);
    expect(queued).toEqual([
      { kind: "trending", lang: "vi", ref: "a", after: 0 },
      { kind: "trending", lang: "en", ref: "b", after: 0 },
      { kind: "refresh", lang: "vi", ref: "2027-01-15", after: 0 },
    ]);
  });

  it("caps trending at two a day in each language", async () => {
    await started();
    for (const id of ["a", "b", "c"]) posted("telegram", id);
    posted("telegram-en", "d");
    const result = await enqueuePushes(env, NOW);
    expect(result).toEqual({ enqueued: 3, capped: 1 });
    expect(queued.map((m) => m.ref)).toEqual(["a", "b", "d"]);
  });

  it("caps all alert kinds at three a day, and a silent refresh counts for none", async () => {
    await started();
    for (const [kind, ref] of [
      ["edition", "e"],
      ["weekly", "w"],
      ["trending", "t"],
    ]) {
      db.sqlite
        .prepare(
          "INSERT INTO push_jobs (kind, lang, ref, created_at, status) VALUES (?, 'vi', ?, ?, 'done')"
        )
        .run(kind as string, ref as string, NOW - 1000);
    }
    posted("telegram", "a");
    posted("telegram", "digest:2027-01-15");
    await enqueuePushes(env, NOW);
    expect(queued.map((m) => m.kind)).toEqual(["refresh"]);
  });

  it("makes a paper job for each language that has its explainer, and never falls back", async () => {
    await started();
    paper(PAPER_DATE, ["en"]);
    await enqueuePushes(env, NOW);
    expect(jobs()).toEqual([
      { kind: "paper", lang: "en", ref: PAPER_DATE, status: "enqueued" },
    ]);
    // Vietnamese arrives later and gets its own job; the English one is not repeated.
    db.sqlite
      .prepare("UPDATE paper_of_day SET explainer_vi = explainer_en")
      .run();
    await enqueuePushes(env, NOW);
    expect(queued.map((m) => [m.kind, m.lang])).toEqual([
      ["paper", "en"],
      ["paper", "vi"],
    ]);
  });

  it("only remembers a pick that was already there on the first run", async () => {
    paper();
    await enqueuePushes(env, NOW - 3_600_000);
    await enqueuePushes(env, NOW);
    expect(queued).toEqual([]);
    expect(jobs().map((j) => j.status)).toEqual(["seeded", "seeded"]);
  });

  it("does not send a pick from an earlier day", async () => {
    await started();
    paper("2027-01-13");
    await enqueuePushes(env, NOW);
    expect(jobs()).toEqual([]);
  });

  it("counts the cap inside a timeline: a full news day still sends the paper", async () => {
    await started();
    for (const [kind, ref] of [
      ["edition", "e"],
      ["weekly", "w"],
      ["trending", "t"],
    ]) {
      db.sqlite
        .prepare(
          "INSERT INTO push_jobs (kind, lang, ref, created_at, status) VALUES (?, 'en', ?, ?, 'done')"
        )
        .run(kind as string, ref as string, NOW - 1000);
    }
    paper();
    await enqueuePushes(env, NOW);
    expect(queued.map((m) => [m.kind, m.lang])).toEqual([
      ["paper", "en"],
      ["paper", "vi"],
    ]);
  });

  it("names what an enabled but half-configured push lacks", () => {
    expect(() =>
      assertPushConfig({ PUSH_ENABLED: "true" } as unknown as Env)
    ).toThrow(/PUSH_QUEUE, APNS_KEY_P8/);
  });
});

describe("consumePushBatch", () => {
  let sentTo: string[];

  const device = async (
    n: number,
    lang: string,
    kinds: string[],
    topics?: string[]
  ) => {
    await upsertDevice(
      db.DB,
      parseRegistration({
        install_id: installId(n),
        token: deviceToken(n),
        env: "production",
        lang,
        kinds,
        topics,
      }) as Exclude<ReturnType<typeof parseRegistration>, { error: string }>,
      NOW
    );
  };

  const run = async (
    message: PushMessage,
    status: (token: string) => Response = () =>
      new Response(null, { status: 200 })
  ) => {
    let acked = false;
    await consumePushBatch(
      {
        messages: [
          {
            body: message,
            ack: () => {
              acked = true;
            },
            retry: () => {},
          },
        ],
      } as unknown as MessageBatch<PushMessage>,
      env,
      async (url) => {
        const token = url.split("/").at(-1) as string;
        sentTo.push(token);
        return status(token);
      }
    );
    return acked;
  };

  const job = () =>
    db.sqlite
      .prepare(
        "SELECT status, cursor, sent, failed FROM push_jobs WHERE lang != '*'"
      )
      .get();

  const trending: PushMessage = {
    kind: "trending",
    lang: "vi",
    ref: "a",
    after: 0,
  };

  beforeEach(async () => {
    sentTo = [];
    story("a");
    db.sqlite
      .prepare(
        "INSERT INTO translations (item_id, lang, title, summary) VALUES ('a', 'vi', 'Tiêu đề', 'Tóm tắt.')"
      )
      .run();
    await started();
    posted("telegram", "a");
    await enqueuePushes(env, NOW);
  });

  it("sends an alert only to that language's devices that chose the kind", async () => {
    await device(1, "vi", ["trending"]);
    await device(2, "vi", []);
    await device(3, "en", ["trending"]);
    expect(await run(trending)).toBe(true);
    expect(sentTo).toEqual([deviceToken(1)]);
    expect(job()).toMatchObject({ status: "done", sent: 1, failed: 0 });
    await run(trending);
    expect(sentTo).toHaveLength(1);
  });

  describe("topics", () => {
    const tag = (category: string | null) =>
      db.sqlite
        .prepare("UPDATE items SET category = ? WHERE id = 'a'")
        .run(category);

    it("sends a story on a device's topic to it and to devices with no filter", async () => {
      tag("Regulation");
      await device(1, "vi", ["trending"], ["policy"]);
      await device(2, "vi", ["trending"], ["chips", "policy"]);
      await device(3, "vi", ["trending"]);
      await device(4, "vi", ["trending"], ["chips"]);
      await run(trending);
      expect(sentTo).toEqual([deviceToken(1), deviceToken(2), deviceToken(3)]);
    });

    it("sends a story on no topic only to devices with no filter", async () => {
      tag(null);
      await device(1, "vi", ["trending"], ["policy"]);
      await device(2, "vi", ["trending"]);
      await run(trending);
      expect(sentTo).toEqual([deviceToken(2)]);
    });

    it("never filters a silent refresh by topic", async () => {
      await device(1, "vi", ["trending"], ["policy"]);
      posted("telegram", "digest:2027-01-15");
      await enqueuePushes(env, NOW);
      await run({ kind: "refresh", lang: "vi", ref: "2027-01-15", after: 0 });
      expect(sentTo).toEqual([deviceToken(1)]);
    });
  });

  describe("paper", () => {
    const paperMsg = (lang: "en" | "vi"): PushMessage => ({
      kind: "paper",
      lang,
      ref: PAPER_DATE,
      after: 0,
    });

    it("goes only to devices in the papers timeline, in the pick's language", async () => {
      paper();
      await enqueuePushes(env, NOW);
      await device(1, "vi", ["paper"]);
      await device(2, "vi", ["trending"]);
      await device(3, "en", ["paper"]);
      await device(4, "vi", ["models"]);
      expect(await run(paperMsg("vi"))).toBe(true);
      expect(sentTo).toEqual([deviceToken(1)]);
    });

    it("is not narrowed by topics", async () => {
      paper();
      await enqueuePushes(env, NOW);
      await device(1, "vi", ["paper"], ["chips"]);
      await run(paperMsg("vi"));
      expect(sentTo).toEqual([deviceToken(1)]);
    });
  });

  it("wakes every device of the language for a refresh", async () => {
    await device(1, "vi", ["trending"]);
    await device(2, "vi", []);
    await device(3, "en", []);
    posted("telegram", "digest:2027-01-15");
    await enqueuePushes(env, NOW);
    await run({ kind: "refresh", lang: "vi", ref: "2027-01-15", after: 0 });
    expect(sentTo).toEqual([deviceToken(1), deviceToken(2)]);
  });

  it("disables a token Apple reports gone", async () => {
    await device(1, "vi", ["trending"]);
    await run(trending, () => new Response(null, { status: 410 }));
    expect(
      db.sqlite.prepare("SELECT disabled_reason FROM push_devices").get()
    ).toEqual({ disabled_reason: "Unregistered" });
    expect(job()).toMatchObject({ sent: 0, failed: 1 });
  });

  it("pages, and a replayed first page resumes after the cursor", async () => {
    for (let n = 1; n <= PAGE_SIZE + 1; n++) {
      await device(n, "vi", ["trending"]);
    }
    queued = [];
    await run(trending);
    expect(sentTo).toHaveLength(PAGE_SIZE);
    expect(queued).toEqual([{ ...trending, after: PAGE_SIZE }]);
    await run(trending);
    expect(sentTo).toHaveLength(PAGE_SIZE + 1);
    expect(job()).toMatchObject({ status: "done", sent: PAGE_SIZE + 1 });
  });

  it("stops the job when Apple refuses the sender", async () => {
    await device(1, "vi", ["trending"]);
    await run(
      trending,
      () =>
        new Response(JSON.stringify({ reason: "InvalidProviderToken" }), {
          status: 403,
        })
    );
    expect(job()).toMatchObject({ status: "auth_error" });
  });

  it("sends nothing once the switch is off", async () => {
    await device(1, "vi", ["trending"]);
    env.PUSH_ENABLED = undefined;
    expect(await run(trending)).toBe(true);
    expect(sentTo).toEqual([]);
  });

  it("never falls back to English for a story with no Vietnamese copy", async () => {
    db.sqlite.prepare("DELETE FROM translations").run();
    await device(1, "vi", ["trending"]);
    await run(trending);
    expect(sentTo).toEqual([]);
    expect(job()).toMatchObject({ status: "done" });
  });
});
