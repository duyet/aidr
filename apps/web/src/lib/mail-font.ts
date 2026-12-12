export const MAIL_FONTS = ["sans", "serif"] as const;

export type MailFont = (typeof MAIL_FONTS)[number];

export function normalizeMailFont(value: unknown): MailFont {
  return MAIL_FONTS.includes(value as MailFont) ? (value as MailFont) : "sans";
}
