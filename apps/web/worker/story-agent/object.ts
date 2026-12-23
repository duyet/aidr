import { DurableObject } from "cloudflare:workers";
import { readSession } from "../../src/lib/db.js";
import { getStory } from "../../src/lib/story-queries.js";
import type { Lang } from "../../src/lib/types.js";
import { setLlmCallLogger } from "../llm/call-log.js";
import { createD1LlmCallLogger, flushLlmCallWrites } from "../llm-call-log.js";
import { reserveUsage } from "../semantic/usage.js";
import type { Env } from "../types.js";
import { agentConfig } from "./config.js";
import { readRemember } from "./remember.js";
import { type AgentAnswer, answerQuestion } from "./run.js";
import { type AgentMessage, type AgentOverview, AgentStore } from "./store.js";

const HOUR_MS = 3_600_000;

const SAVED: Record<Lang, string> = {
  en: "Saved. I will keep this in mind in later answers. You can see and delete it in Settings, Privacy, Story questions.",
  vi: "Đã lưu. Tôi sẽ nhớ điều này trong các câu trả lời sau. Bạn có thể xem và xóa trong Cài đặt, Quyền riêng tư, Hỏi về tin.",
};

export type AskFailure =
  | "disabled"
  | "not_found"
  | "account_deleted"
  | "busy"
  | "reader_limit"
  | "daily_limit"
  | "failed";

export type AskResult =
  | { ok: true; messages: AgentMessage[]; remaining: number }
  | { ok: false; error: AskFailure; remaining: number };

export type DeleteTarget =
  | { kind: "all" }
  | { kind: "story"; id: string }
  | { kind: "note"; id: number };

/**
 * One object per signed-in reader, named by the Clerk user id. The route
 * checks the token; nothing else can reach an object. It holds that reader's
 * chats and notes (`AgentStore`) and answers one question at a time.
 */
export class StoryAgent extends DurableObject<Env> {
  private opened: AgentStore | null = null;
  private busy = false;
  /** Set by an account deletion: a session token outlives it by a minute. */
  private closed = false;
  /** Raised by every deletion, so an answer that was being written when the
   * reader deleted the chat is not saved after it. */
  private deletions = 0;

  private store(): AgentStore {
    this.opened ??= new AgentStore(this.ctx.storage.sql);
    return this.opened;
  }

  /** For reads: null while the reader has nothing here, so looking at a story
   * does not create a database. */
  private existing(): AgentStore | null {
    if (this.opened) return this.opened;
    const tables = this.ctx.storage.sql
      .exec("SELECT 1 FROM sqlite_master WHERE name = 'messages'")
      .toArray();
    return tables.length > 0 ? this.store() : null;
  }

  private async arm(nowMs: number): Promise<void> {
    const next = this.existing()?.nextExpiry() ?? null;
    if (next === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(Math.max(next, nowMs + HOUR_MS));
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    this.store().prune(now);
    if (this.store().nextExpiry() !== null) {
      await this.arm(now);
      return;
    }
    this.opened = null;
    await this.ctx.storage.deleteAll();
  }

  async remaining(): Promise<number> {
    const { readerDaily } = agentConfig(this.env);
    const used = this.existing()?.used(Date.now()) ?? 0;
    return Math.max(0, readerDaily - used);
  }

  async messages(story: string): Promise<AgentMessage[]> {
    return this.existing()?.messages(story, Date.now()) ?? [];
  }

  async overview(): Promise<AgentOverview> {
    return (
      this.existing()?.overview(Date.now()) ?? {
        stories: [],
        notes: [],
        interests: [],
      }
    );
  }

  async remove(target: DeleteTarget): Promise<void> {
    const store = this.existing();
    this.deletions += 1;
    if (!store) return;
    if (target.kind === "story") store.deleteStory(target.id);
    else if (target.kind === "note") store.deleteNote(target.id);
    else store.deleteAll();
    await this.arm(Date.now());
  }

  /** Account deletion: nothing stays, the question count included. */
  async purge(): Promise<void> {
    this.closed = true;
    this.deletions += 1;
    this.opened = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async ask(input: {
    userId: string;
    storyId: string;
    question: string;
    lang: Lang;
  }): Promise<AskResult> {
    if (this.busy) return this.refuse("busy");
    this.busy = true;
    try {
      return await this.answer(input);
    } catch (error) {
      // The name only: a message may quote the question.
      console.error(
        JSON.stringify({
          event: "agent.ask_failed",
          error: error instanceof Error ? error.name : "unknown",
        })
      );
      return this.refuse("failed");
    } finally {
      this.busy = false;
    }
  }

  private async refuse(error: AskFailure): Promise<AskResult> {
    return { ok: false, error, remaining: await this.remaining() };
  }

  private async answer(input: {
    userId: string;
    storyId: string;
    question: string;
    lang: Lang;
  }): Promise<AskResult> {
    const { userId, question, lang } = input;
    const { env } = this;
    const config = agentConfig(env);
    if (!config.enabled) return this.refuse("disabled");
    const before = this.deletions;
    const [gone, story] = await Promise.all([
      env.DB.prepare(
        "SELECT 1 FROM clerk_users WHERE id = ? AND deleted_at IS NOT NULL"
      )
        .bind(userId)
        .first(),
      getStory(readSession(env.DB), input.storyId, { explain: true }),
    ]);
    if (gone || this.closed) return this.refuse("account_deleted");
    if (!story) return this.refuse("not_found");

    const now = Date.now();
    const remembered = readRemember(question);
    let answer: AgentAnswer;
    if (remembered && !remembered.rest) {
      answer = { text: SAVED[lang], sources: [] };
    } else {
      const store = this.store();
      if (!store.takeQuestion(config.readerDaily, now)) {
        return this.refuse("reader_limit");
      }
      await this.arm(now);
      const allowed = await reserveUsage(env.DB, "agent", 1, config.daily, now);
      if (!allowed) {
        if (this.deletions === before) store.returnQuestion(now);
        return this.refuse("daily_limit");
      }
      setLlmCallLogger(createD1LlmCallLogger(env));
      try {
        answer = await answerQuestion(
          { env, config, userId, lang, storyId: story.id },
          {
            question: remembered?.rest ?? question,
            story,
            history: store.messages(story.id, now),
            notes: [
              ...(remembered ? [remembered.note] : []),
              ...store.notes(now).map((note) => note.text),
            ],
            interests: store.interests(now),
          }
        );
      } finally {
        // Not awaited: the writes of other requests in this isolate are in the
        // same set, and one that never settles would keep this reader busy.
        this.ctx.waitUntil(flushLlmCallWrites());
      }
    }
    if (this.closed) return this.refuse("account_deleted");
    if (this.deletions !== before) return this.refuse("failed");
    const store = this.store();
    const saved = Date.now();
    if (remembered) store.remember(remembered.note, saved);
    const messages = store.saveTurn(
      { id: story.id, title: story.title, titleVi: story.title_vi ?? null },
      story.tags,
      question,
      answer,
      saved
    );
    await this.arm(saved);
    return { ok: true, messages, remaining: await this.remaining() };
  }
}
