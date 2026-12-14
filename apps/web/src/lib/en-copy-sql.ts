import { enSummarySql } from "../../worker/en-summary.js";

/**
 * Reader copy for a story whose source is Vietnamese. items.title and
 * items.summary then hold the Vietnamese original, so an English reader gets
 * the stored lang = 'en' translation (the join worker/notify uses), and the
 * Vietnamese slot keeps the original. The two languages never fall back to
 * each other: a Vietnamese-source story with an English title but no English
 * summary has an empty English summary. A story with no English translation
 * row keeps the plain columns. The caller joins the Vietnamese row as t.
 */
export const EN_TRANSLATION_JOIN = `LEFT JOIN translations te ON te.item_id = i.id AND te.lang = 'en'`;

const TRANSLATED_FROM_VI = `(i.source_lang = 'vi' AND COALESCE(te.title, '') != '')`;

export const EN_TITLE_SQL = `CASE WHEN ${TRANSLATED_FROM_VI} THEN te.title ELSE i.title END`;

export const VI_TITLE_SQL = `CASE WHEN ${TRANSLATED_FROM_VI} THEN COALESCE(NULLIF(t.title, ''), i.title) ELSE t.title END`;

export const EN_SUMMARY_SQL = `CASE WHEN ${TRANSLATED_FROM_VI} THEN COALESCE(te.summary, '') ELSE ${enSummarySql("i")} END`;

export const VI_SUMMARY_SQL = `CASE WHEN ${TRANSLATED_FROM_VI} THEN COALESCE(NULLIF(t.summary, ''), i.summary) ELSE t.summary END`;
