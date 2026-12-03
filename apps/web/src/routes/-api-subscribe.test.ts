import { describe, expect, it, vi } from "vitest";

const scheduled = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock("cloudflare:workers", () => ({
  env: {},
  waitUntil: (job: Promise<unknown>) => {
    scheduled.push(job);
  },
}));

import {
  renderEditionEmail,
  sendConfirmEmail,
} from "../../worker/subscribe/send";
import { Route as SubscribeRoute } from "./api/subscribe";
import { Route as ConfirmRoute } from "./api/subscribe.confirm";
import { Route as PreviewRoute } from "./api/subscribe.preview";

type Handler = (args: {
  request: Request;
  context: unknown;
}) => Promise<Response>;

const handlers = (route: { options: { server?: unknown } }) =>
  (route.options.server as { handlers: Record<string, Handler> }).handlers;

const SNAPSHOT = {
  date: "2026-09-30",
  bullets_en: JSON.stringify(
    [1, 2, 3, 4, 5].map((n) => ({ text: `Story ${n}`, item_id: `item-${n}` }))
  ),
  bullets_vi: null,
  sent_at: null,
};
const ITEMS = [1, 2, 3, 4, 5].map((n) => ({
  id: `item-${n}`,
  image_url: `https://cdn.example/photo-${n}.jpg`,
}));

function fakeDb() {
  const writes: { sql: string; args: unknown[] }[] = [];
  const statement = (sql: string, args: unknown[] = []) => ({
    first: async () => (sql.includes("tldr_snapshots") ? SNAPSHOT : null),
    all: async () => ({ results: sql.includes("FROM items") ? ITEMS : [] }),
    run: async () => {
      writes.push({ sql, args });
      return { success: true };
    },
    bind: (...bound: unknown[]) => statement(sql, bound),
  });
  return {
    writes,
    db: {
      prepare: (sql: string) => statement(sql),
      batch: async () => [],
    },
  };
}

