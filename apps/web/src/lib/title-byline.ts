/**
 * Aggregator titles often end in the publisher, "(Bloomberg)" or
 * "(Alexander Weber/Bloomberg)". Search results do not need it. Only a final
 * parenthesis that names a known publisher, or the host of one of the
 * story's own links, is removed; "(2026)" or "(beta)" stay.
 */
const PUBLISHERS = [
  "ap",
  "ars technica",
  "axios",
  "barrons",
  "bbc",
  "bloomberg",
  "business insider",
  "cnbc",
  "cnet",
  "cnn",
  "decrypt",
  "engadget",
  "fast company",
  "financial times",
  "forbes",
  "fortune",
  "gizmodo",
  "mashable",
  "marketwatch",
  "nikkei",
  "politico",
  "reuters",
  "semafor",
  "techcrunch",
  "the atlantic",
  "the economist",
  "the guardian",
  "the information",
  "the verge",
  "toms hardware",
  "venturebeat",
  "wall street journal",
  "washington post",
  "wired",
  "wsj",
  "yahoo finance",
  "zdnet",
];

const norm = (value: string): string =>
  value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

const TRAILING_PAREN = /\s*[([]([^()[\]]{1,60})[)\]]\s*$/;

/** `hosts` are bare publisher hosts, such as `bloomberg.com`. */
export function stripPublisherByline(
  title: string,
  hosts: readonly string[] = []
): string {
  const match = TRAILING_PAREN.exec(title);
  if (!match || match.index === 0) return title;
  const known = new Set([
    ...PUBLISHERS.map(norm),
    ...hosts.flatMap((host) => {
      const label = host.replace(/^www\./, "").split(".")[0] ?? "";
      return label ? [norm(label)] : [];
    }),
  ]);
  const inner = match[1];
  const names = inner.includes("/") ? [inner.split("/").pop() ?? ""] : [inner];
  const publisher = names.some((name) => {
    const n = norm(name);
    return n !== "" && (known.has(n) || known.has(n.replace(/^the/, "")));
  });
  return publisher ? title.slice(0, match.index).trimEnd() : title;
}
