import assert from "node:assert/strict";
import {
  copyRows,
  integerPrimaryKey,
  rewriteForNewAccount,
  switchDecision,
} from "./account-cutover.js";

const live = "7df185a18b98382c3240fa7ac4a37075";
const liveDb = "0c8f3efe-0427-4268-8d9f-bb1a4bcbe427";
const deletedDb = "7ec0478c-d9b0-4d55-8812-c0bd37409b32";
const nextDb = "15bbc406-13ed-4c0d-94f8-1fef4d01f51b";
const dirtyDb = "07f9f451-e5d1-4c34-8ab8-1a924a014267";

const rewritten = rewriteForNewAccount(
  {
    account_id: live,
    configPath: "/tmp/wrangler.toml",
    userConfigPath: "/tmp/wrangler.toml",
    routes: [{ pattern: "aidr.today", custom_domain: true }],
    d1_databases: [
      { binding: "DB", database_name: "aidr", database_id: liveDb },
    ],
    vars: { EMAIL_FROM: "digest@aidr.today" },
  },
  nextDb
);

assert.equal(rewritten.account_id, "18bb51bef63a88086717388ed7f3008e");
assert.equal(rewritten.routes, undefined);
assert.equal(rewritten.configPath, undefined);
assert.equal(
  (
    rewritten.d1_databases as { database_id: string; database_name: string }[]
  )[0]?.database_id,
  nextDb
);
assert.equal(
  (rewritten.d1_databases as { database_name: string }[])[0]?.database_name,
  "aidr-next"
);
assert.equal(
  (rewritten.vars as { INGEST_SCHEDULER_PAUSED: string })
    .INGEST_SCHEDULER_PAUSED,
  "true"
);
assert.equal(JSON.stringify(rewritten).includes("custom_domain"), false);
assert.equal(JSON.stringify(rewritten).includes(live), false);

assert.throws(
  () => rewriteForNewAccount({ d1_databases: [] }, nextDb),
  /DB binding/
);
assert.throws(
  () => rewriteForNewAccount({ d1_databases: [{ binding: "DB" }] }, liveDb),
  /live, dirty, or deleted/
);
assert.throws(
  () => rewriteForNewAccount({ d1_databases: [{ binding: "DB" }] }, dirtyDb),
  /live, dirty, or deleted/
);

assert.equal(integerPrimaryKey([{ name: "id", type: "INTEGER", pk: 1 }]), "id");
assert.equal(
  integerPrimaryKey([
    { name: "item_id", type: "INTEGER", pk: 1 },
    { name: "locale", type: "TEXT", pk: 2 },
  ]),
  null
);
assert.equal(integerPrimaryKey([{ name: "id", type: "TEXT", pk: 1 }]), null);

const ready = switchDecision({
  secretsReady: true,
  missingSecrets: [],
  bindingId: nextDb,
  databaseId: nextDb,
  lags: { items: 0, translations: 0, llm_calls: 0 },
  zoneStatus: "active",
  schedulerPaused: true,
  r2Ready: true,
});
assert.equal(ready.switchDomain, true);

const blocked = switchDecision({
  secretsReady: false,
  missingSecrets: ["CF_ANALYTICS_API_TOKEN"],
  bindingId: deletedDb,
  databaseId: nextDb,
  lags: { items: 19, translations: 11, llm_calls: 27 },
  zoneStatus: "pending",
  schedulerPaused: false,
  r2Ready: false,
});
assert.equal(blocked.switchDomain, false);
assert.equal(
  blocked.reasons.some((reason) => reason.includes("CF_ANALYTICS_API_TOKEN")),
  true
);
assert.equal(
  blocked.reasons.some((reason) => reason.includes("deleted")),
  true
);
assert.equal(
  blocked.reasons.some((reason) => reason.includes("items is 19")),
  true
);
assert.equal(
  blocked.reasons.some((reason) => reason.includes("pending")),
  true
);

// catchup: a failed insert stops the table, and a rerun resumes at that row.
const copyTest = async () => {
  const source = Array.from({ length: 250 }, (_, i) => ({ id: i + 1 }));
  const target: number[] = [];
  let broken: number | null = 150;
  const copy = () =>
    copyRows({
      after: target.at(-1) ?? null,
      keyOf: (row) => Number(row.id),
      readPage: async (after) =>
        source.filter((row) => row.id > (after ?? 0)).slice(0, 100),
      insert: async (row) => {
        if (row.id === broken) throw new Error("too big");
        target.push(Number(row.id));
      },
    });
  assert.deepEqual(await copy(), {
    copied: 149,
    error: "row 150: too big",
    more: true,
  });
  assert.equal(target.at(-1), 149);
  broken = null;
  assert.deepEqual(await copy(), { copied: 101, error: null, more: false });
  assert.deepEqual(
    target,
    source.map((row) => row.id)
  );
};

copyTest()
  .then(() => console.log("account-cutover tests passed"))
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
