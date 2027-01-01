import {
  bulletLengthIssues,
  bylineIssues,
  headlineLengthIssues,
  repeatIssues,
  summarySizeIssues,
  VI_SUMMARY_MAX_CHARS,
  VI_TITLE_MAX_CHARS,
  viEnRatioIssues,
} from "./summary-budget.js";
import { looksVietnamese } from "./tldr-lang.js";
import {
  type KnowledgeRule,
  knowledgeViolations,
} from "./translation-knowledge.js";
import type { TranslationText } from "./translation-review.js";
import {
  keepTermLabel,
  mentionsModelFamily,
  missingProtectedTerms,
  NON_AI_LAB_RE,
} from "./translation-terms.js";
import { VI_COMPOUNDS, VI_STANDALONE } from "./vi-compounds.js";
import { garbledWords } from "./vi-syllable.js";

const MIN_ECHO_SOURCE_WORDS = 6;

function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => /\p{L}/u.test(word)).length;
}

const ENGLISH_FUNCTION_WORDS = new Set(
  (
    "a an the and or but nor so yet of to in on at by for with from into onto over under about after before " +
    "between through during without within against toward towards than as via up out off " +
    "is are was were be been being has have had do does did will would can could may might must shall should " +
    "it its they their them we our us you your he his him she her i my me this that these those " +
    "who whom whose which what when where why how while if because not no"
  ).split(" ")
);
const MIN_ECHO_TITLE_FUNCTION_WORDS = 2;

const normalizedTitle = (title: string) =>
  title.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

