import type { Env } from "../../types.js";
import type { HandlerError } from "./common.js";

const PAGE_SIZE = 50;

const INBOX_STATUSES = ["pending", "processed", "ignored"] as const;

type InboxStatus = (typeof INBOX_STATUSES)[number];

export interface InboundEmailListItem {
  id: string;
  received_at: number;
  status: string;
  reason: string | null;
  sender_email: string | null;
  subject: string | null;
  own_text: string | null;
  link_count: number;
}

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

const SELECT_LIST = `SELECT id, received_at, status, reason, sender_email, subject, own_text, links, forwarded_links
 FROM inbound_emails`;

function parseStatus(value: string | null): InboxStatus | "all" | HandlerError {
  const raw = value?.trim() ?? "";
  if (raw === "" || raw === "all") return "all";
  if ((INBOX_STATUSES as readonly string[]).includes(raw)) {
    return raw as InboxStatus;
  }
  return {
    error: "status must be all, pending, processed, or ignored",
    status: 400,
  };
}

function countLinks(value: string | null): number {
  if (!value) return 0;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return 0;
    return parsed.filter((item) => typeof item === "string" && item.length > 0)
      .length;
  } catch {
    return 0;
  }
}

function toItem(row: StoredRow): InboundEmailListItem {
  return {
    id: row.id,
    received_at: row.received_at,
    status: row.status,
    reason: row.reason,
    sender_email: row.sender_email,
    subject: row.subject,
    own_text: row.own_text,
    link_count: countLinks(row.links) + countLinks(row.forwarded_links),
  };
}

export async function listInboundEmails(
  env: Env,
  statusParam: string | null
): Promise<{ emails: InboundEmailListItem[] } | HandlerError> {
  const status = parseStatus(statusParam);
  if (typeof status !== "string") return status;

  const filtered = status !== "all";
  const sql = `${SELECT_LIST}${filtered ? " WHERE status = ?" : ""} ORDER BY received_at DESC LIMIT ?`;
  const statement = env.DB.prepare(sql);
  const bound = filtered
    ? statement.bind(status, PAGE_SIZE)
    : statement.bind(PAGE_SIZE);
  const { results } = await bound.all<StoredRow>();
  return { emails: (results ?? []).map(toItem) };
}
