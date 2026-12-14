import {
  RANK_SIGNAL_COLUMNS_ONE,
  type RankSignalRow,
  rankScoreForRow,
  rowRankSignals,
} from "./ranking.js";

export function isStoryId(id: string): boolean {
  return /^[0-9a-f]{8,64}$/.test(id);
}

function isUserId(id: string): boolean {
  if (id.length === 0 || id.length > 128) return false;
  for (let i = 0; i < id.length; i++) {
    if (id.charCodeAt(i) <= 0x1f) return false;
  }
  return true;
}

type VoteValue = 1 | -1;
type StoredVote = VoteValue | 0;

type VoteResult =
  | { ok: true; myVote: StoredVote; voteNet: number; rankScore: number }
  | { ok: false; error: string };

interface RankRow extends RankSignalRow {
  id: string;
  status: string;
  published_at: number;
  llm_importance: number | null;
  llm_quality: number | null;
  category: string | null;
}

const RANK_ROW_SQL = `SELECT id, status, published_at, llm_importance, llm_quality, category,
            ${RANK_SIGNAL_COLUMNS_ONE}
     FROM items
     WHERE items.id = ?`;

export function nextVote(
  current: VoteValue | null,
  clicked: VoteValue
): VoteValue | null {
  return current === clicked ? null : clicked;
}

export async function applyVote(
  db: D1Database,
  input: { itemId: string; userId: string; value: VoteValue; nowMs?: number }
): Promise<VoteResult> {
  if (input.value !== 1 && input.value !== -1) {
    return { ok: false, error: "Invalid vote" };
  }
  const { value } = input;
  return writeVote(db, input, (current) => nextVote(current, value));
}

/** Sets one signed-in reader's vote to `desired` (0 clears it). Unlike
 * `applyVote`, sending the same value twice is a no-op, so a retried request
 * from a phone can never undo the reader's choice. */
export async function setVote(
  db: D1Database,
  input: { itemId: string; userId: string; desired: -1 | 0 | 1; nowMs?: number }
): Promise<VoteResult> {
  const { desired } = input;
  if (desired !== 1 && desired !== -1 && desired !== 0) {
    return { ok: false, error: "Invalid vote" };
  }
  return writeVote(db, input, () => (desired === 0 ? null : desired));
}

async function writeVote(
  db: D1Database,
  input: { itemId: string; userId: string; nowMs?: number },
  decide: (current: VoteValue | null) => VoteValue | null
): Promise<VoteResult> {
  if (!isStoryId(input.itemId)) return { ok: false, error: "Story not found" };
  if (!isUserId(input.userId)) return { ok: false, error: "Sign in required" };

  const [storyRead, voteRead] = await db.batch([
    db.prepare(RANK_ROW_SQL).bind(input.itemId),
    db
      .prepare("SELECT value FROM item_votes WHERE item_id = ? AND user_id = ?")
      .bind(input.itemId, input.userId),
  ]);
  const before = (storyRead.results as RankRow[] | undefined)?.[0];
  if (before?.status !== "published") {
    return { ok: false, error: "Story not found" };
  }
  const raw = (voteRead.results as { value: number }[] | undefined)?.[0]?.value;
  const current: VoteValue | null = raw === 1 || raw === -1 ? raw : null;
  const next = decide(current);
  const nowMs = input.nowMs ?? Date.now();
  const updatedAt = Math.floor(nowMs / 1000);

  const after: RankRow = {
    ...before,
    vote_net: (before.vote_net ?? 0) - (current ?? 0) + (next ?? 0),
  };
  const rank = rankScoreForRow(after, nowMs);
  const write =
    next === null
      ? db
          .prepare("DELETE FROM item_votes WHERE item_id = ? AND user_id = ?")
          .bind(input.itemId, input.userId)
      : db
          .prepare(
            `INSERT INTO item_votes (item_id, user_id, value, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(item_id, user_id) DO UPDATE SET
               value = excluded.value,
               updated_at = excluded.updated_at`
          )
          .bind(input.itemId, input.userId, next, updatedAt);
  await db.batch([
    write,
    db
      .prepare("UPDATE items SET rank_score = ? WHERE id = ?")
      .bind(rank, input.itemId),
  ]);

  return {
    ok: true,
    myVote: next ?? 0,
    voteNet: rowRankSignals(after).voteNet,
    rankScore: rank,
  };
}

interface ReaderVoteView {
  votes: Record<string, VoteValue>;
  nets: Record<string, number>;
}

const MAX_VOTE_LOOKUP = 90;

export async function listReaderVotes(
  db: D1Database,
  userId: string,
  itemIds: readonly string[]
): Promise<ReaderVoteView> {
  const votes: Record<string, VoteValue> = {};
  const nets: Record<string, number> = {};
  if (!isUserId(userId)) return { votes, nets };
  const ids = [...new Set(itemIds.filter(isStoryId))].slice(0, MAX_VOTE_LOOKUP);
  if (ids.length === 0) return { votes, nets };
  const marks = ids.map(() => "?").join(",");
  const mine = await db
    .prepare(
      `SELECT item_id, value FROM item_votes
       WHERE user_id = ? AND item_id IN (${marks})`
    )
    .bind(userId, ...ids)
    .all<{ item_id: string; value: number }>();
  for (const row of mine.results ?? []) {
    if (row.value === 1 || row.value === -1) votes[row.item_id] = row.value;
  }
  const sums = await db
    .prepare(
      `SELECT item_id, SUM(value) AS vote_net FROM item_votes
       WHERE item_id IN (${marks}) GROUP BY item_id`
    )
    .bind(...ids)
    .all<{ item_id: string; vote_net: number }>();
  for (const row of sums.results ?? []) {
    nets[row.item_id] = row.vote_net ?? 0;
  }
  return { votes, nets };
}
