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

/** The homepage shows the first this many questions of each block; /about shows all. */
export const HOME_FAQ_COUNT = 5;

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
        question: "Is AI;DR free?",
        answer:
          "Yes. Reading is free, with no account and no API key: the site, the email digest, Telegram, RSS, the JSON API and the MCP read tools. You sign in only to vote, submit a story or suggest an edit.",
      },
      {
        question: "What does AI;DR include?",
        answer:
          "Each day: a short TL;DR, one ranked list of stories with summaries and source links, a daily video and a paper of the day. There are archives by day and by week, AI model rankings and a papers page. It comes by email, Telegram, RSS, a Chrome new-tab extension and an iPhone app, plus a JSON API and an MCP server.",
      },
      {
        question: "How is AI;DR different from a news feed?",
        answer:
          "It ranks instead of listing everything. Stories about the same news from different sources are merged into one, a model scores each one, and a public formula sets the order. You read one short list instead of many feeds, and every story still links to the original.",
      },
      {
        question: "How do I start?",
        answer: `Read today's edition at ${SITE_URL}, or get it by email or Telegram from ${SITE_URL}/subscribe. Agents can fetch ${SITE_URL}/index.md?lang=en or connect to ${MCP_URL}.`,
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
        question: "AI;DR có miễn phí không?",
        answer:
          "Có. Đọc tin miễn phí, không cần tài khoản hay API key: trang web, email, Telegram, RSS, JSON API và các công cụ đọc của MCP. Bạn chỉ cần đăng nhập để bình chọn, gửi tin hoặc đề xuất sửa.",
      },
      {
        question: "AI;DR có những gì?",
        answer:
          "Mỗi ngày: một bản TL;DR ngắn, một danh sách tin đã xếp hạng kèm tóm tắt và link nguồn, một video và một bài báo trong ngày. Có kho lưu trữ theo ngày và theo tuần, bảng xếp hạng mô hình AI và trang bài báo. Bạn nhận tin qua email, Telegram, RSS, tiện ích tab mới cho Chrome và ứng dụng iPhone, cùng JSON API và MCP server.",
      },
      {
        question: "AI;DR khác gì một trang tổng hợp tin?",
        answer:
          "AI;DR xếp hạng chứ không liệt kê tất cả. Các tin cùng một sự kiện từ nhiều nguồn được gộp làm một, một mô hình chấm điểm từng tin, và một công thức công khai quyết định thứ tự. Bạn đọc một danh sách ngắn thay vì nhiều nguồn tin, và mỗi tin vẫn dẫn link đến bài gốc.",
      },
      {
        question: "Bắt đầu thế nào?",
        answer: `Đọc bản tin hôm nay tại ${SITE_URL}, hoặc nhận qua email hay Telegram ở ${SITE_URL}/subscribe. Agent có thể tải ${SITE_URL}/index.md?lang=vi hoặc kết nối ${MCP_URL}.`,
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
