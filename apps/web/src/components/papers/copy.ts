import type { SlideSection } from "../../lib/paper-deck";
import type { SourceKind } from "../../lib/paper-source";
import type { Lang } from "../../lib/types";

type SourceNode = SourceKind | "arxiv" | "aidr";

export interface PapersCopy {
  title: string;
  lede: string;
  pickBadge: string;
  ranked: string;
  earlier: string;
  empty: string;
  open: string;
  openFacts: string;
  close: string;
  slides: string;
  slidesHint: string;
  section: Record<SlideSection, string>;
  idea: string;
  matters: string;
  use: string;
  flashCards: string;
  flashHint: (n: number) => string;
  whatIsIt: string;
  fromSlide: (n: number) => string;
  inPaper: string;
  flip: (term: string) => string;
  conceptMap: string;
  conceptHint: string;
  slideShort: (n: number) => string;
  sourceGraph: string;
  sourceHint: string;
  source: Record<SourceNode, string>;
  notFound: string;
  read: string;
  stories: (n: number) => string;
  upvotes: (n: number) => string;
  stars: (n: number) => string;
  methodsTasks: (m: number, t: number) => string;
  slideCount: (n: number) => string;
  termCount: (n: number) => string;
  modelCount: (n: number) => string;
  lineage: string;
  lineageHint: (n: number) => string;
  rank: (n: number) => string;
  sparkLabel: (days: number, rank: number) => string;
  slopeUp: (d: number, since: string) => string;
  slopeDown: (d: number, since: string) => string;
  slopeSame: (since: string) => string;
  quadrant: string;
  quadrantHint: (n: number) => string;
  axisX: string;
  axisY: string;
  quadrants: [string, string, string, string];
  median: (n: string) => string;
  onPage: string;
  otherPapers: string;
  method: string;
  baseline: string;
  overBase: (delta: string, label: string, base: string) => string;
  /** A gap between two percentages, in points, not percent. */
  points: string;
  before: string;
  after: string;
  noDeck: string;
  deckElsewhere: string;
  readPaper: string;
  storyLink: string;
  aiNote: string;
}

