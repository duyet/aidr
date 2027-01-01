export const SNAPSHOT_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function dayBefore(date) {
  if (!SNAPSHOT_DATE.test(date)) return "";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

export function timeAgo(epoch, lang) {
  const started = epoch > 1e12 ? Math.floor(epoch / 1000) : Math.floor(epoch);
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - started);
  if (lang === "vi") {
    if (diff < 3600) return `${Math.max(1, Math.floor(diff / 60))} phút trước`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
    return `${Math.floor(diff / 86400)} ngày trước`;
  }
  if (diff < 3600) return `${Math.max(1, Math.floor(diff / 60))}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function shortTimeAgo(epoch, lang) {
  return timeAgo(epoch, lang).replace(/ (trước|ago)$/, "");
}

export function formatDayHeading(date, lang) {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(lang === "vi" ? "vi-VN" : "en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

const VIEW_SHORT_FROM = 10_000;

function groupDigits(value, separator) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

function shortViews(count, vi) {
  let divisor = 1000;
  let unit = vi ? "N" : "K";
  if (count >= 1_000_000) {
    divisor = 1_000_000;
    unit = vi ? "Tr" : "M";
  }
  let scaled = Math.round((count / divisor) * 10) / 10;
  if (divisor === 1000 && scaled >= 1000) {
    scaled = Math.round((count / 1_000_000) * 10) / 10;
    unit = vi ? "Tr" : "M";
  }
  const digits = Number.isInteger(scaled) ? String(scaled) : scaled.toFixed(1);
  const text = vi ? digits.replace(".", ",") : digits;
  return vi ? `${text} ${unit}` : `${text}${unit}`;
}

/**
 * Quiet view count. Missing, zero, and non-integers show nothing.
 * From 10,000 the visible form is short (12.3K / 12,3 N); `label` stays
 * the full phrase for the accessible name.
 * @returns {{ shown: string, label: string } | null}
 */
export function formatViews(count, lang) {
  if (typeof count !== "number" || !Number.isInteger(count) || count <= 0) {
    return null;
  }
  const vi = lang === "vi";
  const label = vi
    ? `${groupDigits(count, ".")} lượt xem`
    : count === 1
      ? "1 view"
      : `${groupDigits(count, ",")} views`;
  return {
    label,
    shown: count >= VIEW_SHORT_FROM ? shortViews(count, vi) : label,
  };
}

export function dayOgDateParts(date, lang) {
  if (!SNAPSHOT_DATE.test(date)) return null;
  const parsed = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  const locale = lang === "vi" ? "vi-VN" : "en-US";
  const fmt = (options) =>
    new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }).format(
      parsed
    );
  return {
    day: date.slice(8, 10),
    weekday: fmt({ weekday: "long" }).toUpperCase(),
    monthYear:
      lang === "vi"
        ? `THÁNG ${Number(date.slice(5, 7))} ${date.slice(0, 4)}`
        : fmt({ month: "long", year: "numeric" }).toUpperCase(),
  };
}
