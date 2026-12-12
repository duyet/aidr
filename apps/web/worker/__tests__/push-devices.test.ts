import { beforeEach, describe, expect, it } from "vitest";
import {
  deleteDevice,
  disableDevice,
  parseRegistration,
  type Registration,
  upsertDevice,
} from "../push/devices.js";
import { deviceToken, installId, pushDb } from "./push-harness.js";

const body = {
  install_id: installId(1),
  token: deviceToken(1),
  env: "production",
  lang: "vi",
  kinds: ["weekly", "trending", "trending"],
  tz: "Asia/Ho_Chi_Minh",
  app_version: "0.1.12",
};

describe("parseRegistration", () => {
  it("accepts a valid body and orders the kinds once each", () => {
    expect(parseRegistration(body)).toMatchObject({
      lang: "vi",
      kinds: ["trending", "weekly"],
    });
  });

  it.each([
    ["install_id", "nope"],
    ["token", "ZZ".repeat(32)],
    ["token", "a".repeat(10)],
    ["env", "dev"],
    ["lang", "fr"],
    ["kinds", ["marketing"]],
    ["kinds", "trending"],
    ["tz", "a b"],
    ["app_version", "x".repeat(33)],
  ])("refuses a bad %s", (field, value) => {
    expect(parseRegistration({ ...body, [field]: value })).toHaveProperty(
      "error"
    );
  });
});

describe("parseRegistration timelines and topics", () => {
  it("refuses kinds from two timelines, since a device is in one", () => {
    for (const kinds of [
      ["trending", "paper"],
      ["paper", "models"],
      ["weekly", "models"],
    ]) {
      expect(parseRegistration({ ...body, kinds })).toEqual({
        error: "invalid_kinds",
      });
    }
  });

  it.each([["paper"], ["models"], []])("accepts %j alone", (...kinds) => {
    expect(parseRegistration({ ...body, kinds: kinds.flat() })).toMatchObject({
      kinds: kinds.flat(),
    });
  });

  it("keeps known topics once each, in the table's order", () => {
    expect(
      parseRegistration({ ...body, topics: ["policy", "chips", "policy"] })
    ).toMatchObject({ topics: ["chips", "policy"] });
    expect(parseRegistration(body)).toMatchObject({ topics: [] });
  });

  it.each([
    ["not a list", "policy"],
    ["an unknown id", ["policy", "sports"]],
    ["more than twelve", Array.from({ length: 13 }, () => "policy")],
  ])("refuses topics that are %s", (_name, topics) => {
    expect(parseRegistration({ ...body, topics })).toEqual({
      error: "invalid_topics",
    });
  });
});

describe("push_devices", () => {
  let db: ReturnType<typeof pushDb>;
  const reg = () => parseRegistration(body) as Registration;
  const rows = () =>
    db.sqlite.prepare("SELECT * FROM push_devices").all() as Record<
      string,
      unknown
    >[];

  beforeEach(() => {
    db = pushDb();
  });

  it("stores the topics, and a new registration replaces them", async () => {
    const topics = (r: unknown) =>
      parseRegistration({ ...body, topics: r }) as Registration;
    await upsertDevice(db.DB, topics(["policy", "chips"]), 1);
    expect(rows()[0].topics).toBe("chips,policy");
    await upsertDevice(db.DB, topics(undefined), 2);
    expect(rows()[0].topics).toBe("");
  });

  it("keeps one row per install, stores a hash and no account", async () => {
    await upsertDevice(db.DB, reg(), 1);
    await upsertDevice(db.DB, reg(), 2);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({
      kinds: "trending,weekly",
      created_at: 1,
      updated_at: 2,
    });
    expect(JSON.stringify(rows())).not.toContain(installId(1));
    expect(Object.keys(rows()[0] ?? {})).not.toContain("user_id");
  });

  it("replaces the old row when a reinstall brings the same token", async () => {
    await upsertDevice(db.DB, reg(), 1);
    await upsertDevice(db.DB, { ...reg(), installId: installId(2) }, 2);
    expect(rows()).toHaveLength(1);
  });

  it("disables a token, re-enables on register, and deletes", async () => {
    await upsertDevice(db.DB, reg(), 1);
    await disableDevice(db.DB, deviceToken(1), "Unregistered", 5);
    expect(rows()[0]).toMatchObject({ disabled_at: 5 });
    await upsertDevice(db.DB, reg(), 6);
    expect(rows()[0]).toMatchObject({ disabled_at: null });
    await deleteDevice(db.DB, installId(1));
    expect(rows()).toHaveLength(0);
  });
});
