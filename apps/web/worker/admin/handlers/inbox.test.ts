import { describe, expect, it } from "vitest";
import type { Env } from "../../types.js";
import { listInboundEmails } from "./inbox.js";

interface StoredRow {
  id: string;
  received_at: number;
  status: string;
  reason: string | null;
  sender_email: string | null;
  subject: string | null;
  own_text: string | null;
  links: string | null;
  forwarded_links: string | null;
}

function fakeDb(results: StoredRow[] = []) {
  const calls: { sql: string; args: unknown[] }[] = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            all: async () => {
              calls.push({ sql, args });
              return { results };
            },
          };
        },
      };
    },
  };
  return {
    env: { DB: db } as unknown as Env,
    calls,
  };
}

const ROWS: StoredRow[] = [
  {
    id: "a",
    received_at: 2_000,
    status: "pending",
    reason: null,
    sender_email: "ada@example.com",
    subject: "A paper",
    own_text: "see this",
    links: JSON.stringify(["https://a.example/1", "", 1]),
    forwarded_links: JSON.stringify(["https://b.example"]),
  },
  {
    id: "b",
    received_at: 1_000,
    status: "ignored",
    reason: "unknown_sender",
    sender_email: null,
    subject: null,
    own_text: null,
    links: "not-json",
    forwarded_links: null,
  },
];

describe("listInboundEmails", () => {
  it("rejects an unknown status before reading D1", async () => {
    const { env, calls } = fakeDb();
    expect(await listInboundEmails(env, "deleted")).toEqual({
      error: "status must be all, pending, processed, or ignored",
      status: 400,
    });
    expect(calls).toEqual([]);
  });

  it("returns the newest page with sender, a short text, and a link count", async () => {
    const { env, calls } = fakeDb(ROWS);
    expect(await listInboundEmails(env, null)).toEqual({
      emails: [
        {
          id: "a",
          received_at: 2_000,
          status: "pending",
          reason: null,
          sender_email: "ada@example.com",
          subject: "A paper",
          own_text: "see this",
          link_count: 2,
        },
        {
          id: "b",
          received_at: 1_000,
          status: "ignored",
          reason: "unknown_sender",
          sender_email: null,
          subject: null,
          own_text: null,
          link_count: 0,
        },
      ],
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.sql).toContain("FROM inbound_emails");
    expect(calls[0]?.sql).toContain("ORDER BY received_at DESC");
    expect(calls[0]?.sql).toContain("LIMIT ?");
    expect(calls[0]?.sql).not.toContain("WHERE");
    expect(calls[0]?.sql).not.toContain("sender_hash");
    expect(calls[0]?.sql).not.toContain("message_id");
    expect(calls[0]?.sql).not.toContain("user_id");
    expect(calls[0]?.args).toEqual([50]);
  });

  it("filters pending, processed, or ignored and treats all as unfiltered", async () => {
    for (const status of ["pending", "processed", "ignored"] as const) {
      const filtered = fakeDb();
      await listInboundEmails(filtered.env, ` ${status} `);
      expect(filtered.calls[0]?.sql).toContain("WHERE status = ?");
      expect(filtered.calls[0]?.args).toEqual([status, 50]);
    }

    const all = fakeDb();
    await listInboundEmails(all.env, "all");
    expect(all.calls[0]?.sql).not.toContain("WHERE");
    expect(all.calls[0]?.args).toEqual([50]);
  });
});
