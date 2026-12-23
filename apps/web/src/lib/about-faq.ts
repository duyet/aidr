import { SITE_URL } from "./site";
import type { Lang } from "./types";

export interface FaqEntry {
  question: string;
  answer: string;
}

export interface FaqBlock {
  lang: Lang;
  title: string;
  entries: FaqEntry[];
}

const API_URL = `${SITE_URL}/api/public`;
const MCP_URL = `${SITE_URL}/api/mcp`;
const LLMS_URL = `${SITE_URL}/llms.txt`;

/**
 * The questions on /about, in its JSON-LD and in /about.md. /about has one URL
 * for both languages, so it carries both blocks, each complete in its own.
 */
export const ABOUT_FAQ: readonly FaqBlock[] = [
  {
    lang: "en",
    title: "Common questions",
    entries: [
      {
        question: "What is AI;DR?",
        answer:
          "AI;DR (aidr.today) reads the day's AI news and publishes one ranked edition in English and Vietnamese. Every story links to the original post.",
      },
      {
        question: "How does AI;DR rank stories?",
        answer:
          "No person picks the order. A model rates each story for importance and quality. A fixed formula then combines those ratings with the story's age, discussion points and comments, the number of independent sources, reader votes and category. The formula is public in ALGORITHM.md on GitHub.",
      },
      {
        question: "How often is AI;DR updated?",
        answer:
          "The pipeline collects and ranks stories every 30 minutes. The daily email goes out from 07:00 in each subscriber's timezone, and the daily Telegram post from 08:00 Vietnam time.",
      },
      {
        question: "Is AI;DR available in Vietnamese?",
        answer:
          "Yes. The site, the email digest, Telegram and the RSS feed each have an English and a Vietnamese version. A story that is not translated yet shows its English text, marked EN.",
      },
      {
        question: "How can an AI agent read AI;DR?",
        answer: `Reading needs no account. ${API_URL}?lang=en returns the ranked stories and the daily digest as JSON. ${MCP_URL} is the MCP endpoint, and its read tools need no token. ${LLMS_URL} lists the other formats, including Markdown and RSS.`,
      },
    ],
  },
  {
    lang: "vi",
    title: "Câu hỏi thường gặp",
    entries: [
      {
        question: "AI;DR là gì?",
        answer:
          "AI;DR (aidr.today) đọc tin AI trong ngày và xuất bản một bản tin đã xếp hạng, bằng tiếng Anh và tiếng Việt. Mỗi tin đều dẫn link đến bài gốc.",
      },
      {
        question: "AI;DR xếp hạng tin như thế nào?",
        answer:
          "Không có người chọn thứ tự. Một mô hình chấm mức quan trọng và chất lượng của từng tin. Sau đó một công thức cố định kết hợp điểm chấm với độ mới của tin, điểm và bình luận thảo luận, số nguồn độc lập, phiếu của người đọc và chuyên mục. Công thức được công khai trong ALGORITHM.md trên GitHub.",
      },
      {
        question: "AI;DR cập nhật bao lâu một lần?",
        answer:
          "Hệ thống thu thập và xếp hạng tin mỗi 30 phút. Email hằng ngày được gửi từ 07:00 theo múi giờ của từng người đăng ký, còn bài Telegram hằng ngày được đăng từ 08:00 giờ Việt Nam.",
      },
      {
        question: "AI;DR có tiếng Việt không?",
        answer:
          "Có. Trang web, email, Telegram và RSS đều có bản tiếng Việt và bản tiếng Anh. Tin nào chưa được dịch sẽ hiện nguyên văn tiếng Anh, kèm nhãn EN.",
      },
      {
        question: "AI agent đọc AI;DR bằng cách nào?",
        answer: `Đọc tin không cần tài khoản. ${API_URL}?lang=vi trả về các tin đã xếp hạng và bản tóm tắt trong ngày ở dạng JSON. ${MCP_URL} là địa chỉ MCP, các công cụ đọc tin không cần token. ${LLMS_URL} liệt kê các định dạng khác, gồm Markdown và RSS.`,
      },
    ],
  },
];
