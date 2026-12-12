import { escapeHtml } from "../../src/lib/escape-html.js";
import { SUBMIT_EMAIL } from "../../src/lib/site.js";
import { notesFrom } from "../mail/send.js";
import type { Env } from "../types.js";

interface AckMail {
  to: string;
  subject: string;
  inReplyTo: string | null;
  lines: string[];
  siteUrl: string;
}

function ackHeaders(inReplyTo: string | null): Record<string, string> {
  const headers: Record<string, string> = { "Auto-Submitted": "auto-replied" };
  if (inReplyTo && /^<[^<>\s]{1,900}>$/.test(inReplyTo)) {
    headers["In-Reply-To"] = inReplyTo;
    headers.References = inReplyTo;
  }
  return headers;
}

export async function sendAck(env: Env, mail: AckMail): Promise<boolean> {
  if (!env.EMAIL) return false;
  const history = `${mail.siteUrl}/submit`;
  const text = `${mail.lines.join("\n\n")}\n\nYour contributions: ${history}\n`;
  const html = `${mail.lines
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("")}<p><a href="${escapeHtml(history)}">Your contributions</a></p>`;
  try {
    await env.EMAIL.send({
      to: mail.to,
      from: notesFrom(env),
      subject: mail.subject.slice(0, 200),
      replyTo: SUBMIT_EMAIL,
      text,
      html,
      headers: ackHeaders(mail.inReplyTo),
    });
    return true;
  } catch (error) {
    console.error(
      "email-intake ack failed:",
      error instanceof Error ? error.message : String(error)
    );
    return false;
  }
}

export function quote(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 300 ? `${flat.slice(0, 297)}...` : flat;
}