const EN: PapersCopy = {
  title: "Papers",
  lede: "Every paper opens with its diagram. Open one for the slides and flash cards.",
  pickBadge: "Paper of the day",
  ranked: "Trending this week",
  earlier: "Earlier papers of the day",
  empty: "The first paper lands at 07:30 ICT tomorrow.",
  open: "Read the slides",
  openFacts: "Sources and trend",
  close: "Close",
  slides: "The slides",
  slidesHint: "Scroll sideways for the next slide.",
  section: {
    "big-picture": "Big picture",
    problem: "Problem",
    method: "Method",
    trick: "The trick",
    result: "Result",
    limits: "Limits",
    use: "Use it",
  },
  idea: "The idea",
  matters: "Why it matters",
  use: "Use it",
  flashCards: "Flash cards",
  flashHint: (n) => `Tap a card to flip it. ${n} terms from this paper.`,
  whatIsIt: "What is it?",
  fromSlide: (n) => `From slide ${n}`,
  inPaper: "In this paper",
  flip: (term) => `Flip the card for ${term}`,
  conceptMap: "Concept map",
  conceptHint:
    "A line joins two terms that share a slide. A thicker line means more slides.",
  slideShort: (n) => `slide ${n}`,
  sourceGraph: "Built from",
  sourceHint: "Solid: a source we read. Dashed: looked for and not found.",
  source: {
    arxiv: "arXiv",
    hf: "Hugging Face",
    pwc: "Papers with Code",
    fulltext: "Full text",
    repo: "GitHub",
    x: "X thread",
    "model-card": "Model card",
    aidr: "AI;DR",
  },
  notFound: "not found",
  read: "read",
  stories: (n) => (n === 1 ? "1 story" : `${n} stories`),
  upvotes: (n) =>
    n === 1 ? "1 upvote" : `${n.toLocaleString("en-US")} upvotes`,
  stars: (n) => (n === 1 ? "1 star" : `${n.toLocaleString("en-US")} stars`),
  methodsTasks: (m, t) => `${m} methods, ${t} tasks`,
  slideCount: (n) => `${n} slides`,
  termCount: (n) => `${n} terms`,
  modelCount: (n) => (n === 1 ? "1 model" : `${n} models`),
  lineage: "Builds on",
  lineageHint: (n) =>
    `${n} methods Papers with Code links to this paper, by the year each first appeared.`,
  rank: (n) => `#${n}`,
  sparkLabel: (days, rank) => `Trend rank over ${days} days, now #${rank}`,
  slopeUp: (d, since) => `Up ${d} since ${since}`,
  slopeDown: (d, since) => `Down ${d} since ${since}`,
  slopeSame: (since) => `Same rank as ${since}`,
  quadrant: "Talked about, and used?",
  quadrantHint: (n) =>
    `${n} papers from the last 14 days with both numbers, from Hugging Face. Dashed lines are the medians.`,
  axisX: "Hugging Face upvotes (log)",
  axisY: "GitHub stars (log)",
  quadrants: [
    "Discussed and used",
    "Used, less discussed",
    "Discussed, little code",
    "Quiet so far",
  ],
  median: (n) => `median ${n}`,
  onPage: "On this page",
  otherPapers: "Other papers",
  method: "The paper's method",
  baseline: "Compared against",
  overBase: (delta, label, base) => `+${delta} over ${label} (${base})`,
  points: "pts",
  before: "Before",
  after: "After",
  noDeck: "The slides for this paper are not written yet.",
  deckElsewhere: "The slides for this paper are only in Vietnamese so far.",
  readPaper: "Read the paper",
  storyLink: "Story on AI;DR",
  aiNote:
    "An AI wrote the slides from the paper and its public sources, and every number on them was checked against those sources. Figures are drawn by AI;DR.",
};

