import table from "./interests.json";
import { isPaperItem } from "./paper";
import type { DayGroup, FeedItem, Lang } from "./types";

export type InterestId =
  | "papers"
  | "models"
  | "agents"
  | "products"
  | "openSource"
  | "chips"
  | "business"
  | "policy"
  | "engineering"
  | "finance"
  | "news"
  | "marketing"
  | "safety"
  | "security"
  | "geopolitics"
  | "energy"
  | "science";

/** The three timelines. Web shows them as pages: /, /papers and /models. */
export type TimelineId = "news" | "papers" | "models";

export type RoleId =
  | "engineer"
  | "researcher"
  | "finance"
  | "legal"
  | "media"
  | "marketing";

export const INTEREST_IDS = table.interests.map((i) => i.id as InterestId);

/** The iOS app shows the same titles (ReaderInterest.swift). */
export const INTEREST_TITLES: Record<InterestId, Record<Lang, string>> = {
  papers: { en: "Papers & research", vi: "Nghiên cứu, paper" },
  models: { en: "Models & releases", vi: "Model và bản phát hành" },
  agents: { en: "Agents & tools", vi: "Agent và công cụ" },
  products: { en: "Products", vi: "Sản phẩm" },
  openSource: { en: "Open source", vi: "Mã nguồn mở" },
  chips: { en: "Chips & infra", vi: "Chip và hạ tầng" },
  business: { en: "Business", vi: "Kinh doanh" },
  policy: { en: "Policy & law", vi: "Chính sách, pháp lý" },
  engineering: { en: "AI engineering", vi: "Kỹ thuật AI" },
  finance: { en: "AI in finance", vi: "AI trong tài chính" },
  news: { en: "Media & news", vi: "Báo chí và truyền thông" },
  marketing: { en: "Marketing", vi: "Marketing" },
  safety: { en: "AI safety", vi: "An toàn AI" },
  security: { en: "Security", vi: "Bảo mật" },
  geopolitics: { en: "China & geopolitics", vi: "Trung Quốc, địa chính trị" },
  energy: { en: "Data centers & energy", vi: "Trung tâm dữ liệu, điện" },
  science: { en: "Science & math", vi: "Khoa học, toán" },
};

export const ROLE_TITLES: Record<RoleId, Record<Lang, string>> = {
  engineer: { en: "Engineer", vi: "Kỹ sư" },
  researcher: { en: "Researcher", vi: "Nhà nghiên cứu" },
  finance: { en: "Finance", vi: "Tài chính" },
  legal: { en: "Legal", vi: "Pháp lý" },
  media: { en: "Media", vi: "Báo chí" },
  marketing: { en: "Marketing", vi: "Marketing" },
};

export const ROLES = table.roles.map((r) => ({
  id: r.id as RoleId,
  interests: r.interests as InterestId[],
}));

export interface Timeline {
  id: TimelineId;
  /** Local notification kinds the iPhone may post in this timeline. */
  notify: readonly string[];
  /** Push kinds the Worker may send to a device in this timeline. */
  push: readonly string[];
}

export const TIMELINES: readonly Timeline[] = table.timelines.map((t) => ({
  id: t.id as TimelineId,
  notify: t.notify,
  push: t.push,
}));

/** The timeline a push kind belongs to, or null for an unknown kind. */
export function timelineOfPushKind(kind: string): TimelineId | null {
  return TIMELINES.find((t) => t.push.includes(kind))?.id ?? null;
}

const RULES = new Map(
  table.interests.map((i) => [
    i.id as InterestId,
    {
      categories: new Set<string>(i.categories),
      tags: new Set<string>(i.tags),
      title: i.titlePattern ? new RegExp(i.titlePattern, "i") : null,
    },
  ])
);

/** Known ids only, once each, in the table's order. */
export function cleanInterests(value: unknown): InterestId[] {
  if (!Array.isArray(value)) return [];
  return INTEREST_IDS.filter((id) => value.includes(id));
}

type Matchable = Pick<
  FeedItem,
  "title" | "category" | "tags" | "url" | "source_id"
>;

export function matchesInterest(item: Matchable, id: InterestId): boolean {
  const rule = RULES.get(id);
  if (!rule) return false;
  return (
    rule.categories.has(item.category?.toLowerCase() ?? "") ||
    item.tags.some((tag) => rule.tags.has(tag.toLowerCase())) ||
    (rule.title?.test(item.title) ?? false) ||
    (id === "papers" && isPaperItem(item))
  );
}

/** Places at the top of a day that keep their rank for every reader. */
export const KEEP_TOP = 3;

export interface TopicChoice {
  interests: readonly InterestId[];
  onlyMyTopics: boolean;
}

function categoryCounts(items: FeedItem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { category } of items) {
    if (category) counts[category] = (counts[category] ?? 0) + 1;
  }
  return counts;
}

/**
 * The days as this reader sees them. By default the first KEEP_TOP stories of
 * a day stay, then the matches move up, each group in its own order. With
 * "Only my topics" the rest is removed. No interests, no change.
 */
export function personalizeDays(
  days: DayGroup[],
  { interests, onlyMyTopics }: TopicChoice
): DayGroup[] {
  if (interests.length === 0) return days;
  const mine = (item: FeedItem) =>
    interests.some((id) => matchesInterest(item, id));
  const out = days.map((day) => {
    // Rank-change marks compare published order, not this reader's.
    const rankedIds = day.items.map((item) => item.id);
    if (onlyMyTopics) {
      const items = day.items.filter(mine);
      return {
        ...day,
        items,
        rankedIds,
        categoryCounts: categoryCounts(items),
        totalItems: undefined,
      };
    }
    const rest = day.items.slice(KEEP_TOP);
    return {
      ...day,
      rankedIds,
      items: [
        ...day.items.slice(0, KEEP_TOP),
        ...rest.filter(mine),
        ...rest.filter((item) => !mine(item)),
      ],
    };
  });
  return onlyMyTopics ? out.filter((day) => day.items.length > 0) : out;
}
