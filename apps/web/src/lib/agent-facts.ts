import {
  MCP_READ_LIMIT,
  MCP_READ_WINDOW_SEC,
} from "../../worker/mcp/rate-limit";
import { ingestSourceCount } from "./page-markdown";
import { SITE_NAME, SITE_URL } from "./site";
import type { Lang } from "./types";

export interface AgentFact {
  label: string;
  text: string;
}

/**
 * The four facts an agent needs from any single page: what AI;DR is, what it
 * costs, how to start, and what makes it different. llms.txt, every Markdown
 * twin and the homepage FAQ read this one list, so the copies cannot drift.
 */
export function agentFacts(lang: Lang): AgentFact[] {
  const sources = ingestSourceCount();
  const mcp = `${SITE_URL}/api/mcp`;
  if (lang === "vi") {
    return [
      {
        label: "Là gì",
        text: `${SITE_NAME} (aidr.today) đọc tin AI từ ${sources} nguồn mỗi 30 phút và xuất bản một bản tin đã xếp hạng, bằng tiếng Anh và tiếng Việt. Mỗi tin dẫn link đến bài gốc.`,
      },
      {
        label: "Chi phí",
        text: `Miễn phí. Không cần tài khoản hay API key để đọc: trang web, RSS, JSON API và các công cụ đọc của MCP (giới hạn ${MCP_READ_LIMIT} lượt đọc MCP mỗi ${MCP_READ_WINDOW_SEC} giây cho mỗi IP).`,
      },
      {
        label: "Bắt đầu",
        text: `Bản tin hôm nay ở dạng Markdown: ${SITE_URL}/index.md?lang=vi. MCP: ${mcp}. Hướng dẫn cho agent: ${SITE_URL}/llms.txt.`,
      },
      {
        label: "Khác biệt",
        text: "Một danh sách đã xếp hạng thay vì nhiều nguồn tin rời rạc. Tin trùng được gộp lại, và công thức xếp hạng được công khai trong ALGORITHM.md.",
      },
    ];
  }
  return [
    {
      label: "What",
      text: `${SITE_NAME} (aidr.today) reads AI news from ${sources} sources every 30 minutes and publishes one ranked edition in English and Vietnamese. Every story links to the original post.`,
    },
    {
      label: "Cost",
      text: `Free. Reading needs no account and no API key: the site, RSS, the JSON API and the MCP read tools (MCP reads are limited to ${MCP_READ_LIMIT} per ${MCP_READ_WINDOW_SEC} seconds per IP).`,
    },
    {
      label: "Start",
      text: `Today's edition as Markdown: ${SITE_URL}/index.md?lang=en. MCP: ${mcp}. Guide for agents: ${SITE_URL}/llms.txt.`,
    },
    {
      label: "Different",
      text: "One ranked list instead of many feeds. Duplicate stories are merged, and the ranking formula is public in ALGORITHM.md.",
    },
  ];
}

/** The facts as a Markdown list, for llms.txt and the Markdown twins. */
export function agentFactsMarkdown(lang: Lang): string {
  return agentFacts(lang)
    .map(({ label, text }) => `- **${label}:** ${text}`)
    .join("\n");
}