describe("POST /api/subscribe", () => {
  const post = async (body: Record<string, unknown>) => {
    const { db, writes } = fakeDb();
    const res = await handlers(SubscribeRoute).POST({
      request: new Request("https://aidr.today/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      context: { env: { DB: db } },
    });
    const insert = writes.find((w) =>
      w.sql.includes("INSERT INTO subscribers")
    );
    return { res, insert, writes };
  };

  it("stores a new signup as pending until the confirmation link is clicked", async () => {
    // Double opt-in: digests only go to confirmed rows, so a typo'd or
    // third-party address never gets more than the one confirmation mail.
    const { res, insert } = await post({ email: "reader@aidr.today" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, pending: true });
    expect(insert?.sql).toContain("VALUES (?, ?, ?, ?, 0,");
    // Re-submitting the form must never un-confirm an existing reader: the
    // conflict update sets no confirmed column, and it only touches a row that
    // is still pending (A5), so a confirmed reader is not rewritten either.
    const [, onConflict = ""] = String(insert?.sql).split("DO UPDATE SET");
    const [setClause = "", whereClause = ""] = onConflict.split("WHERE");
    expect(setClause).not.toMatch(/confirmed\s*=/);
    expect(whereClause).toMatch(/subscribers\.confirmed\s*=\s*0/);
  });

  it("keeps the confirmation mail alive through the request's waitUntil", async () => {
    scheduled.length = 0;
    await post({ email: "reader@aidr.today" });
    expect(scheduled).toHaveLength(1);
    await Promise.all(scheduled);
  });

  it("rejects reserved domains that can only bounce", async () => {
    const { res, insert } = await post({ email: "cors-test@example.com" });
    expect(res.status).toBe(400);
    expect(insert).toBeUndefined();
  });

  it("stores the image layout chosen in the form", async () => {
    const { res, insert } = await post({
      email: "reader@aidr.today",
      lang: "en",
      digest_size: 10,
      mail_format: "large",
    });
    expect(res.status).toBe(200);
    expect(insert?.sql).toContain("mail_format = excluded.mail_format");
    // A re-subscribe must overwrite the old layout, not keep it.
    expect(insert?.args.slice(-5)).toEqual([10, "large", "sans", "daily", 1]);
  });

  it("stores the weekly frequency chosen in the form", async () => {
    const { insert } = await post({
      email: "reader@aidr.today",
      frequency: "weekly",
    });
    expect(insert?.sql).toContain("frequency = excluded.frequency");
    expect(insert?.args.at(-2)).toBe("weekly");
  });

  it("stores the weekly delivery day, Monday when missing or invalid", async () => {
    const wed = await post({
      email: "reader@aidr.today",
      frequency: "weekly",
      weekly_day: 3,
    });
    expect(wed.insert?.sql).toContain("weekly_day = excluded.weekly_day");
    expect(wed.insert?.args.at(-1)).toBe(3);
    const bad = await post({ email: "reader@aidr.today", weekly_day: 9 });
    expect(bad.insert?.args.at(-1)).toBe(1);
  });

  it("falls back to the default layout for an unknown value", async () => {
    const { insert } = await post({
      email: "reader@aidr.today",
      mail_format: "huge",
    });
    expect(insert?.args.at(-4)).toBe("design");
  });

  it("stores the headline font chosen in the form, sans when unknown", async () => {
    const serif = await post({
      email: "reader@aidr.today",
      mail_font: "serif",
    });
    expect(serif.insert?.sql).toContain("mail_font = excluded.mail_font");
    expect(serif.insert?.args.at(-3)).toBe("serif");
    const bad = await post({ email: "reader@aidr.today", mail_font: "comic" });
    expect(bad.insert?.args.at(-3)).toBe("sans");
  });
});

describe("GET /api/subscribe/preview", () => {
  const preview = async (query: string) => {
    const { db } = fakeDb();
    const res = await handlers(PreviewRoute).GET({
      request: new Request(`https://aidr.today/api/subscribe/preview?${query}`),
      context: { env: { DB: db } },
    });
    return { html: await res.text(), db };
  };

  it("passes the layout and story count to the renderer", async () => {
    const large = (await preview("lang=en&n=3&format=large")).html;
    // Story 1 is the lead (one large image); the other two get their own.
    expect(large.match(/class="m-thumb"/g)?.length).toBe(1);
    expect(large.match(/class="mail-large"/g)?.length).toBe(2);
    expect(large).not.toContain("Story 4");

    const none = (await preview("lang=en&n=5&format=no-images")).html;
    expect(none).toContain("Story 5");
    expect(none).not.toContain("cdn.example");

    const thumbs = (await preview("lang=en&format=design")).html;
    expect(thumbs.match(/class="m-thumb"/g)?.length).toBe(5);
  });

  it("is the mail the send path renders, byte for byte", async () => {
    // The preview only adds <base> so links leave the iframe. Anything else
    // that differs means the preview no longer shows what arrives.
    const { html, db } = await preview("lang=en&n=3&format=large");
    const sent = await renderEditionEmail(
      { DB: db as unknown as D1Database },
      {
        date: SNAPSHOT.date,
        lang: "en",
        bullets: JSON.parse(SNAPSHOT.bullets_en).slice(0, 3),
      },
      "preview",
      3,
      "large"
    );
    expect(html.replace('<base target="_blank">', "")).toBe(sent.html);
    expect(html).toContain(`<title>${sent.subject}</title>`);
  });
});

describe("GET /api/subscribe/confirm", () => {
  it("sends an unknown token back to the signup page instead of erroring", async () => {
    const { db } = fakeDb();
    const res = await handlers(ConfirmRoute).GET({
      request: new Request(
        "https://aidr.today/api/subscribe/confirm?token=nope"
      ),
      context: { env: { DB: db } },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("https://aidr.today/subscribe");
  });
});

function pendingDb() {
  const writes: string[] = [];
  const statement = (sql: string) => ({
    first: async () =>
      sql.includes("FROM subscribers s")
        ? {
            email: "a@b.dev",
            lang: "en",
            confirmed: 0,
            frequency: null,
            weekly_day: null,
            source: null,
          }
        : null,
    all: async () => ({ results: [] }),
    run: async () => {
      if (sql.startsWith("UPDATE subscribers SET confirmed = 1")) {
        writes.push(sql);
      }
      return { success: true, meta: { changes: 1 } };
    },
    bind: () => statement(sql),
  });
  return {
    writes,
    db: { prepare: statement, batch: async () => [] },
  };
}

describe("confirm link opened by a mail scanner", () => {
  const url = "https://aidr.today/api/subscribe/confirm";

  it("the mailed link lands on a page and confirms nothing on GET", async () => {
    const { db, writes } = pendingDb();
    const res = await handlers(ConfirmRoute).GET({
      request: new Request(`${url}?token=tok-1&step=confirm&set_lang=vi`),
      context: { env: { DB: db } },
    });
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(html).toContain(
      '<form method="post" action="/api/subscribe/confirm">'
    );
    expect(html).toContain('<input type="hidden" name="token" value="tok-1">');
    expect(html).toContain('name="set_lang" value="vi"');
    expect(html).toContain("<button");
    expect(html).toContain("document.forms[0].submit()");
    expect(writes).toEqual([]);
  });

  it("escapes the token it echoes into the page", async () => {
    const { db } = pendingDb();
    const res = await handlers(ConfirmRoute).GET({
      request: new Request(
        `${url}?step=confirm&token=${encodeURIComponent('"><script>x</script>')}`
      ),
      context: { env: { DB: db } },
    });
    expect(await res.text()).not.toContain("<script>x</script>");
  });

  it("POST confirms and sends the reader to their settings", async () => {
    const { db, writes } = pendingDb();
    const res = await handlers(ConfirmRoute).POST({
      request: new Request(url, {
        method: "POST",
        body: new URLSearchParams({ token: "tok-1" }),
      }),
      context: { env: { DB: db } },
    });
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe(
      "https://aidr.today/subscribe?settings=tok-1"
    );
    expect(writes).toHaveLength(1);
  });

  it("a link mailed before the page existed still confirms on GET", async () => {
    const { db, writes } = pendingDb();
    const res = await handlers(ConfirmRoute).GET({
      request: new Request(`${url}?token=tok-1`),
      context: { env: { DB: db } },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(
      "https://aidr.today/subscribe?settings=tok-1"
    );
    expect(writes).toHaveLength(1);
  });

  it("the confirm mail links to the page, not the legacy confirm", async () => {
    const sent: { html: string }[] = [];
    const env = {
      EMAIL: { send: async (m: { html: string }) => void sent.push(m) },
    };
    await sendConfirmEmail(env as never, {
      email: "a@b.dev",
      lang: "en",
      unsubscribe_token: "tok-1",
    });
    expect(sent[0].html).toContain(
      "/api/subscribe/confirm?token=tok-1&amp;step=confirm"
    );
  });
});
