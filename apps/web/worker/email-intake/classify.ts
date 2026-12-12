export interface InboundFields {
  subject: string;
  ownText: string;
  links: string[];
  forwardedLinks: string[];
  isForward: boolean;
  isReply: boolean;
  storyRef: string | null;
  storyLang: "vi" | "en" | null;
}

type EmailIntent =
  | { kind: "submission"; url: string; title: string; note: string }
  | {
      kind: "suggestion";
      field: "title" | "summary" | "auto";
      text: string;
    }
  | { kind: "comment"; text: string };

const MAX_LINK_NOTE_CHARS = 280;

export function cleanSubject(subject: string): string {
  let out = subject.replace(/\[aidr:[^\]]*\]/gi, "");
  for (let i = 0; i < 5; i++) {
    const next = out.replace(
      /^\s*(re|fwd?|tr|wg|aw|rv|sv|chuyển tiếp)\s*:\s*/i,
      ""
    );
    if (next === out) break;
    out = next;
  }
  return out.trim();
}

function parseFieldEdit(
  text: string
): { field: "title" | "summary"; text: string } | null {
  const match = text.match(
    /^\s*(title|summary|tiêu đề|tóm tắt)\s*:\s*([\s\S]+)$/i
  );
  if (!match) return null;
  const value = match[2].trim();
  if (!value) return null;
  const label = match[1].toLowerCase();
  return {
    field: label === "title" || label === "tiêu đề" ? "title" : "summary",
    text: value,
  };
}

function withoutLinks(text: string): string {
  return text.replace(/https?:\/\/\S+/g, "").trim();
}

export function classifyInbound(fields: InboundFields): EmailIntent {
  const own = fields.ownText.trim();

  if (fields.storyRef && own) {
    const edit = parseFieldEdit(own);
    return edit
      ? { kind: "suggestion", field: edit.field, text: edit.text }
      : { kind: "suggestion", field: "auto", text: own };
  }

  if (!fields.storyRef && fields.isForward) {
    const links =
      fields.links.length > 0 ? fields.links : fields.forwardedLinks;
    if (links.length === 1) {
      return {
        kind: "submission",
        url: links[0],
        title: cleanSubject(fields.subject),
        note: own,
      };
    }
  }

  if (!fields.storyRef && !fields.isForward && !fields.isReply) {
    const note = withoutLinks(own);
    if (fields.links.length === 1 && note.length <= MAX_LINK_NOTE_CHARS) {
      return {
        kind: "submission",
        url: fields.links[0],
        title: cleanSubject(fields.subject),
        note,
      };
    }
  }

  return {
    kind: "comment",
    text: own || fields.forwardedLinks.join("\n"),
  };
}
