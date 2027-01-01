import { describe, expect, it } from "vitest";
import {
  arxivIdFromUrl,
  isPaperItem,
  latestPaperDate,
  PAPERS_TOPIC,
  paperListDate,
  paperWindow,
  parsePaperExplainer,
  readableAbstract,
  repairLeftoverEnglish,
  repairPaperVietnamese,
  unsourcedNumbers,
} from "./paper";

const SOURCE =
  "Tiny Recursive Model\nWe train a 7M parameter model that reaches 45% on ARC-AGI-1, using 2 layers.";

const EN = {
  tldr: "A tiny recursive model beats much larger ones on ARC-AGI-1.",
  problem: "Large models struggle with hard puzzle tasks.",
  idea: "Reuse one small network many times instead of growing it.",
  steps: [
    "Start from a guess.",
    "Refine it with the 2-layer network.",
    "Repeat.",
  ],
  result: "The 7M parameter model reaches 45% on ARC-AGI-1.",
  limits: "The abstract reports no training cost.",
};

describe("paper links", () => {
  it("reads the arXiv id from arXiv and Hugging Face paper pages", () => {
    expect(arxivIdFromUrl("https://arxiv.org/abs/2512.01234v2")).toBe(
      "2512.01234"
    );
    expect(arxivIdFromUrl("https://arxiv.org/pdf/2512.01234.pdf")).toBe(
      "2512.01234"
    );
    expect(arxivIdFromUrl("https://huggingface.co/papers/2512.01234")).toBe(
      "2512.01234"
    );
    expect(arxivIdFromUrl("https://arxiv.org/list/cs.AI/recent")).toBeNull();
    expect(arxivIdFromUrl("https://example.com/abs/2512.01234")).toBeNull();
  });

  it("counts a story as a paper by its source or its link, never by category", () => {
    expect(
      isPaperItem({ source_id: "hf-papers", url: "https://x.test/a" })
    ).toBe(true);
    expect(
      isPaperItem({ source_id: "hn", url: "https://arxiv.org/abs/2512.01234" })
    ).toBe(true);
    expect(
      isPaperItem({ source_id: "hn", url: "https://openai.com/research" })
    ).toBe(false);
    expect(PAPERS_TOPIC).not.toMatch(/^[A-Z]/);
  });
});

describe("paper window", () => {
  it("reads the UTC day before the date, which is one Hugging Face list", () => {
    const { fromSec, toSec } = paperWindow("2026-12-11");
    expect(new Date(fromSec * 1000).toISOString()).toBe(
      "2026-12-10T00:00:00.000Z"
    );
    expect(toSec - fromSec).toBe(86_400);
    expect(paperListDate("2026-12-11")).toBe("2026-12-10");
  });

  it("publishes a date from 00:30 UTC (07:30 ICT), after one ingest has seen the window", () => {
    expect(latestPaperDate(Date.parse("2026-12-11T00:29:00Z"))).toBe(
      "2026-12-10"
    );
    expect(latestPaperDate(Date.parse("2026-12-11T00:31:00Z"))).toBe(
      "2026-12-11"
    );
  });
});