function isEnglishTitleEcho(sourceTitle: string, viTitle: string): boolean {
  if (
    !viTitle.trim() ||
    normalizedTitle(viTitle) !== normalizedTitle(sourceTitle)
  )
    return false;
  const words = sourceTitle.toLowerCase().match(/[a-z]+(?:['’][a-z]+)?/g) ?? [];
  return (
    words.filter((word) => ENGLISH_FUNCTION_WORDS.has(word)).length >=
    MIN_ECHO_TITLE_FUNCTION_WORDS
  );
}

function englishEchoIssues(
  source: TranslationText,
  candidate: TranslationText
): string[] {
  if (
    wordCount(source.summary) >= MIN_ECHO_SOURCE_WORDS &&
    candidate.summary.trim() &&
    !looksVietnamese(candidate.summary)
  ) {
    return [
      looksVietnamese(candidate.title)
        ? "the summary is still English; translate it into Vietnamese"
        : "the title and summary are still the English source; translate both into Vietnamese",
    ];
  }
  return isEnglishTitleEcho(source.title, candidate.title)
    ? [
        "the title is still the English headline; write it in Vietnamese and keep only names in English",
      ]
    : [];
}

function pairOf(source: TranslationText, candidate: TranslationText) {
  return {
    source,
    candidate,
    sourceLang: "en" as const,
    targetLang: "vi" as const,
    direction: "en-vi" as const,
  };
}

function avoidIssues(
  source: TranslationText,
  candidate: TranslationText,
  rules: KnowledgeRule[]
): string[] {
  return knowledgeViolations(pairOf(source, candidate), rules).map(
    (rule) =>
      `"${rule.source_term}" must not be rendered as ${rule.bad_vi
        .map((bad) => `"${bad}"`)
        .join(" or ")}${rule.vi_term ? `; use "${rule.vi_term}"` : ""}`
  );
}

interface Calque {
  term: string;
  inSource: (text: string) => boolean;
  licensedBy?: RegExp;
  bad: RegExp;
  rightVi?: RegExp;
  use: string;
}

const CALQUES: readonly Calque[] = [
  {
    term: "model family",
    inSource: mentionsModelFamily,
    bad: /(?<![\p{L}\p{M}])(?:gia đình(?:\s+[\p{L}\p{M}\p{N}-]+){0,2}?\s+(?:mô hình|model)|họ\s+(?:mô hình|model)(?!\s+(?:hóa|hoá)))(?![\p{L}\p{M}])/giu,
    use: "model family",
  },
  {
    term: "inference engine",
    inSource: (text) => /\binference engines?\b/i.test(text),
    bad: /(?<![\p{L}\p{M}])(?:khung|framework|công cụ|động cơ|cỗ máy|bộ máy)\s+suy\s+(?:diễn|luận)(?![\p{L}\p{M}])/giu,
    rightVi: /inference engine/iu,
    use: "inference engine",
  },
  {
    term: "embodied",
    inSource: (text) => /\bembodied\b/i.test(text),
    licensedBy: /\bcaus/i,
    bad: /nhân quả/giu,
    use: "trí tuệ hiện thân",
  },
  {
    term: "humanoid",
    inSource: (text) => /\bhumanoids?\b/i.test(text),
    licensedBy: /\b(?:humans?|humanity|humankind|mankind|people|persons?)\b/i,
    bad: /con người/giu,
    rightVi: /hình người|humanoid/iu,
    use: "robot hình người",
  },
  {
    term: "generality",
    inSource: (text) =>
      /\bgenerali(?:ty|ties|[sz](?:e|es|ed|ing|ation|ations))\b/i.test(text),
    licensedBy: /\b(?:vague\w*|generic\w*|too general|overly general)\b/i,
    bad: /chung chung/giu,
    use: "tính tổng quát",
  },
  {
    term: "multimodal",
    inSource: (text) => /\bmulti-?modal/i.test(text),
    licensedBy: /\b(?:divers\w*|variet\w*|various|varied|wide range)\b/i,
    bad: /đa dạng(?:\s+thức)?/giu,
    use: "đa phương thức",
  },
  {
    term: "reasoning",
    inSource: (text) => /\breasoning\b/i.test(text),
    licensedBy:
      /\b(?:argu\w*|theor\w*|legal|court|judges?|ruling|justif\w*)\b/i,
    bad: /lý luận|lập luận/giu,
    use: "suy luận",
  },
  {
    term: "generative",
    inSource: (text) => /\bgenerative\b/i.test(text),
    bad: /sinh tạo(?!\s+(?:ra|nên|thành|lập))/giu,
    use: "tạo sinh",
  },
  {
    term: "trajectories",
    inSource: (text) => /\btrajector(?:y|ies)\b/i.test(text),
    bad: /quỹ đường/giu,
    use: "quỹ đạo",
  },
  {
    term: "weights",
    inSource: (text) => /\bweights\b/i.test(text),
    licensedBy:
      /\b(?:weighs?|weighing|kg|kilograms?|lbs?|pounds|tons?|tonnes|heav\w*)\b/i,
    bad: /trọng lượng/giu,
    use: "trọng số",
  },
  {
    term: "local",
    inSource: (text) =>
      /\blocal\s+(?:AI|artificial|LLMs?|models?|inference|agent\w*|hardware|machines?|compute|devices?|workloads?)\b|\blocally\b/i.test(
        text
      ),
    licensedBy:
      /\blocal\s+(?:roads?|governments?|authorit\w*|officials?|communit\w*|news|elections?|police|residents?|businesses|media|councils?|courts?|markets?)\b/i,
    bad: /cục bản|địa phương/giu,
    use: "cục bộ",
  },
  {
    term: "frontier",
    inSource: (text) => /\bfrontier\b/i.test(text),
    licensedBy: /\b(?:pioneer\w*|vanguard|borders?)\b/i,
    bad: /tiên phong|biên giới/giu,
    use: "frontier",
  },
  {
    term: "active parameters",
    inSource: (text) => /\bactive[- ]param/i.test(text),
    bad: /tham số hoạt động/giu,
    use: "tham số kích hoạt",
  },
  {
    term: "autonomy",
    inSource: (text) => /\bautonomy\b/i.test(text),
    licensedBy: /\bautomat/i,
    bad: /tự động hóa|tự động hoá/giu,
    use: "quyền tự chủ",
  },
  {
    term: "AI lab",
    inSource: (text) => /\b(?:AI|frontier) labs?\b/i.test(text),
    licensedBy: NON_AI_LAB_RE,
    bad: /phòng thí nghiệm/giu,
    use: "AI lab",
  },
  {
    term: "pipeline",
    inSource: (text) => /\bpipelines?\b/i.test(text),
    licensedBy: /\b(?:oil|gas|water|fuel|crude|pipes?)\b/i,
    bad: /đường ống/giu,
    use: "pipeline",
  },
];

function calqueIssues(sourceText: string, viText: string): string[] {
  const vi = viText.normalize("NFC");
  const issues: string[] = [];
  for (const calque of CALQUES) {
    if (!calque.inSource(sourceText)) continue;
    if (calque.licensedBy?.test(sourceText)) continue;
    if (calque.rightVi?.test(vi)) continue;
    const found = [
      ...new Set([...vi.matchAll(calque.bad)].map((m) => m[0].toLowerCase())),
    ];
    if (found.length === 0) continue;
    issues.push(
      `"${calque.term}" must not be rendered as ${found
        .map((bad) => `"${bad}"`)
        .join(" or ")}; use "${calque.use}"`
    );
  }
  return issues;
}

const EN_MAGNITUDE_RE =
  /(\d+(?:[.,]\d+)?)\s*(trillion|billion|million|tn|bn|mn|[TBM])(?![\p{L}\p{N}])/giu;

function magnitudeOf(unit: string): "trillion" | "billion" | "million" {
  const u = unit.toLowerCase();
  if (u === "t" || u === "tn" || u === "trillion") return "trillion";
  if (u === "b" || u === "bn" || u === "billion") return "billion";
  return "million";
}

const VI_WORD: Record<"trillion" | "billion" | "million", string> = {
  trillion: "nghìn tỷ",
  billion: "tỷ",
  million: "triệu",
};

function viMagnitude(word: string): "trillion" | "billion" | "million" {
  const w = word.toLowerCase();
  if (w.includes("nghìn") || w.includes("ngàn")) return "trillion";
  return w === "tỷ" || w === "tỉ" ? "billion" : "million";
}

function magnitudeIssues(sourceText: string, viText: string): string[] {
  const issues: string[] = [];
  for (const match of sourceText.matchAll(EN_MAGNITUDE_RE)) {
    const [whole, digits, unit] = match;
    const at = match.index ?? 0;
    if (
      unit.length === 1 &&
      !/\$\s*$/.test(sourceText.slice(Math.max(0, at - 2), at)) &&
      !/^\s*(?:usd|dollars?)\b/i.test(sourceText.slice(at + whole.length))
    )
      continue;
    const expected = magnitudeOf(unit);
    const viDigits = digits.replace(".", ",");
    const viRe = new RegExp(
      `(?<![\\p{N}.,])(?:${escapeRegex(digits)}|${escapeRegex(viDigits)})\\s*(nghìn tỷ|ngàn tỷ|tỷ|tỉ|triệu)(?![\\p{L}\\p{M}])`,
      "giu"
    );
    for (const vi of viText.normalize("NFC").matchAll(viRe)) {
      if (viMagnitude(vi[1]) !== expected) {
        issues.push(
          `"${whole.trim()}" must be "${viDigits} ${VI_WORD[expected]}", not "${vi[0]}"`
        );
        break;
      }
    }
  }
  return issues;
}

interface VersionedName {
  text: string;
  name: string;
  version: string;
}

const VERSIONED_NAME_RE =
  /(?<![\p{L}\p{N}$€£.,-])([A-Z][A-Za-z]*)([ -]?)(\d+(?:\.\d+)*)([a-z]?)(?![\p{N}]|[.,]\p{N})/gu;
const AMOUNT_AFTER_RE =
  /^\s*-?(?:%|percent\b|(?:trillion|billion|million|thousand|tn|bn|mn|[TBMK])(?![\p{L}\p{N}]))/iu;

function versionedNames(text: string): VersionedName[] {
  const names: VersionedName[] = [];
  const nfc = text.normalize("NFC");
  for (const match of nfc.matchAll(VERSIONED_NAME_RE)) {
    const [whole, name, joint, digits, suffix] = match;
    if (suffix === "x") continue;
    const after = nfc.slice((match.index ?? 0) + whole.length);
    if (!suffix && AMOUNT_AFTER_RE.test(after)) continue;
    const letter = suffix === "s" ? "" : suffix;
    names.push({
      text: `${name}${joint}${digits}${letter}`,
      name: name.toLowerCase(),
      version: `${digits}${letter}`.toLowerCase(),
    });
  }
  return names;
}

const keyOf = (v: VersionedName) => `${v.name} ${v.version}`;

function hasVersionNumber(viText: string, version: string): boolean {
  const forms = /^\d+\.\d+$/.test(version)
    ? [version, version.replace(".", ",")]
    : [version];
  return new RegExp(
    `(?<![\\p{N}.,])(?:${forms.map(escapeRegex).join("|")})(?![\\p{N}]|[.,]\\p{N})`,
    "iu"
  ).test(viText.normalize("NFC"));
}

function versionIssues(
  source: TranslationText,
  candidate: TranslationText
): string[] {
  const inSource = new Set(
    versionedNames(`${source.title}\n${source.summary}`).map(keyOf)
  );
  const viText = `${candidate.title}\n${candidate.summary}`;
  const issues = new Set<string>();
  const fields: [string, string, boolean][] = [
    [source.title, candidate.title, true],
    [source.summary, candidate.summary, false],
  ];
  for (const [src, vi, isTitle] of fields) {
    const viNames = versionedNames(vi);
    const kept = new Set(viNames.map(keyOf));
    for (const want of versionedNames(src)) {
      if (kept.has(keyOf(want))) continue;
      const swap = viNames.find(
        (v) => v.name === want.name && !inSource.has(keyOf(v))
      );
      if (swap) {
        issues.add(
          `keep "${want.text}" as the source writes it, not "${swap.text}"`
        );
      } else if (
        isTitle &&
        want.version.includes(".") &&
        !hasVersionNumber(viText, want.version)
      ) {
        issues.add(
          `the title drops "${want.text}"; keep the name and its version`
        );
      }
    }
  }
  return [...issues];
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const GLOSS_RE = /[\p{L}\p{M}][\p{L}\p{M}\p{N}'’]*\s*\(([^)]*)\)/gu;

function isNumberYearOrPercent(text: string): boolean {
  return /^[+-]?(?:\d+(?:[.,]\d+)*)%?$/.test(text.replace(/\s/g, ""));
}

function glossInitials(text: string): string {
  let initials = "";
  for (const word of text.split(/\s+/)) {
    for (const part of word.split(/[-'’]/)) {
      const letter = part.match(/[A-Za-z]/);
      if (letter) initials += letter[0].toUpperCase();
    }
  }
  return initials;
}

function isEnglishGloss(before: string, inside: string): boolean {
  const text = inside.trim();
  if (!text || isNumberYearOrPercent(text)) return false;
  if (/\P{ASCII}/u.test(text)) return false;
  if (/^(?:i{1,3}|iv|vi{0,3}|ix|x)$/i.test(text)) return false;
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0;
  const significant = text.replace(/\s/g, "");
  if (letters < 2 || letters / significant.length < 0.8) return false;
  if (/^[a-z]+(?:[-'’][a-z]+)*$/.test(text)) return true;
  return /^[A-Z]{2,}$/.test(before) && glossInitials(text) === before;
}

function glossIssues(viText: string, sourceText: string): string[] {
  const issues: string[] = [];
  const source = sourceText.replace(/\s+/g, " ");
  for (const match of viText.normalize("NFC").matchAll(GLOSS_RE)) {
    const whole = match[0];
    const before = whole.slice(0, whole.lastIndexOf("(")).trim();
    if (!isEnglishGloss(before, match[1] ?? "")) continue;
    const snippet = whole.replace(/\s+/g, " ").trim();
    if (source.includes(snippet)) continue;
    issues.push(
      `"${snippet}" is a parenthetical English gloss; drop the gloss and keep one term`
    );
  }
  return issues;
}

const VI_REDUPLICATION = new Set([
  "từ",
  "người",
  "nhà",
  "ngày",
  "đâu",
  "nơi",
  "năm",
  "tháng",
  "đời",
  "mãi",
  "xa",
  "lâu",
  "dần",
]);

const SYLLABLE_RE = /[\p{L}\p{M}\p{N}]+/gu;

function isCompoundOverlap(
  before: string,
  word: string,
  after: string
): boolean {
  const left = VI_COMPOUNDS.has(`${before} ${word}`);
  const right = VI_COMPOUNDS.has(`${word} ${after}`);
  const alone = VI_STANDALONE.has(word);
  return (left || right) && (left || alone) && (right || alone);
}

function stutterIssues(viText: string): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();
  const text = viText.normalize("NFC");
  for (const match of text.matchAll(
    /(?<![\p{L}\p{M}])([\p{L}\p{M}]+)\s+\1(?![\p{L}\p{M}])/giu
  )) {
    const word = (match[1] ?? "").toLowerCase();
    if (!NON_ASCII_RE.test(word) || VI_REDUPLICATION.has(word)) continue;
    const start = match.index ?? 0;
    const before =
      text.slice(0, start).match(SYLLABLE_RE)?.at(-1)?.toLowerCase() ?? "";
    const after =
      text
        .slice(start + match[0].length)
        .match(SYLLABLE_RE)?.[0]
        ?.toLowerCase() ?? "";
    if (isCompoundOverlap(before, word, after)) continue;
    if (seen.has(word)) continue;
    seen.add(word);
    issues.push(`"${match[0]}" repeats a word; write "${match[1]}" once`);
  }
  return issues;
}

function garbleIssues(sourceText: string, viText: string): string[] {
  const words = garbledWords(viText, sourceText);
  return words.length === 0
    ? []
    : [
        `${words.map((word) => `"${word}"`).join(", ")} ${words.length === 1 ? "is not a Vietnamese word" : "are not Vietnamese words"}; fix the spelling`,
      ];
}

const VI_DECIMAL_POINT_RE =
  /(?<![\p{L}\p{N}.,-])(\$?)(\d+\.\d+)(?![\p{N}]|[.,]\p{N}|\s*(?:[TBMK]|tn|bn|mn)(?![\p{L}\p{N}]))(?=(\s*(?:%|USD|lần|x|điểm|nghìn|ngàn|tỷ|tỉ|triệu)(?![\p{L}\p{M}]))?)/gu;

function decimalPointIssues(sourceText: string, viText: string): string[] {
  const issues = new Set<string>();
  for (const match of viText.normalize("NFC").matchAll(VI_DECIMAL_POINT_RE)) {
    const [, dollar, number, unit] = match;
    if (!dollar && !unit) continue;
    if (dollar && unit && !/%|USD|lần|x|điểm/.test(unit)) continue;
    if (
      !new RegExp(`(?<![\\p{N}.])${escapeRegex(number)}(?!\\p{N})`, "u").test(
        sourceText
      )
    )
      continue;
    issues.add(
      `"${number}" uses a decimal point; write "${number.replace(".", ",")}"`
    );
  }
  return [...issues];
}

const EN_THOUSANDS_MONEY_RE = /\$\s?(\d+(?:\.\d+)?)\s?K(?![\p{L}\p{N}])/giu;

export function viThousands(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function thousandsMoneyIssues(sourceText: string, viText: string): string[] {
  const issues: string[] = [];
  const vi = viText.normalize("NFC");
  for (const [whole, digits] of sourceText.matchAll(EN_THOUSANDS_MONEY_RE)) {
    const viDigits = digits.replace(".", ",");
    const bad = new RegExp(
      `(?<![\\p{N}.,])(?:${escapeRegex(digits)}|${escapeRegex(viDigits)})\\s*(?:nghìn|ngàn|K)\\s*USD`,
      "iu"
    ).exec(vi);
    if (bad)
      issues.push(
        `"${whole.trim()}" must be "${viThousands(Number(digits) * 1000)} USD", not "${bad[0]}"`
      );
  }
  return issues;
}

const VI_DOLLAR_MAGNITUDE_RE =
  /(?<![\p{L}\p{N}])\$\s?(\d+(?:[.,]\d+)?)\s*(trillion|billion|million|nghìn tỷ|ngàn tỷ|tỷ|tỉ|triệu|tn|bn|mn|[TBM])(?![\p{L}\p{N}])/giu;

function dollarIssues(viText: string): string[] {
  const issues = new Set<string>();
  for (const match of viText
    .normalize("NFC")
    .matchAll(VI_DOLLAR_MAGNITUDE_RE)) {
    const [whole, digits, unit] = match;
    const magnitude = /^[a-z]{1,2}$|^(?:trillion|billion|million)$/i.test(unit)
      ? magnitudeOf(unit)
      : viMagnitude(unit);
    issues.add(
      `"${whole.trim()}" must be "${digits.replace(".", ",")} ${VI_WORD[magnitude]} USD"`
    );
  }
  return [...issues];
}

const VI_WORD_RE = /[\p{L}\p{M}][\p{L}\p{M}\p{N}'’-]*/gu;
const NON_ASCII_RE = /\P{ASCII}/u;

export function isTitleCaseVi(viTitle: string, sourceTitle: string): boolean {
  const sourceWords = new Set(
    (sourceTitle.match(VI_WORD_RE) ?? []).map((w) => w.toLowerCase())
  );
  let vietnamese = 0;
  let capitalized = 0;
  for (const clause of viTitle.normalize("NFC").split(/[:—–|]/)) {
    const words = clause.match(VI_WORD_RE) ?? [];
    for (const word of words.slice(1)) {
      if (sourceWords.has(word.toLowerCase())) continue;
      if (!NON_ASCII_RE.test(word) && !/^[A-Z][a-z]+$/.test(word)) continue;
      vietnamese++;
      if (/^\p{Lu}/u.test(word)) capitalized++;
    }
  }
  return capitalized >= 3 && capitalized === vietnamese;
}

export interface DraftOptions {
  cardBudget?: boolean;
  sourceIsCardSummary?: boolean;
}

export type DraftCheck =
  | "echo"
  | "keep"
  | "avoid"
  | "calque"
  | "magnitude"
  | "version"
  | "gloss"
  | "stutter"
  | "garble"
  | "decimal"
  | "dollar"
  | "titleCase"
  | "length"
  | "repeat";

export function draftIssuesByCheck(
  source: TranslationText,
  candidate: TranslationText,
  rules: KnowledgeRule[],
  titlesOnly: boolean,
  options: DraftOptions = {}
): Record<DraftCheck, string[]> {
  const { cardBudget = false, sourceIsCardSummary = false } = options;
  const src = titlesOnly ? { title: source.title, summary: "" } : source;
  const cand = titlesOnly ? { title: candidate.title, summary: "" } : candidate;
  const missing = missingProtectedTerms(src, cand).jargon;
  const sourceText = `${src.title}\n${src.summary}`;
  const viText = `${cand.title}\n${cand.summary}`;
  return {
    echo: englishEchoIssues(src, cand),
    keep:
      missing.length > 0
        ? [
            `keep these terms in English: ${missing.map(keepTermLabel).join(", ")}`,
          ]
        : [],
    avoid: avoidIssues(src, cand, rules),
    calque: calqueIssues(sourceText, viText),
    magnitude: magnitudeIssues(sourceText, viText),
    version: versionIssues(src, cand),
    gloss: glossIssues(viText, sourceText),
    stutter: stutterIssues(viText),
    garble: garbleIssues(sourceText, viText),
    decimal: decimalPointIssues(sourceText, viText),
    dollar: [
      ...dollarIssues(viText),
      ...thousandsMoneyIssues(sourceText, viText),
    ],
    titleCase: isTitleCaseVi(cand.title, src.title)
      ? [
          "the title is in Title Case; use Vietnamese sentence case (capitalize only the first word and proper names)",
        ]
      : [],
    length: !cardBudget
      ? []
      : [
          ...headlineLengthIssues(cand.title, VI_TITLE_MAX_CHARS),
          ...(titlesOnly
            ? []
            : [
                ...(src.summary && !cand.summary
                  ? ["the summary is missing; write it"]
                  : []),
                ...summarySizeIssues(cand.summary, VI_SUMMARY_MAX_CHARS),
                ...(sourceIsCardSummary
                  ? viEnRatioIssues(cand.summary, src.summary)
                  : []),
              ]),
        ],
    repeat: !cardBudget
      ? []
      : [
          ...bylineIssues(cand.title),
          ...(titlesOnly ? [] : repeatIssues(cand.title, cand.summary)),
        ],
  };
}

export function translationDraftIssues(
  source: TranslationText,
  candidate: TranslationText,
  rules: KnowledgeRule[],
  titlesOnly: boolean,
  options: DraftOptions = {}
): string[] {
  return Object.values(
    draftIssuesByCheck(source, candidate, rules, titlesOnly, options)
  ).flat();
}

export function tldrBulletIssues(
  sourceText: string,
  bullet: string,
  rules: KnowledgeRule[]
): string[] {
  const source = { title: "", summary: sourceText };
  const candidate = { title: "", summary: bullet };
  return [
    ...avoidIssues(source, candidate, rules),
    ...calqueIssues(sourceText, bullet),
    ...magnitudeIssues(sourceText, bullet),
    ...glossIssues(bullet, sourceText),
    ...stutterIssues(bullet),
    ...garbleIssues(sourceText, bullet),
    ...bulletLengthIssues(bullet),
  ];
}

export function acceptsRepair(
  draft: readonly string[],
  repair: readonly string[],
  draftIssues: number,
  repairIssues: number
): boolean {
  if (repairIssues >= draftIssues) return false;
  if (
    draft.some(
      (text, i) => looksVietnamese(text) && !looksVietnamese(repair[i] ?? "")
    )
  )
    return false;
  if (
    (draft[0] ?? "").length > VI_TITLE_MAX_CHARS ||
    (draft[1] ?? "").length > VI_SUMMARY_MAX_CHARS
  )
    return true;
  return repair.join("").length >= 0.8 * draft.join("").length;
}