const VI: PapersCopy = {
  title: "Bài báo",
  lede: "Mỗi bài báo mở đầu bằng sơ đồ của nó. Mở một bài để xem các slide và thẻ ghi nhớ.",
  pickBadge: "Bài báo của ngày",
  ranked: "Đang được chú ý tuần này",
  earlier: "Bài báo của những ngày trước",
  empty: "Bài báo đầu tiên sẽ có vào 7:30 sáng mai (giờ Việt Nam).",
  open: "Xem các slide",
  openFacts: "Nguồn và xu hướng",
  close: "Đóng",
  slides: "Các slide",
  slidesHint: "Cuộn ngang để xem slide tiếp theo.",
  section: {
    "big-picture": "Bức tranh chung",
    problem: "Vấn đề",
    method: "Phương pháp",
    trick: "Mẹo then chốt",
    result: "Kết quả",
    limits: "Giới hạn",
    use: "Ứng dụng",
  },
  idea: "Ý tưởng",
  matters: "Vì sao đáng chú ý",
  use: "Dùng vào việc gì",
  flashCards: "Thẻ ghi nhớ",
  flashHint: (n) => `Chạm vào thẻ để lật. ${n} thuật ngữ trong bài báo này.`,
  whatIsIt: "Đây là gì?",
  fromSlide: (n) => `Ở slide ${n}`,
  inPaper: "Trong bài báo này",
  flip: (term) => `Lật thẻ ${term}`,
  conceptMap: "Bản đồ khái niệm",
  conceptHint:
    "Đường nối hai thuật ngữ cùng xuất hiện trên một slide. Đường càng đậm, số slide chung càng nhiều.",
  slideShort: (n) => `slide ${n}`,
  sourceGraph: "Dựng từ các nguồn",
  sourceHint: "Nét liền: nguồn đã đọc. Nét đứt: đã tìm nhưng không thấy.",
  source: {
    arxiv: "arXiv",
    hf: "Hugging Face",
    pwc: "Papers with Code",
    fulltext: "Toàn văn",
    repo: "GitHub",
    x: "Bài trên X",
    "model-card": "Thẻ mô hình",
    aidr: "AI;DR",
  },
  notFound: "không thấy",
  read: "đã đọc",
  stories: (n) => `${n} tin`,
  upvotes: (n) => `${n.toLocaleString("vi-VN")} lượt bình chọn`,
  stars: (n) => `${n.toLocaleString("vi-VN")} sao`,
  methodsTasks: (m, t) => `${m} phương pháp, ${t} tác vụ`,
  slideCount: (n) => `${n} slide`,
  termCount: (n) => `${n} thuật ngữ`,
  modelCount: (n) => `${n} mô hình`,
  lineage: "Dựa trên",
  lineageHint: (n) =>
    `${n} phương pháp mà Papers with Code gắn với bài báo này, xếp theo năm ra đời.`,
  rank: (n) => `#${n}`,
  sparkLabel: (days, rank) =>
    `Hạng xu hướng trong ${days} ngày, hiện ở hạng ${rank}`,
  slopeUp: (d, since) => `Tăng ${d} hạng so với ${since}`,
  slopeDown: (d, since) => `Giảm ${d} hạng so với ${since}`,
  slopeSame: (since) => `Giữ hạng so với ${since}`,
  quadrant: "Được bàn nhiều, có được dùng không?",
  quadrantHint: (n) =>
    `${n} bài báo trong 14 ngày qua có cả hai con số, lấy từ Hugging Face. Hai đường nét đứt là trung vị.`,
  axisX: "Lượt bình chọn trên Hugging Face (log)",
  axisY: "Sao GitHub (log)",
  quadrants: [
    "Được bàn và được dùng",
    "Được dùng, ít người bàn",
    "Được bàn, ít mã nguồn",
    "Còn im ắng",
  ],
  median: (n) => `trung vị ${n}`,
  onPage: "Có trên trang này",
  otherPapers: "Bài báo khác",
  method: "Phương pháp của bài báo",
  baseline: "Mốc so sánh",
  overBase: (delta, label, base) => `+${delta} so với ${label} (${base})`,
  points: "điểm",
  before: "Trước",
  after: "Sau",
  noDeck: "Bài báo này chưa có slide.",
  deckElsewhere: "Slide của bài báo này chưa có bản tiếng Việt.",
  readPaper: "Đọc bài báo",
  storyLink: "Tin trên AI;DR",
  aiNote:
    "AI viết các slide từ bài báo và các nguồn công khai của nó, mọi con số trên slide đều được đối chiếu với các nguồn đó. Hình vẽ do AI;DR thực hiện.",
};

export const PAPERS_COPY: Record<Lang, PapersCopy> = { en: EN, vi: VI };

/** "Dec 13" or "13/12". */
export function shortDay(day: string, lang: Lang): string {
  const d = new Date(`${day}T00:00:00Z`);
  return lang === "vi"
    ? `${d.getUTCDate()}/${d.getUTCMonth() + 1}`
    : d.toLocaleDateString("en-US", {
        timeZone: "UTC",
        month: "short",
        day: "numeric",
      });
}

/** 1.2K style counts for figure labels. */
export function compact(n: number): string {
  if (n >= 10_000) return `${Math.round(n / 1000)}K`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

/** A deck number in the page's language: 79.9 in English, 79,9 in Vietnamese. */
export function fmtNum(n: number, lang: Lang): string {
  return n.toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    maximumFractionDigits: 2,
  });
}

/** A number with its unit: 79.9%, 8× MSA, 43.55 points. */
export function withUnit(n: number, unit: string, lang: Lang): string {
  const gap = /^\p{L}/u.test(unit) ? " " : "";
  return `${fmtNum(n, lang)}${gap}${unit}`;
}
