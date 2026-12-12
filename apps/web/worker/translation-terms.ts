import { sentenceEnds } from "./sentences.js";

export const KEEP_ENGLISH_TERMS = [
  "fine-tun",
  "agent",
  "agentic",
  "multi-agent",
  "benchmark",
  "token",
  "open-weight",
  "decision model",
  "reasoning model",
  "foundation model",
  "world model",
  "context window",
  "guardrail",
  "jailbreak",
  "harness",
  "hyperscaler",
  "rollout",
  "exploit",
  "kill switch",
  "red-team",
  "sandbox",
  "frontier model",
  "prompt",
  "chatbot",
  "swarm",
  "embedding",
  "model famil",
  "inference engine",
  "AI lab",
  "frontier lab",
] as const;

type KeepTerm = (typeof KEEP_ENGLISH_TERMS)[number];

const MODEL_FAMILY_RE =
  /(?<![\p{L}\p{N}])(?:model[- ]?famil(?:y|ies)|famil(?:y|ies) of (?:[\p{L}\p{N}-]+ ){0,4}models?)(?![\p{L}\p{N}])/iu;

export function mentionsModelFamily(text: string): boolean {
  return MODEL_FAMILY_RE.test(text);
}

export function keepTermLabel(term: string): string {
  if (term === "fine-tun") return "fine-tune";
  if (term === "red-team") return "red-teaming";
  if (term === "model famil") return "model family";
  return term;
}

const WHOLE_WORD_TERMS = new Set<string>([
  "harness",
  "exploit",
  "AI lab",
  "frontier lab",
]);

export const KEEP_ENGLISH_PROSE =
  "fine-tune, benchmark, agent, agentic, token, open-weights, decision model, reasoning model, foundation model, world model, reinforcement learning (or RL), context window, guardrail, jailbreak, harness, hyperscaler, rollout, exploit, kill switch, red-teaming, sandbox, frontier model, MoE, prompt, chatbot, embedding, LLM, GPU, AI, swarm, multi-agent, model family, inference engine, AI lab, frontier lab";

const TRANSLATABLE_NAMES = new Set(
  [
    "us",
    "usa",
    "uk",
    "u.s",
    "america",
    "american",
    "americans",
    "china",
    "chinese",
    "japan",
    "japanese",
    "korea",
    "korean",
    "south",
    "north",
    "india",
    "indian",
    "germany",
    "german",
    "france",
    "french",
    "britain",
    "british",
    "england",
    "english",
    "europe",
    "european",
    "russia",
    "russian",
    "taiwan",
    "taiwanese",
    "vietnam",
    "vietnamese",
    "australia",
    "australian",
    "canada",
    "canadian",
    "italy",
    "spain",
    "brazil",
    "mexico",
    "israel",
    "iran",
    "ukraine",
    "singapore",
    "thailand",
    "indonesia",
    "africa",
    "asia",
    "senate",
    "congress",
    "house",
    "white",
    "pentagon",
    "federal",
    "commission",
    "department",
    "ministry",
    "government",
    "president",
    "ceo",
    "cfo",
    "coo",
    "cto",
    "wall",
    "street",
    "january",
    "february",
    "march",
    "april",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
    "jan",
    "feb",
    "mar",
    "apr",
    "jun",
    "jul",
    "aug",
    "sep",
    "sept",
    "oct",
    "nov",
    "dec",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
    "the",
    "a",
    "an",
    "this",
    "that",
    "these",
    "those",
    "it",
    "its",
    "i",
    "we",
    "you",
    "they",
    "he",
    "she",
    "in",
    "on",
    "at",
    "for",
    "from",
    "with",
    "by",
    "of",
    "to",
    "and",
    "or",
    "but",
    "if",
    "when",
    "what",
    "whatever",
    "why",
    "how",
    "who",
    "new",
    "learn",
    "see",
    "read",
    "our",
    "after",
    "before",
    "as",
    "is",
    "are",
    "not",
    "no",
    "back",
    "live",
    "feed",
    "stories",
    "day",
    "program",
    "programme",
    "grant",
  ].map((w) => w.toLowerCase())
);

