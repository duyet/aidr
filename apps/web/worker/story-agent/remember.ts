/**
 * "Remember that I work on robotics" is the only way a note is saved. It is
 * read from the reader's own message by this code, never proposed by the
 * model, so a story or a web page cannot write to a reader's memory.
 */
const EN =
  /^\s*(?:please\s+)?remember(?:\s+that\s+|\s*:\s*|\s+(?=(?:i|i['’]m|my|me|we|our)\b))/i;
const VI =
  /^\s*(?:(?:xin|hãy|làm ơn|vui lòng)\s+)?(?:ghi\s+nhớ|nhớ)(?:\s+giúp\s+(?:tôi|mình|em|anh))?(?:\s+(?:rằng|là)\s+|\s*:\s*|\s+(?=(?:tôi|mình|em|anh|chúng tôi)\s))/i;

export const NOTE_MAX_CHARS = 200;

export interface Remembered {
  note: string;
  /** What is left to answer after the note; empty when that was all. */
  rest: string;
}

export function readRemember(question: string): Remembered | null {
  const text = question.normalize("NFC");
  const match = EN.exec(text) ?? VI.exec(text);
  if (!match) return null;
  const body = text.slice(match[0].length).trim();
  // The note is the first sentence. A dot inside "gpt-5.6" does not end it.
  const end = /[.!\n](?=\s|$)/.exec(body);
  const note = (end ? body.slice(0, end.index) : body)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NOTE_MAX_CHARS);
  if (!note) return null;
  return { note, rest: end ? body.slice(end.index + 1).trim() : "" };
}
