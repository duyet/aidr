import assert from "node:assert/strict";
import test from "node:test";
import {
  appFrames,
  crashKey,
  redact,
  ticket,
  unseen,
} from "./testflight-crashes.mjs";

const LOG = `
0  UIKitCore  0x1a2e sender@example.com
1  AIDR  0x104a2 TodayStore.refresh() at TodayStore.swift:48
2  AIDRKit  0x104b0 ContentClient.load
`;

test("a ticket keeps the app frame and drops the address", () => {
  const item = ticket(
    {
      id: "abc",
      attributes: {
        createdDate: "2026-11-30T00:00:00Z",
        deviceModel: "iPhone17,1",
        osVersion: "26.1",
        comment: "Crashed after refresh. mail me at me@duyet.net",
      },
    },
    LOG
  );
  assert.equal(appFrames(LOG).length, 2);
  assert.match(item.title, /^\[testflight-crash [0-9a-f]{12}\] /);
  assert.match(item.body, /TodayStore.refresh/);
  assert.doesNotMatch(item.body, /duyet\.net|sender@/);
  assert.equal(crashKey(appFrames(LOG), "abc"), item.key);
});

test("the same frame is one ticket", () => {
  const first = ticket({ id: "abc", attributes: {} }, LOG);
  const moved = LOG.replace("0x104a2", "0x20ff");
  const again = ticket({ id: "def", attributes: {} }, moved);
  assert.equal(first.key, again.key);
  const left = unseen([first.title], [first, again]);
  assert.equal(left.length, 0);
});

test("a crash with no app frame still gets its own ticket", () => {
  const item = ticket(
    { id: "solo", attributes: { deviceModel: "iPhone" } },
    "0  libsystem  0x1"
  );
  assert.equal(item.key, "solo");
  assert.equal(unseen([], [item]).length, 1);
  assert.equal(redact("call +84901234567"), "call +[redacted]");
});
