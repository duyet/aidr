import assert from "node:assert/strict";
import test from "node:test";
import { ascClient, fetchWithTimeout } from "./asc-client.mjs";

const reply = (status, body = "") => ({
  status,
  ok: status >= 200 && status < 300,
  text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
});
const noSleep = { sleep: async () => {} };

test("a request that never answers fails at the timeout instead of hanging", async () => {
  // AbortSignal.timeout does not keep the loop alive; a real socket does.
  const hangs = (_url, { signal }) =>
    new Promise((_, reject) => {
      const keepAlive = setTimeout(() => {}, 1000);
      signal.addEventListener("abort", () => {
        clearTimeout(keepAlive);
        reject(signal.reason);
      });
    });
  await assert.rejects(
    fetchWithTimeout(
      "https://x.test/a",
      {},
      { timeoutMs: 20, retries: 0, fetchImpl: hangs }
    ),
    /timed out after/
  );
});

test("a GET is repeated after a 503, a POST is not", async () => {
  let calls = 0;
  const flaky = async () => (++calls === 1 ? reply(503) : reply(200, {}));
  const get = await fetchWithTimeout(
    "https://x.test/a",
    { method: "GET" },
    { fetchImpl: flaky, ...noSleep }
  );
  assert.equal(get.status, 200);
  assert.equal(calls, 2);

  calls = 0;
  const post = await fetchWithTimeout(
    "https://x.test/a",
    { method: "POST" },
    { fetchImpl: flaky, ...noSleep }
  );
  assert.equal(post.status, 503);
  assert.equal(calls, 1);
});

test("the last 5xx is returned once the retries run out", async () => {
  let calls = 0;
  const down = async () => {
    calls++;
    return reply(500);
  };
  const response = await fetchWithTimeout(
    "https://x.test/a",
    {},
    { retries: 2, fetchImpl: down, ...noSleep }
  );
  assert.equal(response.status, 500);
  assert.equal(calls, 3);
});

test("an API error carries the status and drops a phone number", async () => {
  const asc = ascClient("t", {
    fetchImpl: async () =>
      reply(409, { errors: [{ detail: "contact +84 912 345 678 is taken" }] }),
    ...noSleep,
  });
  await assert.rejects(asc("POST", "/v1/x", { a: 1 }), (error) => {
    assert.equal(error.status, 409);
    assert.match(error.message, /^POST \/v1\/x -> 409 contact \+\[redacted\]/);
    return true;
  });
});

test("nullOn404 turns a missing record into null and nothing else", async () => {
  const asc = ascClient("t", {
    fetchImpl: async () => reply(404, "no"),
    ...noSleep,
  });
  assert.equal(await asc("GET", "/v1/x", undefined, { nullOn404: true }), null);
  await assert.rejects(asc("GET", "/v1/x"), /404/);
});

test("a token function is called for every request", async () => {
  const seen = [];
  const asc = ascClient(() => `t${seen.length}`, {
    fetchImpl: async (_url, init) => {
      seen.push(init.headers.Authorization);
      return reply(200, {});
    },
    ...noSleep,
  });
  await asc("GET", "/a");
  await asc("GET", "/b");
  assert.deepEqual(seen, ["Bearer t0", "Bearer t1"]);
});

test("a failed call carries the API's own detail for callers that print it", async () => {
  const asc = ascClient("t", {
    fetchImpl: async () =>
      reply(409, { errors: [{ code: "STATE_ERROR", detail: "Not ready" }] }),
    ...noSleep,
  });
  await assert.rejects(asc("POST", "/v1/x", {}), (error) => {
    assert.equal(error.status, 409);
    assert.equal(error.detail, "Not ready");
    return true;
  });
});
