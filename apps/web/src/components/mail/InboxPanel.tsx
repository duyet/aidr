import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { type AdminState, authedFetch } from "../../lib/admin";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "processed", label: "Processed" },
  { id: "ignored", label: "Ignored" },
] as const;

type InboxFilter = (typeof FILTERS)[number]["id"];

interface InboxRow {
  id: string;
  received_at: number;
  status: string;
  reason: string | null;
  sender_email: string | null;
  subject: string | null;
  own_text: string | null;
  link_count: number;
}

function receivedLabel(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "—";
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function cell(value: string | null | undefined): string {
  const text = value?.trim();
  return text ? text : "—";
}

export function InboxPanel({ admin }: { admin: AdminState }) {
  const [status, setStatus] = useState<InboxFilter>("all");
  const [rows, setRows] = useState<InboxRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRows([]);
    const qs = status === "all" ? "" : `?status=${status}`;
    void (async () => {
      try {
        const res = await authedFetch(admin, `/api/admin/mail/inbox${qs}`);
        if (!res.ok) {
          if (!cancelled) setError("Could not load the inbox.");
          return;
        }
        const data = (await res.json()) as { emails?: InboxRow[] };
        if (!cancelled) {
          setRows(Array.isArray(data.emails) ? data.emails : []);
        }
      } catch {
        if (!cancelled) setError("Could not load the inbox.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-foreground">Inbox</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Incoming mail, newest 50. Parsed text only.
          </p>
        </div>
        <Link
          to="/mail"
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          Mail
        </Link>
      </header>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <button
            key={filter.id}
            type="button"
            aria-pressed={status === filter.id}
            className={status === filter.id ? "btn-primary" : "btn-soft"}
            onClick={() => setStatus(filter.id)}
          >
            {filter.label}
          </button>
        ))}
      </div>

      {error ? <p className="text-sm text-muted-foreground">{error}</p> : null}
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading inbox...</p>
      ) : null}
      {!loading && !error && rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No incoming mail.</p>
      ) : null}
      {rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="py-2 pr-3 font-normal">Received</th>
                <th className="py-2 pr-3 font-normal">Status</th>
                <th className="py-2 pr-3 font-normal">Sender</th>
                <th className="py-2 pr-3 font-normal">Subject</th>
                <th className="py-2 pr-3 font-normal">Text</th>
                <th className="py-2 pr-3 font-normal">Links</th>
                <th className="py-2 font-normal">Reason</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="align-top">
                  <td className="py-2 pr-3 whitespace-nowrap tabular-nums text-muted-foreground">
                    {receivedLabel(row.received_at)}
                  </td>
                  <td className="py-2 pr-3">{cell(row.status)}</td>
                  <td className="py-2 pr-3 break-all">
                    {cell(row.sender_email)}
                  </td>
                  <td className="py-2 pr-3">{cell(row.subject)}</td>
                  <td className="max-w-md py-2 pr-3 whitespace-pre-line text-muted-foreground line-clamp-3">
                    {cell(row.own_text)}
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{row.link_count}</td>
                  <td className="py-2">
                    {row.status === "ignored" ? cell(row.reason) : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
