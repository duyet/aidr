export const MAIL_FREQUENCIES = ["daily", "weekly"] as const;

export type MailFrequency = (typeof MAIL_FREQUENCIES)[number];

export function normalizeMailFrequency(value: unknown): MailFrequency {
  return value === "weekly" ? "weekly" : "daily";
}

export const WEEKLY_DAYS = [1, 2, 3, 4, 5, 6, 0] as const;

export type WeeklyDay = (typeof WEEKLY_DAYS)[number];

export const DEFAULT_WEEKLY_DAY: WeeklyDay = 1;

export function normalizeWeeklyDay(value: unknown): WeeklyDay {
  const n =
    typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return WEEKLY_DAYS.includes(n as WeeklyDay)
    ? (n as WeeklyDay)
    : DEFAULT_WEEKLY_DAY;
}

const WEEKDAY_NAMES: Record<"en" | "vi", readonly string[]> = {
  en: [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ],
  vi: [
    "Chủ Nhật",
    "Thứ Hai",
    "Thứ Ba",
    "Thứ Tư",
    "Thứ Năm",
    "Thứ Sáu",
    "Thứ Bảy",
  ],
};

export function weekdayName(day: WeeklyDay, lang: "en" | "vi"): string {
  return WEEKDAY_NAMES[lang][day] ?? WEEKDAY_NAMES[lang][DEFAULT_WEEKLY_DAY];
}
