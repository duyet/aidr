import { describe, expect, it } from "vitest";
import {
  apnsVars,
  deviceToken,
  installId,
  pushDb,
} from "../../../worker/__tests__/push-harness.js";
import { Route } from "./push.devices";

type Handler = (args: {
  request: Request;
  context: unknown;
}) => Promise<Response>;

const handlers = (
  Route.options.server as unknown as {
    handlers: { PUT: Handler; DELETE: Handler };
  }
).handlers;

const body = {
  install_id: installId(1),
  token: deviceToken(1),
  env: "production",
  lang: "en",
  kinds: ["trending", "edition"],
};

function call(
  method: "PUT" | "DELETE",
  payload: unknown,
  env: Record<string, unknown>,
  headers: Record<string, string> = {}
) {
  return handlers[method]({
    request: new Request("https://aidr.today/api/push/devices", {
      method,
      headers,
      body: JSON.stringify(payload),
    }),
    context: { env },
  });
}

describe("/api/push/devices", () => {
  it("stores a registration while push is off and says nothing is sent", async () => {
    const { DB, sqlite } = pushDb();
    const res = await call("PUT", body, { DB });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ sending: [] });
    expect(
      sqlite.prepare("SELECT COUNT(*) AS n FROM push_devices").get()
    ).toEqual({ n: 1 });
  });

  it("reports only the kinds really pushed once it can send", async () => {
    const { DB } = pushDb();
    const on = { DB, PUSH_ENABLED: "true", ...(await apnsVars()).vars };
    const ready = await call("PUT", body, { ...on, PUSH_QUEUE: {} });
    expect(await ready.json()).toEqual({ sending: ["trending"] });
    // Else the app would drop its own banner and nothing would replace it.
    const noQueue = await call("PUT", body, on);
    expect(await noQueue.json()).toEqual({ sending: [] });
  });

  it("sends the paper too, but never models", async () => {
    const { DB } = pushDb();
    const env = {
      DB,
      PUSH_ENABLED: "true",
      PUSH_QUEUE: {},
      ...(await apnsVars()).vars,
    };
    const paper = await call("PUT", { ...body, kinds: ["paper"] }, env);
    expect(await paper.json()).toEqual({ sending: ["paper"] });
    const models = await call("PUT", { ...body, kinds: ["models"] }, env);
    expect(await models.json()).toEqual({ sending: [] });
  });

  it("refuses kinds from two timelines and unknown topics", async () => {
    const { DB } = pushDb();
    const mixed = await call(
      "PUT",
      { ...body, kinds: ["trending", "paper"] },
      { DB }
    );
    expect(mixed.status).toBe(400);
    expect(await mixed.json()).toEqual({ error: "invalid_kinds" });
    const topics = await call("PUT", { ...body, topics: ["sports"] }, { DB });
    expect(topics.status).toBe(400);
    expect(await topics.json()).toEqual({ error: "invalid_topics" });
  });

  it("ignores a signed-in request's bearer: no identity is stored", async () => {
    const { DB, sqlite } = pushDb();
    const bearer = ["Bear", "er user_123"].join("");
    const res = await call("PUT", body, { DB }, { Authorization: bearer });
    expect(res.status).toBe(200);
    expect(
      JSON.stringify(sqlite.prepare("SELECT * FROM push_devices").all())
    ).not.toContain("user_123");
  });

  it("refuses a bad token and a limited caller", async () => {
    const { DB } = pushDb();
    const bad = await call("PUT", { ...body, token: "x" }, { DB });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "invalid_token" });
    const limited = await call("PUT", body, {
      DB,
      PUSH_LIMITER: { limit: async () => ({ success: false }) },
    });
    expect(limited.status).toBe(429);
  });

  it("removes the registration on DELETE, row or no row", async () => {
    const { DB, sqlite } = pushDb();
    await call("PUT", body, { DB });
    for (let i = 0; i < 2; i++) {
      const res = await call("DELETE", { install_id: installId(1) }, { DB });
      expect(res.status).toBe(204);
    }
    expect(
      sqlite.prepare("SELECT COUNT(*) AS n FROM push_devices").get()
    ).toEqual({ n: 0 });
  });
});
