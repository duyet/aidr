import { afterEach, describe, expect, it } from "vitest";
import {
  _setServerFnResolverForTests,
  classifyServerFnPath,
  isRegisteredServerFnId,
} from "./server-fn-registry";

const SHA256_SHAPE_ID = "deadbeef".repeat(8);

const DEV_ID = Buffer.from(
  JSON.stringify({
    file: "/src/lib/submit-fn.ts",
    export: "submitStory_createServerFn_handler",
  }),
  "utf8"
).toString("base64url");

const KNOWN = new Set([SHA256_SHAPE_ID, DEV_ID]);

const UNREGISTERED = "notAFunctionId";

function resolverOver(ids: Iterable<string>) {
  const set = new Set(ids);
  return (id: string) =>
    set.has(id)
      ? Promise.resolve({ handler: () => undefined })
      : Promise.reject(new Error(`Server function info not found for ${id}`));
}

afterEach(() => {
  _setServerFnResolverForTests(undefined);
});

describe("isRegisteredServerFnId", () => {
  it("accepts real production and dev ids", async () => {
    _setServerFnResolverForTests(resolverOver(KNOWN));
    expect(await isRegisteredServerFnId(SHA256_SHAPE_ID)).toBe(true);
    expect(await isRegisteredServerFnId(DEV_ID)).toBe(true);
  });

  it("rejects a stale or renamed id that no longer exists", async () => {
    _setServerFnResolverForTests(resolverOver(KNOWN));
    const staleId = "a".repeat(64);
    expect(await isRegisteredServerFnId(staleId)).toBe(false);
  });

  it("rejects Object.prototype members by own-property check, not by throw", async () => {
    let consulted = false;
    _setServerFnResolverForTests(() => {
      consulted = true;
      return Promise.reject(new Error("should not be reached"));
    });

    for (const id of [
      "constructor",
      "toString",
      "valueOf",
      "hasOwnProperty",
      "isPrototypeOf",
      "propertyIsEnumerable",
      "toLocaleString",
      "__proto__",
    ]) {
      expect(Object.hasOwn(Object.prototype, id)).toBe(true);
      expect(await isRegisteredServerFnId(id)).toBe(false);
      expect(await classifyServerFnPath(`/_serverFn/${id}`)).toBe("unknown");
    }
    expect(consulted).toBe(false);
  });

  it("declines to answer when the resolver is unavailable", async () => {
    _setServerFnResolverForTests(null);
    expect(await isRegisteredServerFnId(SHA256_SHAPE_ID)).toBe(null);
  });
});

describe("classifyServerFnPath", () => {
  it("reports ok for registered ids", async () => {
    _setServerFnResolverForTests(resolverOver(KNOWN));
    expect(await classifyServerFnPath(`/_serverFn/${SHA256_SHAPE_ID}`)).toBe(
      "ok"
    );
    expect(await classifyServerFnPath(`/_serverFn/${DEV_ID}`)).toBe("ok");
  });

  it("reports unknown for well-formed ids outside the manifest", async () => {
    _setServerFnResolverForTests(resolverOver(KNOWN));
    expect(await classifyServerFnPath(`/_serverFn/${"b".repeat(64)}`)).toBe(
      "unknown"
    );
    expect(await classifyServerFnPath(`/_serverFn/${UNREGISTERED}`)).toBe(
      "unknown"
    );
  });

  it("reports malformed without consulting the resolver", async () => {
    let consulted = false;
    _setServerFnResolverForTests(() => {
      consulted = true;
      return Promise.resolve(undefined);
    });
    for (const path of [
      "/_serverFn/",
      "/_serverFn//",
      "/_serverFn/abc/extra",
      "/_serverFn/..%2f..%2fadmin",
      "/_serverFn/%2e%2e%2fadmin",
      `/_serverFn/${"a".repeat(201)}`,
    ]) {
      expect(await classifyServerFnPath(path)).toBe("malformed");
    }
    expect(consulted).toBe(false);
  });

  it("defers to Start when the resolver cannot answer", async () => {
    _setServerFnResolverForTests(null);
    expect(await classifyServerFnPath(`/_serverFn/${SHA256_SHAPE_ID}`)).toBe(
      "unchecked"
    );
  });

  it("reports malformed for the bare base with or without its slash", async () => {
    _setServerFnResolverForTests(resolverOver(KNOWN));
    expect(await classifyServerFnPath("/_serverFn")).toBe("malformed");
    expect(await classifyServerFnPath("/_serverFn/")).toBe("malformed");
  });

  it("defers for paths that are not the transport at all", async () => {
    _setServerFnResolverForTests(resolverOver(KNOWN));
    expect(await classifyServerFnPath("/deadbeef")).toBe("unchecked");
    expect(await classifyServerFnPath("/_serverFnx/abc")).toBe("unchecked");
    expect(await classifyServerFnPath("/_serverFnx")).toBe("unchecked");
  });
});