function foldTerm(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9.-]/g, "");
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasWord(text: string, word: string, stem: boolean): boolean {
  const tail = stem ? "[\\p{L}-]*" : "(?:s|es|'s|’s)?";
  const body = stem
    ? word.split(/[- ]/).map(escapeRegex).join("[- ]?")
    : escapeRegex(word);
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${body}${tail}(?![\\p{L}\\p{N}])`,
    "iu"
  ).test(text);
}

export const NON_AI_AGENT_RE =
  /\b(?:federal|fbi|secret|special|border|customs|immigration|free|travel|real[- ]estate|sports)\s+agents?\b/gi;

export const NON_AI_LAB_RE =
  /\b(?:wet|research|university|national|government|federal|biology|chemistry|physics|robotics|medical|clinical|hospital|campus|school|crime|testing)\s+labs?\b/i;

const ORDINARY_SENSE: Partial<Record<KeepTerm, RegExp>> = {
  agent: NON_AI_AGENT_RE,
  exploit:
    /\b(?:[Tt]o|can|could|may|might|will|would|should|must|that|which|who|[Ww]e|[Tt]hey)\s+[Ee]xploit(?:s|ed|ing)?\b|\b[Ee]xploits?(?=[ \t]+(?:the|a|an|this|that|these|those|its|their|his|her|our|your|any|such|vulnerabilit\w*|weakness\w*|flaws?|bugs?|loopholes?)\b)/g,
  embedding:
    /\b(?:is|are|was|were|be|been|[Bb]y|[Aa]fter|[Bb]efore|[Ww]hile|[Ww]ithout)\s+embedding\b|\b[Ee]mbedding(?=[ \t]+(?:the|a|an|its|their|numerous|several|it|them)\b)/g,
  prompt:
    /\b[Pp]rompted\b|(?:,|\b(?:is|are|was|were|be|been|has|have|had|which|that|who))\s+[Pp]rompting\b/g,
};

const WORD_RE = /[A-Za-z][A-Za-z0-9]*(?:[.'’-][A-Za-z0-9]+)*/g;

function isStrongName(word: string): boolean {
  return (
    /^[A-Z][A-Z0-9]+(?:[.-][A-Z0-9]+)*s?$/.test(word) ||
    /^[A-Za-z][a-z0-9]*[A-Z][A-Za-z0-9]*$/.test(word) ||
    (/\d/.test(word) && /[A-Za-z]/.test(word))
  );
}

function isTitleCase(title: string): boolean {
  const words = title.match(/[A-Za-z][A-Za-z'’-]{3,}/g) ?? [];
  if (words.length < 4) return false;
  const caps = words.filter((w) => /^[A-Z]/.test(w)).length;
  return caps / words.length >= 0.6;
}

function midSentenceCapitals(text: string): Set<string> {
  const out = new Set<string>();
  for (const sentence of text.split(/(?<=[.!?:;·•—–])\s+|\n+/)) {
    const words = sentence.match(WORD_RE) ?? [];
    words.slice(1).forEach((w) => {
      if (/^[A-Z]/.test(w)) out.add(w);
    });
  }
  return out;
}

const RUN_CONNECTORS = new Set(["of", "on", "and", "for", "the", "de"]);

const INSTITUTION_WORDS = new Set([
  "church",
  "catholic",
  "homeland",
  "security",
  "justice",
  "force",
  "council",
  "court",
  "agency",
  "university",
  "institute",
  "foundation",
  "army",
  "navy",
  "police",
  "union",
  "party",
  "office",
  "bureau",
  "committee",
  "parliament",
  "ministry",
  "department",
  "treasury",
]);

function shortCapitalRuns(text: string): string[] {
  const out: string[] = [];
  for (const sentence of text.split(/(?<=[.!?:;·•—–])\s+|\n+/)) {
    const words = sentence.match(WORD_RE) ?? [];
    let run: string[] = [];
    const flush = () => {
      const caps = run.filter((w) => /^[A-Z]/.test(w));
      if (
        caps.length <= 2 &&
        caps.length === run.length &&
        !caps.some((w) => INSTITUTION_WORDS.has(w.toLowerCase()))
      ) {
        out.push(...caps);
      }
      run = [];
    };
    words.forEach((w, i) => {
      if (i > 0 && /^[A-Z]/.test(w)) run.push(w);
      else if (
        run.length > 0 &&
        RUN_CONNECTORS.has(w) &&
        /^[A-Z]/.test(words[i + 1] ?? "")
      )
        run.push(w);
      else flush();
    });
    flush();
  }
  return out;
}

function nameCandidates(title: string, summary: string): string[] {
  const names = new Set<string>();
  for (const w of `${title}\n${summary}`.match(WORD_RE) ?? []) {
    if (isStrongName(w)) names.add(w);
  }
  for (const m of `${title}\n${summary}`.matchAll(
    /\b[A-Z][A-Za-z0-9]+ [A-Z]\b(?![.'’-]?\w|\.)/g
  )) {
    names.add(m[0]);
  }
  for (const w of shortCapitalRuns(summary)) names.add(w);
  const summaryCaps = new Set(
    [...midSentenceCapitals(summary)].map((w) => w.toLowerCase())
  );
  const titleCaps = isTitleCase(title)
    ? new Set<string>()
    : midSentenceCapitals(title);
  for (const w of title.match(WORD_RE) ?? []) {
    if (
      titleCaps.has(w) ||
      (/^[A-Z]/.test(w) && summaryCaps.has(w.toLowerCase()))
    ) {
      names.add(w);
    }
  }
  const base = new Set([...names].map((w) => w.replace(/['’]s$/, "")));
  for (const w of base) {
    if (/[A-Z]s$/.test(w) && base.has(w.slice(0, -1))) base.delete(w);
  }
  return [...base].filter((w) => {
    const folded = foldTerm(w);
    return (
      folded.length >= 2 &&
      !TRANSLATABLE_NAMES.has(folded) &&
      !TRANSLATABLE_NAMES.has(folded.replace(/s$/, ""))
    );
  });
}

const CHROME_ANYWHERE = [
  "[←‹«]?\\s*Back to (?:the )?live feed",
  "[←‹«]\\s*Back to (?:the |all )?(?:stories|news|articles|home|homepage)",
  "\\d+\\s+stor(?:y|ies)\\s+across\\s+\\d+\\s+days?",
  "Skip to (?:main )?content",
  "View the full context on [A-Z][\\w.]*(?: [A-Z][\\w.]*){0,2}\\.?",
  "Xem [^.]{0,40}? trên Techmeme\\.?",
];

const CHROME_SEPARATOR = "\\s*[·•|:—–-]?\\s*";

const LEADING_CHROME_RE = new RegExp(
  `^\\s*(?:${[
    "[←‹«<]?\\s*Back to (?:the )?(?:[\\w-]+ ){0,2}(?:feed|news|stories|articles|home|homepage|list|index|top)\\b",
    ...CHROME_ANYWHERE,
    "\\d+\\s*min(?:ute)?s?\\s+read",
  ].join("|")})${CHROME_SEPARATOR}`,
  "i"
);

const EMBEDDED_CHROME_RE = new RegExp(
  `(?:${CHROME_ANYWHERE.join("|")})${CHROME_SEPARATOR}`,
  "gi"
);

export function hasSourceChrome(text: string): boolean {
  return (
    LEADING_CHROME_RE.test(text) ||
    new RegExp(EMBEDDED_CHROME_RE.source, "i").test(text)
  );
}

export function stripEmbeddedChrome(text: string): string {
  return stripTrailingAttribution(
    stripSourceBoilerplate(text)
      .replace(EMBEDDED_CHROME_RE, " ")
      .replace(/\s{2,}/g, " ")
      .trim()
  );
}

function stripLeadingChrome(text: string): string {
  let out = text;
  for (let next = out.replace(LEADING_CHROME_RE, ""); next !== out; ) {
    out = next;
    next = out.replace(LEADING_CHROME_RE, "");
  }
  return out;
}

const FOOTER_START = String.raw`(?<!\S)`;
const FOOTER_OUTLET = String.raw`(?:(?!\.\s)[^\n"“”]){1,60}?\s*\.?$`;
const FEED_FOOTERS: readonly RegExp[] = [
  new RegExp(
    String.raw`\s*${FOOTER_START}The post (?:(?!\bThe post ).)+? appeared first on ${FOOTER_OUTLET}`,
    "s"
  ),
  new RegExp(
    String.raw`\s*${FOOTER_START}The article (?:(?!\bThe article ).)+? appeared first on ${FOOTER_OUTLET}`,
    "s"
  ),
];

function stripFeedFooter(text: string): string {
  const trimmed = text.trimEnd();
  for (const footer of FEED_FOOTERS) {
    const next = trimmed.replace(footer, "");
    if (next !== trimmed) return next;
  }
  return text;
}

const ATTRIBUTION_WORD = String.raw`[@\p{Lu}\p{N}][\p{L}\p{N}_.'’&@-]*`;
const ATTRIBUTION_NAME_RE = new RegExp(
  String.raw`^${ATTRIBUTION_WORD}(?:\s+(?:${ATTRIBUTION_WORD}|and|of|the|và|&)){0,6}$`,
  "u"
);
const AUTHOR_RE = new RegExp(
  String.raw`^${ATTRIBUTION_WORD}(?:\s+${ATTRIBUTION_WORD}){0,5}$`,
  "u"
);
const HANDLE_RE = /^@[\p{L}\p{N}_.@-]+$/u;

const NAME_WORD = String.raw`(?:\p{Lu}(?:[\p{Ll}'’][\p{L}'’-]*|\.)|[JS]r\.)`;
const REPORTER_NAME_RE = new RegExp(
  String.raw`^${NAME_WORD}(?:\s+${NAME_WORD}){1,3}$`,
  "u"
);
const VIETNAMESE_LETTER_RE = /[ăĂđĐĩĨũŨơƠưƯẠ-ỹ]/u;
const VIETNAMESE_SYLLABLE_RE =
  /^(?:ngh|ch|gh|gi|kh|ng|nh|ph|qu|th|tr|[bcdghklmnprstvx])?(?:ieu|oai|oay|oeo|uay|uoi|uou|uya|uyu|yeu|ai|ao|au|ay|eo|eu|ia|iu|oi|ui|uu|y|(?:uye|ie|oa|oe|ua|ue|uo|uy|ye|[aeiou])(?:ch|ng|nh|[cmnpt])?)$/;
function isVietnameseName(name: string): boolean {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/\s+/)
    .every((word) => VIETNAMESE_SYLLABLE_RE.test(word));
}
const words = (...lines: string[]): ReadonlySet<string> =>
  new Set(lines.join(" ").split(" "));
const TITLE_WORDS = words(
  "Mr. Mrs. Ms. Dr. Prof. Mr Mrs Ms Dr Prof Sir Dame Lord Lady Ông Bà Ngài",
  "President Chairman Chairwoman Chair Chief Founder Cofounder Co-founder",
  "Director Minister Secretary Senator Sen. Rep. Governor Gov. Mayor",
  "Judge Justice King Queen Prince Princess Pope General Gen. Professor",
  "Spokesperson Spokesman Spokeswoman Commissioner Chancellor Ambassador",
  "Deputy"
);
const NON_NAME_WORDS = words(
  "Ministry Department Bureau Agency Commission Council Congress Senate",
  "Parliament Government Committee University Institute Federal National",
  "Monday Tuesday Wednesday Thursday Friday Saturday Sunday Week Weekend",
  "Month Year Quarter Today Tonight Tomorrow Yesterday Morning Afternoon",
  "Evening Night Christmas Easter Thanksgiving Tháng Ngày Quý",
  "Mid Early Late Next Last This End"
);

function isReporterName(name: string): boolean {
  if (
    !REPORTER_NAME_RE.test(name) ||
    VIETNAMESE_LETTER_RE.test(name) ||
    isVietnameseName(name)
  ) {
    return false;
  }
  const parts = name.split(/\s+/);
  return parts.every(
    (word, i) =>
      !NON_NAME_WORDS.has(word) &&
      !(i < parts.length - 1 && TITLE_WORDS.has(word))
  );
}

function isOwnHandle(author: string, sources: string): boolean {
  return (
    /^\p{Lu}[\p{L}\p{N}]*$/u.test(author) &&
    !NON_NAME_WORDS.has(author) &&
    HANDLE_RE.test(sources) &&
    sources.toLowerCase().startsWith(`@${author.toLowerCase()}`)
  );
}

const KNOWN_OUTLETS: ReadonlySet<string> = new Set([
  "AP",
  "Axios",
  "BBC",
  "Bloomberg",
  "Bloomberg Law",
  "Business Insider",
  "CBS News",
  "CNBC",
  "CNN",
  "Cointelegraph",
  "Command Line",
  "Daring Fireball",
  "Engadget",
  "Euronews",
  "Fierce Healthcare",
  "Financial Times",
  "Forbes",
  "Fortune",
  "GeekWire",
  "Krebs on Security",
  "MacRumors",
  "MarkTechPost",
  "NBC News",
  "New York Times",
  "Nikkei Asia",
  "Politico",
  "Reuters",
  "Semafor",
  "SemiAnalysis",
  "Shtetl-Optimized",
  "SiliconANGLE",
  "TechCrunch",
  "Techmeme",
  "The Decoder",
  "The Information",
  "The New York Times",
  "The Verge",
  "The Wall Street Journal",
  "The Washington Post",
  "Time",
  "VentureBeat",
  "VnExpress",
  "Wall Street Journal",
  "Washington Post",
  "Wired",
  "ZDNET",
]);

const OUTLET_DOMAINS: ReadonlySet<string> = new Set([
  "apnews.com",
  "asia.nikkei.com",
  "axios.com",
  "bbc.co.uk",
  "bbc.com",
  "bloomberg.com",
  "bloomberglaw.com",
  "businessinsider.com",
  "cbsnews.com",
  "cnbc.com",
  "cnn.com",
  "cointelegraph.com",
  "daringfireball.net",
  "engadget.com",
  "euronews.com",
  "fiercehealthcare.com",
  "forbes.com",
  "fortune.com",
  "ft.com",
  "geekwire.com",
  "krebsonsecurity.com",
  "macrumors.com",
  "marktechpost.com",
  "nbcnews.com",
  "nytimes.com",
  "politico.com",
  "reuters.com",
  "semafor.com",
  "semianalysis.com",
  "siliconangle.com",
  "techcrunch.com",
  "techmeme.com",
  "the-decoder.com",
  "theinformation.com",
  "theverge.com",
  "time.com",
  "venturebeat.com",
  "vnexpress.net",
  "washingtonpost.com",
  "wired.com",
  "wsj.com",
  "zdnet.com",
]);

function isOutletDomain(name: string): boolean {
  return OUTLET_DOMAINS.has(name.toLowerCase().replace(/^www\./, ""));
}

function isSource(name: string): boolean {
  return (
    KNOWN_OUTLETS.has(name) || HANDLE_RE.test(name) || isOutletDomain(name)
  );
}

function isSourceList(name: string): boolean {
  return name.split(/\s*\/\s*|\s+(?:và|and|&)\s+/u).every(isSource);
}

function isByline(
  name: string,
  joiners = true,
  author: (name: string) => boolean = isReporterName,
  outlets: (name: string) => boolean = isSourceList
): boolean {
  const joiner = joiners
    ? String.raw`(?:\s*\/\s*|\s+(?:từ|trên|thuộc)\s+)`
    : String.raw`\s*\/\s*`;
  const match = new RegExp(`^(.+?)${joiner}(.+)$`, "u").exec(name);
  return (
    match !== null &&
    (author(match[1]) ||
      isSource(match[1]) ||
      isOwnHandle(match[1], match[2])) &&
    outlets(match[2])
  );
}

const ENGLISH_PLACES: ReadonlySet<string> = new Set([
  "Australia",
  "Brazil",
  "Canada",
  "China",
  "France",
  "Germany",
  "India",
  "Israel",
  "Italy",
  "Japan",
  "Korea",
  "Norway",
  "Russia",
  "Singapore",
  "South Korea",
  "Spain",
  "Taiwan",
  "Thailand",
  "Ukraine",
  "United Kingdom",
  "United States",
  "Vietnam",
]);

function isPlaceName(name: string): boolean {
  return (
    ENGLISH_PLACES.has(name) ||
    VIETNAMESE_LETTER_RE.test(name) ||
    isVietnameseName(name)
  );
}

const ATTRIBUTION_LEADS: readonly {
  lead: string;
  bare: (name: string) => boolean;
  joiners?: boolean;
  author?: (name: string) => boolean;
  outlets?: (name: string) => boolean;
}[] = [
  {
    lead: String.raw`(?:(?:[Tt]in|[Bb]ài)\s+)?[Tt]ừ|[Bb]ài viết (?:của|từ)|[Nn]guồn(?:\s+tin)?\s*:?|[Ff]rom|[Vv]ia|[Ss]ource\s*:?`,
    bare: (name) =>
      isSourceList(name) ||
      (ATTRIBUTION_NAME_RE.test(name) && !isPlaceName(name)),
  },
  { lead: "[Tt]heo|[Tt]hông tin từ", bare: isSourceList },
  {
    lead: "[Bb]y",
    bare: (name) => KNOWN_OUTLETS.has(name),
    outlets: (name) =>
      isSourceList(name) ||
      (ATTRIBUTION_NAME_RE.test(name) && !isPlaceName(name)),
  },
  {
    lead: "[Bb]ởi",
    bare: (name) => HANDLE_RE.test(name) || isOutletDomain(name),
    joiners: false,
  },
  {
    lead: "[Tt]ác giả",
    bare: () => false,
    author: (name) => AUTHOR_RE.test(name),
  },
];

const ATTRIBUTION_SENTENCES = ATTRIBUTION_LEADS.map(
  ({ lead, bare, joiners, author, outlets }) => ({
    pattern: new RegExp(
      String.raw`^\(?\s*(?:${lead})\s+(.+?)\s*[.!]?\s*\)?\.?$`,
      "u"
    ),
    bare,
    joiners,
    author,
    outlets,
  })
);

function isAttributionSentence(sentence: string): boolean {
  return ATTRIBUTION_SENTENCES.some(
    ({ pattern, bare, joiners, author, outlets }) => {
      const name = pattern.exec(sentence)?.[1];
      return (
        name !== undefined &&
        (bare(name) || isByline(name, joiners, author, outlets))
      );
    }
  );
}

const CREDIT_NAME = String.raw`${ATTRIBUTION_WORD}(?:\s+(?:${ATTRIBUTION_WORD}|and|of|the|&)){0,5}`;
const LEADING_CREDIT_RE = new RegExp(
  String.raw`^\s*(${CREDIT_NAME})(?:\s*\/\s*(${CREDIT_NAME}))?\s+:\s+(?=\S)`,
  "u"
);

function stripLeadingCredit(text: string): string {
  const match = LEADING_CREDIT_RE.exec(text);
  if (!match) return text;
  const rest = text.slice(match[0].length);
  const [, first, outlet] = match;
  const credited = outlet
    ? isReporterName(first) || isSource(first)
    : rest.includes(" — ");
  return credited ? rest : text;
}

const CONTEXT_LINK_SENTENCE_RE =
  /^(?:View the full context on|Xem [^.]{0,40}? trên) Techmeme\.?$/;

export function stripTrailingAttribution(text: string): string {
  const original = text.trimEnd();
  let out = original;
  for (;;) {
    const start = sentenceEnds(out).findLast((end) => end < out.length) ?? 0;
    const last = out.slice(start).trim();
    if (!isAttributionSentence(last) && !CONTEXT_LINK_SENTENCE_RE.test(last)) {
      return out === original ? text : out;
    }
    out = out.slice(0, start).trimEnd();
  }
}

export function stripSourceBoilerplate(text: string): string {
  return stripTrailingAttribution(
    stripFeedFooter(stripLeadingCredit(stripLeadingChrome(text)))
      .replace(/^\s*arXiv:\S+\s+Announce Type:\s*\S+\s+Abstract:\s*/i, "")
      .replace(/^\s*See what[’']s happening and join the conversation\s*$/i, "")
  );
}

interface ProtectedTerms {
  names: string[];
  jargon: string[];
}

export function extractProtectedTerms(source: {
  title: string;
  summary: string;
}): ProtectedTerms {
  const summary = stripSourceBoilerplate(source.summary);
  const text = `${source.title}\n${summary}`;
  const jargon = KEEP_ENGLISH_TERMS.filter((term) => {
    if (term === "model famil") return mentionsModelFamily(text);
    const ordinary = ORDINARY_SENSE[term];
    return hasWord(
      ordinary ? text.replace(ordinary, "") : text,
      term,
      !WHOLE_WORD_TERMS.has(term)
    );
  });
  return {
    names: nameCandidates(source.title, summary),
    jargon: [...jargon],
  };
}

function hasName(candidate: string, name: string): boolean {
  const folded = foldTerm(name).replace(/(?<=..)s$/, "");
  if (!folded) return true;
  const words = (
    candidate.match(/[\p{L}\p{N}]+(?:[.'’-][\p{L}\p{N}]+)*/gu) ?? []
  ).map((w) => foldTerm(w));
  const joined = ` ${words.join(" ")} `;
  if (
    words.some(
      (w) => w === folded || (folded.length >= 4 && w.startsWith(folded))
    )
  )
    return true;
  return joined.replace(/\s+/g, "").includes(folded) && folded.length >= 4;
}

function coreOfCompound(term: string): string {
  if (!term.includes("-")) return term;
  const parts = term.split("-");
  const named = parts.filter((p) => /[A-Z0-9]/.test(p));
  if (named.length > 0 && named.length < parts.length) return named.join("-");
  return term === "multi-agent" ? "agent" : term;
}

function keepsTerm(text: string, term: string): boolean {
  if (hasWord(text, coreOfCompound(term), !WHOLE_WORD_TERMS.has(term))) {
    return true;
  }
  const modifier = /^(.+) model$/.exec(term)?.[1];
  if (modifier !== undefined) return hasWord(text, `mô hình ${modifier}`, true);
  const lab = /^(AI|frontier) lab$/.exec(term)?.[1];
  return lab !== undefined && hasWord(text, `lab ${lab}`, false);
}

export function missingProtectedTerms(
  source: { title: string; summary: string },
  candidate: { title: string; summary: string }
): ProtectedTerms {
  const terms = extractProtectedTerms(source);
  const text = `${candidate.title}\n${candidate.summary}`;
  return {
    names: terms.names.filter((name) => !hasName(text, coreOfCompound(name))),
    jargon: terms.jargon.filter((term) => !keepsTerm(text, term)),
  };
}

export function keepVerbatimList(source: {
  title: string;
  summary: string;
}): string[] {
  const terms = extractProtectedTerms(source);
  return [...terms.names, ...terms.jargon.map(keepTermLabel)];
}
