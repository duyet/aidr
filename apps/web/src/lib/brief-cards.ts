import { canonicalizeMediaUrl } from "../../worker/media.js";
import { cardFacts } from "./card-facts";
import type { BriefCard, ItemSource, Lang, StoryCardText } from "./types";

const SOURCE_URL_MAX_LENGTH = 1024;
const SOURCES_MAX = 20;

/** A source link readers may open, or null. */
export function publicSourceUrl(raw: string | null): string | null {
  const url = canonicalizeMediaUrl(raw);
  return url && url.length <= SOURCE_URL_MAX_LENGTH ? url : null;
}

/** The id of the first story each bullet of the newest brief cites. */
const leadIds = (bullets: "bullets_en" | "bullets_vi") =>
  `SELECT json_extract(CASE b.type WHEN 'object' THEN b.value END, '$.item_ids[0]') AS id
     FROM brief, json_each(CASE WHEN json_valid(${bullets}) THEN ${bullets} ELSE '[]' END) b`;

/** One row per lead story of the newest brief, so it reads no other story.
 *  Bind the language whose card to send, or null for both. */
export const BRIEF_CARDS_SQL = `WITH brief AS (
    SELECT bullets_en, bullets_vi FROM tldr_snapshots ORDER BY date DESC LIMIT 1
  ), leads AS (${leadIds("bullets_en")} UNION ${leadIds("bullets_vi")})
  SELECT id,
    (SELECT json_group_array(json_object('lang', lang, 'headline', headline,
              'summary', summary, 'more', more, 'facts', facts))
       FROM story_cards
      WHERE item_id = leads.id AND headline IS NOT NULL
        AND (?1 IS NULL OR lang = ?1)) AS cards,
    (SELECT json_group_array(json_object('kind', kind, 'author', author, 'url', url))
       FROM (SELECT kind, author, url FROM item_sources
              WHERE item_id = leads.id
              ORDER BY posted_at IS NULL, posted_at, position
              LIMIT ${SOURCES_MAX})) AS sources
  FROM leads WHERE id IS NOT NULL`;

/** The short headlines of one day's brief, read by key. Bind the day. */
export const DAY_CARD_HEADLINES_SQL = `WITH brief AS (
    SELECT bullets_en, bullets_vi FROM tldr_snapshots WHERE date = ?
  ), leads AS (${leadIds("bullets_en")} UNION ${leadIds("bullets_vi")})
  SELECT c.item_id, c.lang, c.headline
  FROM leads JOIN story_cards c ON c.item_id = leads.id
  WHERE c.headline IS NOT NULL`;

export interface CardHeadlineRow {
  item_id: string;
  lang: Lang;
  headline: string;
}

export interface BriefCardRow {
  id: string;
  cards: string;
  sources: string;
}

type StoredCard = Omit<StoryCardText, "facts"> & { lang: Lang; facts: string };

export function parseBriefCards(
  rows: readonly BriefCardRow[]
): Record<string, BriefCard> {
  return Object.fromEntries(
    rows.map((row) => {
      const cards = JSON.parse(row.cards) as StoredCard[];
      const sources = JSON.parse(row.sources) as Pick<
        ItemSource,
        "kind" | "author" | "url"
      >[];
      return [
        row.id,
        {
          text: Object.fromEntries(
            cards.map(({ lang, facts, ...card }) => [
              lang,
              { ...card, facts: cardFacts(JSON.parse(facts), lang) },
            ])
          ),
          sources: sources.map((source) => ({
            ...source,
            url: publicSourceUrl(source.url),
          })),
        },
      ];
    })
  );
}
