import { describe, expect, it } from "vitest";
import { readTextCapped } from "../request-body.js";

const post = (body: string) =>
  new Request("https://aidr.today/api/test", { method: "POST", body });

describe("readTextCapped", () => {
  it("returns the whole body under the cap", async () => {
    expect(await readTextCapped(post("hello"), 16)).toBe("hello");
  });

  it("returns the body at exactly the cap", async () => {
    expect(await readTextCapped(post("12345"), 5)).toBe("12345");
  });

  it("returns an empty string for a bodyless request", async () => {
    const request = new Request("https://aidr.today/api/test");
    expect(await readTextCapped(request, 16)).toBe("");
  });

  it("refuses a declared length over the cap without reading the body", async () => {
    let pulled = false;
    const request = {
      headers: new Headers({ "content-length": "100" }),
      get body() {
        pulled = true;
        return null;
      },
    } as unknown as Request;
    expect(await readTextCapped(request, 16)).toBeNull();
    expect(pulled).toBe(false);
  });

  it("stops a streamed body that outgrows the cap without a content-length", async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("1234567890"));
        controller.enqueue(new TextEncoder().encode("1234567890"));
      },
      cancel() {
        cancelled = true;
      },
    });
    const request = new Request("https://aidr.today/api/test", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect(await readTextCapped(request, 15)).toBeNull();
    expect(cancelled).toBe(true);
  });

  it("counts bytes, not characters, for multibyte text", async () => {
    const body = post("éé");
    expect(await readTextCapped(body, 4)).toBe("éé");
    expect(await readTextCapped(post("éé"), 3)).toBeNull();
  });
});