describe("explainer gate", () => {
  it("accepts an explainer whose numbers all come from the source", () => {
    const out = parsePaperExplainer(EN, "en", SOURCE);
    expect(out.ok).toBe(true);
  });

  it("rejects a number the paper never states", () => {
    const out = parsePaperExplainer(
      { ...EN, result: "The model reaches 52% on ARC-AGI-1." },
      "en",
      SOURCE
    );
    expect(out).toEqual({ ok: false, reason: "number not in source: 52" });
  });

  it("compares numbers by digits, so Vietnamese separators pass", () => {
    expect(
      unsourcedNumbers("accuracy of 3.5 on 10,000 tasks", "3,5 trên 10.000 bài")
    ).toEqual([]);
  });

  it("rejects the wrong number of steps and over-long fields", () => {
    expect(
      parsePaperExplainer({ ...EN, steps: ["Only one."] }, "en", SOURCE).ok
    ).toBe(false);
    expect(
      parsePaperExplainer({ ...EN, tldr: "x".repeat(201) }, "en", SOURCE).ok
    ).toBe(false);
  });

  it("rejects Vietnamese copy that is English", () => {
    const out = parsePaperExplainer(EN, "vi", SOURCE);
    expect(out).toEqual({ ok: false, reason: "not Vietnamese" });
  });

  const VI = {
    tldr: "Mô hình đệ quy nhỏ vượt các mô hình lớn hơn nhiều trên ARC-AGI-1.",
    problem: "Mô hình lớn gặp khó với các bài đố khó.",
    idea: "Dùng lại một mạng nhỏ nhiều lần thay vì làm nó lớn hơn.",
    steps: [
      "Bắt đầu từ một dự đoán.",
      "Tinh chỉnh bằng mạng 2 lớp.",
      "Lặp lại.",
    ],
    result: "Mô hình 7M tham số đạt 45% trên ARC-AGI-1.",
    limits: "Tóm tắt không nêu chi phí huấn luyện.",
  };

  it("accepts Vietnamese copy that says tóm tắt", () => {
    expect(parsePaperExplainer(VI, "vi", SOURCE).ok).toBe(true);
  });

  it("rejects Vietnamese copy that leaves abstract in English", () => {
    const out = parsePaperExplainer(
      { ...VI, limits: "Abstract không nêu chi phí huấn luyện." },
      "vi",
      SOURCE
    );
    expect(out).toEqual({ ok: false, reason: "English word left: abstract" });
  });

  it("keeps abstract when it is the paper title being quoted", () => {
    const title = "Abstract Reasoning with a Tiny Model";
    const out = parsePaperExplainer(
      {
        ...VI,
        limits: `Bài "${title}" không nêu chi phí huấn luyện.`,
      },
      "vi",
      `${title}\n${SOURCE}`,
      title
    );
    expect(out.ok).toBe(true);
  });

  it("still rejects abstract outside that quoted title", () => {
    const title = "Abstract Reasoning with a Tiny Model";
    const out = parsePaperExplainer(
      {
        ...VI,
        limits: `Bài "${title}" dùng abstract làm đầu vào.`,
      },
      "vi",
      `${title}\n${SOURCE}`,
      title
    );
    expect(out).toEqual({ ok: false, reason: "English word left: abstract" });
  });

  it("keeps English jargon Vietnamese tech writing already uses", () => {
    const out = parsePaperExplainer(
      {
        ...VI,
        idea: "Dùng một model nhỏ và một benchmark có sẵn, không cần dataset mới.",
      },
      "vi",
      SOURCE
    );
    expect(out.ok).toBe(true);
  });

  it("repairs the summary word and leaves a quoted title alone", () => {
    const title = "Abstract Reasoning with a Tiny Model";
    const limits = `Bài "${title}" dùng abstract làm đầu vào.`;
    expect(repairLeftoverEnglish(limits, title)).toBe(
      `Bài "${title}" dùng tóm tắt làm đầu vào.`
    );
    const raw = { en: EN, vi: { ...VI, limits } };
    const repaired = repairPaperVietnamese(raw, title) as {
      en: typeof EN;
      vi: typeof VI;
    };
    expect(repaired.en.limits).toBe(EN.limits);
    expect(
      parsePaperExplainer(repaired.vi, "vi", `${title}\n${SOURCE}`, title).ok
    ).toBe(true);
  });

  it("keeps abstract in English copy", () => {
    expect(parsePaperExplainer(EN, "en", SOURCE).ok).toBe(true);
  });
});

describe("readableAbstract", () => {
  const sentence =
    "We train a tiny model that routes each token before the decoder runs.";

  it("keeps a sentence and collapses whitespace", () => {
    expect(readableAbstract(`  ${sentence}\nMore follows.`)).toBe(
      `${sentence} More follows.`
    );
  });

  it("hides a stub, a fragment, and an empty value", () => {
    expect(readableAbstract("abs")).toBeNull();
    expect(readableAbstract("Not ready yet")).toBeNull();
    expect(readableAbstract("No.")).toBeNull();
    expect(readableAbstract("")).toBeNull();
    expect(readableAbstract(null)).toBeNull();
    expect(readableAbstract(undefined)).toBeNull();
  });
});
