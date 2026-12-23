import { usageDay } from "../semantic/usage.js";

const DAY_MS = 86_400_000;
export const CHAT_KEEP_MS = 90 * DAY_MS;
export const NOTE_KEEP_MS = 365 * DAY_MS;
export const STORY_MESSAGES_MAX = 40;
export const MESSAGES_MAX = 400;
export const NOTES_MAX = 20;
export const INTERESTS_MAX = 20;

export interface AgentSource {
  n: number;
  kind: "story" | "archive" | "web";
  title: string;
  url: string;
}

export interface AgentMessage {
  id: number;
  role: "reader" | "agent";
  text: string;
  sources: AgentSource[];
  created_at: number;
}

export interface AgentNote {
  id: number;
  text: string;
  created_at: number;
}

export interface AgentStorySummary {
  id: string;
  title: string;
  title_vi: string | null;
  messages: number;
  updated_at: number;
}

export interface AgentOverview {
  stories: AgentStorySummary[];
  notes: AgentNote[];
  interests: string[];
}

type SqlValue = string | number | null;

/** The part of `ctx.storage.sql` used here, so tests can run on node:sqlite. */
export interface Sql {
  exec(
    query: string,
    ...binds: SqlValue[]
  ): { toArray(): Record<string, unknown>[] };
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS messages (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     story_id TEXT NOT NULL,
     role TEXT NOT NULL,
     body TEXT NOT NULL,
     sources TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  "CREATE INDEX IF NOT EXISTS idx_messages_story ON messages (story_id, id)",
  `CREATE TABLE IF NOT EXISTS stories (
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL,
     title_vi TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS notes (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     body TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS interests (
     topic TEXT PRIMARY KEY,
     asks INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS usage (
     day TEXT PRIMARY KEY,
     used INTEGER NOT NULL
   )`,
];

/**
 * One reader's conversations, notes and today's question count, in the SQLite
 * of that reader's Durable Object. Every method is synchronous, so nothing
 * else runs in the object while it works.
 */
export class AgentStore {
  constructor(private readonly sql: Sql) {
    for (const statement of SCHEMA) sql.exec(statement);
  }

  private rows<T>(query: string, ...binds: SqlValue[]): T[] {
    return this.sql.exec(query, ...binds).toArray() as T[];
  }

  /** Takes one of the day's questions, or answers false when none is left. */
  takeQuestion(limit: number, nowMs: number): boolean {
    if (limit < 1) return false;
    return (
      this.rows(
        `INSERT INTO usage (day, used) VALUES (?, 1)
         ON CONFLICT(day) DO UPDATE SET used = used + 1 WHERE used < ?
         RETURNING used`,
        usageDay(nowMs),
        limit
      ).length > 0
    );
  }

  /** Only for a question refused before anything was paid for. */
  returnQuestion(nowMs: number): void {
    this.sql.exec(
      "UPDATE usage SET used = used - 1 WHERE day = ? AND used > 0",
      usageDay(nowMs)
    );
  }

  used(nowMs: number): number {
    return (
      this.rows<{ used: number }>(
        "SELECT used FROM usage WHERE day = ?",
        usageDay(nowMs)
      )[0]?.used ?? 0
    );
  }

  /** `story` is a story id or the start of one. */
  messages(story: string, nowMs: number): AgentMessage[] {
    return this.rows<{
      id: number;
      role: AgentMessage["role"];
      body: string;
      sources: string;
      created_at: number;
    }>(
      `SELECT id, role, body, sources, created_at FROM messages
       WHERE substr(story_id, 1, ?) = ? AND created_at > ? ORDER BY id`,
      story.length,
      story,
      nowMs - CHAT_KEEP_MS
    ).map((row) => ({
      id: row.id,
      role: row.role,
      text: row.body,
      sources: JSON.parse(row.sources) as AgentSource[],
      created_at: row.created_at,
    }));
  }

  overview(nowMs: number): AgentOverview {
    return {
      stories: this.rows<AgentStorySummary>(
        `SELECT s.id, s.title, s.title_vi, COUNT(*) AS messages,
                MAX(m.created_at) AS updated_at
         FROM stories s JOIN messages m ON m.story_id = s.id
         WHERE m.created_at > ?
         GROUP BY s.id ORDER BY MAX(m.id) DESC`,
        nowMs - CHAT_KEEP_MS
      ),
      notes: this.notes(nowMs),
      interests: this.interests(nowMs),
    };
  }

  notes(nowMs: number): AgentNote[] {
    return this.rows<AgentNote>(
      `SELECT id, body AS text, created_at FROM notes
       WHERE created_at > ? ORDER BY id DESC`,
      nowMs - NOTE_KEEP_MS
    );
  }

  /** Topics of the stories asked about, most asked first. */
  interests(nowMs: number): string[] {
    return this.rows<{ topic: string }>(
      `SELECT topic FROM interests WHERE updated_at > ?
       ORDER BY asks DESC, updated_at DESC, topic`,
      nowMs - CHAT_KEEP_MS
    ).map((row) => row.topic);
  }

