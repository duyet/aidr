/**
 * Search and filters for /changelog. They run in the browser and are
 * mirrored in the URL (?q=&stage=&product=&topic=&model=, comma lists), so a
 * filtered view can be linked. The server always renders the full list.
 */
import type { Lang } from "../types";
import { TOPICS } from "./taxonomy";
import {
  CHANGELOG_PRODUCTS,
  CHANGELOG_STAGES,
  type ChangelogEntry,
} from "./types";

export const FILTER_GROUPS = ["stage", "product", "topic", "model"] as const;
export type FilterGroup = (typeof FILTER_GROUPS)[number];

export type ChangelogFilters = { q: string } & Record<FilterGroup, string[]>;

export const EMPTY_FILTERS: ChangelogFilters = {
  q: "",
  stage: [],
  product: [],
  topic: [],
  model: [],
};

export function parseFilters(search: string): ChangelogFilters {
  const params = new URLSearchParams(search);
  const list = (key: string) =>
    (params.get(key) ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
  return {
    q: (params.get("q") ?? "").trim(),
    stage: list("stage"),
    product: list("product"),
    topic: list("topic"),
    model: list("model"),
  };
}

/** Sets or clears the filter params and leaves every other param alone. */
export function writeFilters(
  params: URLSearchParams,
  filters: ChangelogFilters
): void {
  if (filters.q) params.set("q", filters.q);
  else params.delete("q");
  for (const group of FILTER_GROUPS) {
    if (filters[group].length > 0) params.set(group, filters[group].join(","));
    else params.delete(group);
  }
}

export function hasFilters(filters: ChangelogFilters): boolean {
  return (
    filters.q !== "" || FILTER_GROUPS.some((group) => filters[group].length > 0)
  );
}

export function toggleFilter(
  filters: ChangelogFilters,
  group: FilterGroup,
  value: string
): ChangelogFilters {
  const current = filters[group];
  return {
    ...filters,
    [group]: current.includes(value)
      ? current.filter((v) => v !== value)
      : [...current, value],
  };
}

function entryValues(entry: ChangelogEntry, group: FilterGroup): string[] {
  if (group === "stage") return [entry.stage];
  if (group === "product") return [entry.product];
  if (group === "topic") return entry.topics;
  return entry.models;
}

/** Lower case with the Vietnamese marks removed, so "tim kiem" finds
 * "Tìm kiếm". */
export function foldText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

/** What the search box reads: only the text this language's page shows. */
export function searchText(entry: ChangelogEntry, lang: Lang): string {
  const items = entry.items
    .map((item) => (lang === "vi" ? item.vi : item.en))
    .filter(Boolean);
  return foldText(
    [
      entry.title[lang],
      entry.text[lang],
      ...items,
      entry.version ?? "",
      ...entry.models,
    ].join(" ")
  );
}

/** Any ticked value in a group matches; every group with a tick must. */
export function matchesFilters(
  entry: ChangelogEntry,
  filters: ChangelogFilters,
  lang: Lang
): boolean {
  for (const group of FILTER_GROUPS) {
    const wanted = filters[group];
    if (wanted.length === 0) continue;
    const have = entryValues(entry, group);
    if (!wanted.some((value) => have.includes(value))) return false;
  }
  if (!filters.q) return true;
  const text = searchText(entry, lang);
  return foldText(filters.q)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word));
}

export interface Facet {
  group: FilterGroup;
  options: { value: string; count: number }[];
}

/** The filter groups with how many entries each option has. An option with
 * no entry is dropped, and so is a group left with none. */
export function facets(entries: ChangelogEntry[]): Facet[] {
  const order: Record<FilterGroup, string[]> = {
    stage: [...CHANGELOG_STAGES],
    product: [...CHANGELOG_PRODUCTS],
    topic: TOPICS.map((topic) => topic.key),
    model: [...new Set(entries.flatMap((entry) => entry.models))].sort(),
  };
  return FILTER_GROUPS.map((group) => ({
    group,
    options: order[group]
      .map((value) => ({
        value,
        count: entries.filter((entry) =>
          entryValues(entry, group).includes(value)
        ).length,
      }))
      .filter((option) => option.count > 0),
  })).filter((facet) => facet.options.length > 0);
}
