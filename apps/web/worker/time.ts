export function toEpochSeconds(value: number): number {
  return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
}

export const AUDIENCE_TIMEZONE = "Asia/Ho_Chi_Minh";

const AUDIENCE_UTC_OFFSET_HOURS = 7;
export const AUDIENCE_UTC_OFFSET_SEC = AUDIENCE_UTC_OFFSET_HOURS * 3600;
export const AUDIENCE_UTC_OFFSET = "+07:00";
export const AUDIENCE_SQL_OFFSET = `+${AUDIENCE_UTC_OFFSET_HOURS} hours`;

const ACTIVE_HOUR_START = 9;
const ACTIVE_HOUR_END = 23;

export function isActiveHour(localHour: number): boolean {
  return localHour >= ACTIVE_HOUR_START && localHour < ACTIVE_HOUR_END;
}

export function localCalendarDate(nowMs: number, timezone: string): string {
  const parts = Object.fromEntries(
    calendarDateFormat(timezone)
      .formatToParts(new Date(nowMs))
      .map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const calendarDateFormats = new Map<string, Intl.DateTimeFormat>();

function calendarDateFormat(timezone: string): Intl.DateTimeFormat {
  let format = calendarDateFormats.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    calendarDateFormats.set(timezone, format);
  }
  return format;
}