  remember(note: string, nowMs: number): void {
    this.sql.exec("DELETE FROM notes WHERE body = ?", note);
    this.sql.exec(
      "INSERT INTO notes (body, created_at) VALUES (?, ?)",
      note,
      nowMs
    );
    this.sql.exec(
      `DELETE FROM notes WHERE id NOT IN
         (SELECT id FROM notes ORDER BY id DESC LIMIT ?)`,
      NOTES_MAX
    );
  }

  /** Stores one question with its answer and returns both. */
  saveTurn(
    story: { id: string; title: string; titleVi: string | null },
    topics: readonly string[],
    question: string,
    answer: { text: string; sources: readonly AgentSource[] },
    nowMs: number
  ): AgentMessage[] {
    this.sql.exec(
      `INSERT INTO stories (id, title, title_vi) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title, title_vi = excluded.title_vi`,
      story.id,
      story.title.slice(0, 300),
      story.titleVi?.slice(0, 300) ?? null
    );
    const insert = (role: AgentMessage["role"], body: string, src: string) =>
      this.sql.exec(
        `INSERT INTO messages (story_id, role, body, sources, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        story.id,
        role,
        body,
        src,
        nowMs
      );
    insert("reader", question, "[]");
    insert("agent", answer.text, JSON.stringify(answer.sources));
    for (const topic of topics.slice(0, 5)) {
      if (topic.length > 40) continue;
      this.sql.exec(
        `INSERT INTO interests (topic, asks, updated_at) VALUES (?, 1, ?)
         ON CONFLICT(topic) DO UPDATE SET
           asks = asks + 1, updated_at = excluded.updated_at`,
        topic,
        nowMs
      );
    }
    this.sql.exec(
      `DELETE FROM messages WHERE story_id = ? AND id NOT IN
         (SELECT id FROM messages WHERE story_id = ? ORDER BY id DESC LIMIT ?)`,
      story.id,
      story.id,
      STORY_MESSAGES_MAX
    );
    this.prune(nowMs);
    return this.messages(story.id, nowMs).slice(-2);
  }

  deleteStory(story: string): void {
    this.sql.exec(
      "DELETE FROM messages WHERE substr(story_id, 1, ?) = ?",
      story.length,
      story
    );
    this.dropEmptyStories();
  }

  deleteNote(id: number): void {
    this.sql.exec("DELETE FROM notes WHERE id = ?", id);
  }

  /** Everything the reader can see. Today's question count stays, or deleting
   * the history would reset the daily limit. */
  deleteAll(): void {
    for (const table of ["messages", "stories", "notes", "interests"]) {
      this.sql.exec(`DELETE FROM ${table}`);
    }
  }

  prune(nowMs: number): void {
    const chatFloor = nowMs - CHAT_KEEP_MS;
    this.sql.exec("DELETE FROM messages WHERE created_at <= ?", chatFloor);
    this.sql.exec(
      `DELETE FROM messages WHERE id NOT IN
         (SELECT id FROM messages ORDER BY id DESC LIMIT ?)`,
      MESSAGES_MAX
    );
    this.dropEmptyStories();
    this.sql.exec(
      "DELETE FROM notes WHERE created_at <= ?",
      nowMs - NOTE_KEEP_MS
    );
    this.sql.exec("DELETE FROM interests WHERE updated_at <= ?", chatFloor);
    this.sql.exec(
      `DELETE FROM interests WHERE topic NOT IN
         (SELECT topic FROM interests
          ORDER BY asks DESC, updated_at DESC, topic LIMIT ?)`,
      INTERESTS_MAX
    );
    this.sql.exec("DELETE FROM usage WHERE day < ?", usageDay(nowMs));
  }

  /** When the oldest row expires, or null when nothing is stored. */
  nextExpiry(): number | null {
    const [row] = this.rows<Record<string, number | string | null>>(
      `SELECT (SELECT MIN(created_at) FROM messages) AS message,
              (SELECT MIN(created_at) FROM notes) AS note,
              (SELECT MIN(updated_at) FROM interests) AS interest,
              (SELECT MIN(day) FROM usage) AS day`
    );
    const times = [
      row.message === null ? null : Number(row.message) + CHAT_KEEP_MS,
      row.note === null ? null : Number(row.note) + NOTE_KEEP_MS,
      row.interest === null ? null : Number(row.interest) + CHAT_KEEP_MS,
      row.day === null ? null : Date.parse(String(row.day)) + DAY_MS,
    ].filter((time) => time !== null);
    return times.length > 0 ? Math.min(...times) : null;
  }

  private dropEmptyStories(): void {
    this.sql.exec(
      "DELETE FROM stories WHERE id NOT IN (SELECT story_id FROM messages)"
    );
  }
}
