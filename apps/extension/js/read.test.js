import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  countStoryOpen,
  openDay,
  READ_CHANNEL,
  readChannelFor,
  readRequest,
} from "./read.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function memoryStorage(initial) {
  const data = { ...initial };
  return {
    data,
    async get(key) {
      return { [key]: data[key] };
    },
    async set(items) {
      Object.assign(data, items);
    },
  };
}

function captureFetch() {
  const seen = [];
  return {
    seen,
    fetchImpl(url, init) {
      seen.push({ url: String(url), init });
      return Promise.resolve({ status: 204 });
    },
  };
}

test("read posts a text/plain body and ignores the answer", async () => {
  const seen = [];
  const send = (url, init) => {
    seen.push({ url: String(url), init });
    return Promise.reject(new Error("offline"));
  };
  const request = readRequest("https://aidr.today/", "abc");
  assert.equal(request.url, "https://aidr.today/api/read");
  assert.equal(request.init.method, "POST");
  assert.equal(request.init.credentials, "omit");
  assert.equal(request.init.keepalive, true);
  assert.equal(request.init.headers["content-type"], "text/plain");
  assert.deepEqual(JSON.parse(request.init.body), {
    item_id: "abc",
    kind: "open",
    channel: "extension",
  });

  const counted = await countStoryOpen({
    itemId: "abc",
    apiBase: "https://aidr.today/",
    surface: "dialog",
    storage: memoryStorage(),
    fetchImpl: send,
    claims: new Set(),
  });
  assert.equal(counted, true);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].init.credentials, "omit");
  assert.equal(JSON.parse(seen[0].init.body).channel, READ_CHANNEL);
});

test("one story counts once per local day, then again the next day", async () => {
  const storage = memoryStorage();
  const claims = new Set();
  const { seen, fetchImpl } = captureFetch();
  const day = new Date(2027, 0, 1, 9).getTime();
  const later = new Date(2027, 0, 1, 21).getTime();
  const next = new Date(2027, 0, 2, 9).getTime();
  const open = (now, itemId = "story-1") =>
    countStoryOpen({
      itemId,
      apiBase: "https://aidr.today",
      surface: "dialog",
      now,
      storage,
      fetchImpl,
      claims,
    });

  assert.equal(await open(day), true);
  assert.equal(await open(later), false);
  assert.equal(
    await countStoryOpen({
      itemId: "story-1",
      apiBase: "https://aidr.today",
      surface: "dialog",
      now: later,
      storage,
      fetchImpl,
      claims: new Set(),
    }),
    false
  );
  assert.equal(await open(day, "story-2"), true);
  assert.equal(await open(next), true);
  assert.deepEqual(
    seen.map((call) => JSON.parse(call.init.body).item_id),
    ["story-1", "story-2", "story-1"]
  );
  assert.equal(storage.data.storyOpenDay.day, openDay(next));
  assert.deepEqual(storage.data.storyOpenDay.ids, ["story-1"]);
});

test("a slow first open still counts once when the dialog paints twice", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const storage = {
    async get(key) {
      await gate;
      return { [key]: this.data?.[key] };
    },
    async set(items) {
      this.data = { ...(this.data || {}), ...items };
    },
  };
  const { seen, fetchImpl } = captureFetch();
  const claims = new Set();
  const open = () =>
    countStoryOpen({
      itemId: "twice",
      apiBase: "https://aidr.today",
      surface: "dialog",
      storage,
      fetchImpl,
      claims,
    });
  const first = open();
  const second = open();
  release();
  const results = await Promise.all([first, second]);
  assert.deepEqual(results, [true, false]);
  assert.equal(seen.length, 1);
});

test("an open that loads aidr.today is not counted again by the extension", async () => {
  assert.equal(readChannelFor("dialog"), "extension");
  assert.equal(readChannelFor("site"), null);
  const storage = memoryStorage();
  const { seen, fetchImpl } = captureFetch();
  const counted = await countStoryOpen({
    itemId: "abc",
    apiBase: "https://aidr.today",
    surface: "site",
    storage,
    fetchImpl,
    claims: new Set(),
  });
  assert.equal(counted, false);
  assert.equal(seen.length, 0);
  assert.equal(storage.data.storyOpenDay, undefined);

  const dialog = readFileSync(join(root, "js/story-dialog.js"), "utf8");
  const newtab = readFileSync(join(root, "js/newtab.js"), "utf8");
  assert.equal(dialog.match(/countStoryOpen\(/g)?.length, 1);
  assert.match(dialog, /surface:\s*"dialog"/);
  assert.doesNotMatch(newtab, /countStoryOpen/);
});

test("a blank story id sends nothing", async () => {
  const { seen, fetchImpl } = captureFetch();
  assert.equal(
    await countStoryOpen({
      itemId: "  ",
      apiBase: "https://aidr.today",
      surface: "dialog",
      storage: memoryStorage(),
      fetchImpl,
      claims: new Set(),
    }),
    false
  );
  assert.equal(seen.length, 0);
});
