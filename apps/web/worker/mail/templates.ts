export interface EmailTemplate {
  id: string;
  name: string;
  description: string;
  subject: string;
  preheader: string;
  body_md: string;
  cta_label: string;
  cta_url: string;
}

/** Built-in Cursor-clean templates. Placeholders are {{name}}. */
export const BUILTIN_TEMPLATES: EmailTemplate[] = [
  {
    id: "note",
    name: "Note",
    description: "A short personal note. Body is the email.",
    subject: "",
    preheader: "",
    body_md: "Hi,\n\n{{body}}\n",
    cta_label: "",
    cta_url: "",
  },
  {
    id: "post",
    name: "New post",
    description: "Wrap a blog post: title, excerpt, read link.",
    subject: "{{title}}",
    preheader: "{{excerpt}}",
    body_md: "{{excerpt}}\n",
    cta_label: "Read the post",
    cta_url: "{{url}}",
  },
  {
    id: "digest",
    name: "Digest",
    description: "A numbered list of links or stories.",
    subject: "Notes — {{date}}",
    preheader: "{{preheader}}",
    body_md: "{{body}}\n",
    cta_label: "Open aidr.today",
    cta_url: "https://aidr.today",
  },
  {
    id: "announcement",
    name: "App announcement",
    description:
      "Launch of an app or feature: intro, screenshot strip, bullets, store badge and a button. Images must be PNG or JPEG over https. First used for the iPhone app (docs/marketing/ios-launch-email.md).",
    subject: "{{subject}}",
    preheader: "{{preheader}}",
    body_md:
      "{{intro}}\n\n![{{image_alt}}]({{image_url}})\n\n{{bullets}}\n\n{{note}}\n\n[![{{badge_alt}}]({{badge_url}})]({{store_url}}){w=150}\n",
    cta_label: "{{cta_label}}",
    cta_url: "{{store_url}}",
  },
];

export function templateById(id: string): EmailTemplate | undefined {
  return BUILTIN_TEMPLATES.find((t) => t.id === id);
}

const PLACEHOLDER = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function applyPlaceholders(
  template: string,
  vars: Record<string, string>
): string {
  return template.replace(PLACEHOLDER, (_match, key: string) => {
    return vars[key] ?? "";
  });
}

export function applyTemplate(
  template: EmailTemplate,
  vars: Record<string, string>
): Pick<
  EmailTemplate,
  "subject" | "preheader" | "body_md" | "cta_label" | "cta_url"
> {
  return {
    subject: applyPlaceholders(template.subject, vars).trim(),
    preheader: applyPlaceholders(template.preheader, vars).trim(),
    body_md: applyPlaceholders(template.body_md, vars),
    cta_label: applyPlaceholders(template.cta_label, vars).trim(),
    cta_url: applyPlaceholders(template.cta_url, vars).trim(),
  };
}
