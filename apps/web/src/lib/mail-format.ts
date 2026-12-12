export const MAIL_FORMATS = ["no-images", "design", "large", "text"] as const;

export type MailFormat = (typeof MAIL_FORMATS)[number];

export function normalizeMailFormat(value: unknown): MailFormat {
  return MAIL_FORMATS.includes(value as MailFormat)
    ? (value as MailFormat)
    : "design";
}

export function mailFormatHasImages(format: MailFormat): boolean {
  return format === "design" || format === "large";
}
