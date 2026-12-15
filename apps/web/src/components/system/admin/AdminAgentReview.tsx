import { useEffect, useState } from "react";
import { type AdminState, authedFetch } from "../../../lib/admin";
import { AdminSection } from "./AdminSection";
import { adminBtnClass } from "./lib";

interface AgentRun {
  id: string;
  day: string;
  mode: string;
  model: string | null;
  status: string;
  outcome: string | null;
  report: string | null;
  turns: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cost_usd: number | null;
}

interface AgentAction {
  id: number;
  run_id: string;
  kind: string;
  target: string;
  lang: string | null;
  before: string | null;
  after: string;
  reason: string;
  issues: string | null;
  status: string;
}

function parsed(json: string | null): Record<string, unknown> {
  try {
    return json ? (JSON.parse(json) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The changed text of a summary fix, or the pair of a rank judgment. */
function describe(action: AgentAction): { before: string; after: string } {
  const before = parsed(action.before);
  const after = parsed(action.after);
  if (action.kind === "rank_feedback") {
    return {
      before: `rank ${before.story_rank ?? "?"} vs ${before.other_rank ?? "-"}`,
      after: `${after.relation} ${after.other_id ?? ""}`.trim(),
    };
  }
  const text = (v: Record<string, unknown>) =>
    String(v.summary_en ?? v.title ?? v.summary ?? "");
  return { before: text(before), after: text(after) };
}

export function AdminAgentReview({ admin }: { admin: AdminState }) {
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [actions, setActions] = useState<AgentAction[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  async function load() {
    try {
      const res = await authedFetch(admin, "/api/admin/agent/review");
      if (!res.ok) return setMessage(`load failed (${res.status})`);
      const data = (await res.json()) as {
        runs?: AgentRun[];
        actions?: AgentAction[];
      };
      setRuns(data.runs ?? []);
      setActions(data.actions ?? []);
    } catch {
      setMessage("load failed");
    }
  }

  async function undo(id: number) {
    setBusyId(id);
    try {
      const res = await authedFetch(
        admin,
        `/api/admin/agent/fixes/${id}/undo`,
        {
          method: "POST",
        }
      );
      const data = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      setMessage(
        res.ok ? `fix ${id} undone` : `undo ${id}: ${data?.error ?? res.status}`
      );
      await load();
    } finally {
      setBusyId(null);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const live = actions.filter((action) => action.status === "applied").length;
  const waiting = actions.filter(
    (action) => action.status === "proposed"
  ).length;

  return (
    <AdminSection
      title="Claude review"
      action={
        <button
          type="button"
          className={adminBtnClass}
          onClick={() => void load()}
        >
          Reload
        </button>
      }
    >
      <p className="mt-1 text-xs text-muted-foreground">
        {live} live change{live === 1 ? "" : "s"}, {waiting} still recorded.
        Applied summary text is on the site. Undo puts the previous text back. A
        ranking note is listed here and does not move a story.
      </p>
      {message ? (
        <p className="mt-1 text-xs text-muted-foreground">{message}</p>
      ) : null}
      {runs.length === 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">No runs yet.</p>
      ) : (
        <ul className="mt-1 space-y-3 text-xs">
          {runs.map((run) => {
            const own = actions.filter((a) => a.run_id === run.id);
            return (
              <li key={run.id}>
                <p>
                  <span className="font-medium">{run.day}</span>{" "}
                  <span className="text-muted-foreground">
                    {run.mode} · {run.status}
                    {run.outcome ? ` (${run.outcome})` : ""} ·{" "}
                    {run.model ?? "?"} · {run.turns ?? 0} turns ·{" "}
                    {run.input_tokens ?? 0} in / {run.output_tokens ?? 0} out ·
                    ${(run.cost_usd ?? 0).toFixed(2)} · {run.id}
                  </span>
                </p>
                {run.report ? (
                  <pre className="mt-1 whitespace-pre-wrap text-xs text-foreground">
                    {run.report}
                  </pre>
                ) : (
                  <p className="mt-1 text-muted-foreground">
                    No report stored.
                  </p>
                )}
                {own.length ? (
                  <ul className="mt-1 space-y-1 border-l border-border pl-2">
                    {own.map((action) => {
                      const text = describe(action);
                      return (
                        <li key={action.id}>
                          <p>
                            <span className="tabular-nums text-muted-foreground">
                              #{action.id}
                            </span>{" "}
                            <span className="font-medium">{action.kind}</span>{" "}
                            <span className="text-muted-foreground">
                              {action.target.slice(0, 8)}
                              {action.target.slice(action.target.indexOf(":"))}{" "}
                              ·{" "}
                              {action.status === "applied"
                                ? "live"
                                : action.status === "proposed"
                                  ? "recorded"
                                  : action.status}
                            </span>
                            {action.status === "applied" ? (
                              <button
                                type="button"
                                className={`${adminBtnClass} ml-2`}
                                disabled={busyId === action.id}
                                onClick={() => void undo(action.id)}
                              >
                                Undo
                              </button>
                            ) : null}
                          </p>
                          <p className="text-muted-foreground">
                            {action.reason}
                          </p>
                          <p>
                            <span className="text-muted-foreground line-through">
                              {text.before}
                            </span>
                          </p>
                          <p>{text.after}</p>
                          {action.issues ? (
                            <p className="text-muted-foreground">
                              {(JSON.parse(action.issues) as string[]).join(
                                "; "
                              )}
                            </p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </AdminSection>
  );
}
