import { describe, expect, it } from "vitest";
import { readStoredExplain } from "../../src/lib/explain.js";
import { parseStoryExplain } from "./parse.js";

const EN_SOURCE = {
  title: "Acme releases Atlas, a 70B open model",
  summary:
    "Acme released Atlas, an open-weights model with 70B parameters. It uses a mixture-of-experts design and runs on a single GPU server.",
};
const VI_SOURCE = {
  title: "Acme ra mắt Atlas, mô hình mã nguồn mở 70B",
  summary:
    "Acme vừa ra mắt Atlas, mô hình trọng số mở với 70B tham số. Mô hình dùng kiến trúc mixture-of-experts và chạy trên một máy chủ GPU.",
  reference: EN_SOURCE,
};

const EN_GOOD = {
  simple:
    "Acme published a large AI model that anyone can download and run. It is built from many small specialist parts, so it needs less hardware than its size suggests.",
  why: "Teams can run it on their own servers instead of paying for a hosted service.",
  terms: [
    {
      term: "open-weights",
      definition: "The trained numbers inside the model are public.",
    },
    {
      term: "mixture-of-experts",
      definition:
        "A design where only some parts of the model work on each input.",
    },
  ],
};
const VI_GOOD = {
  simple:
    "Acme công bố một mô hình AI lớn mà ai cũng tải về và chạy được. Mô hình gồm nhiều khối chuyên biệt nhỏ nên cần ít phần cứng hơn so với kích thước của nó.",
  why: "Các nhóm có thể chạy mô hình trên máy chủ riêng thay vì trả tiền cho dịch vụ có sẵn.",
  terms: [
    {
      term: "trọng số mở",
      definition: "Các con số đã huấn luyện bên trong mô hình được công khai.",
    },
    {
      term: "mixture-of-experts",
      definition:
        "Kiến trúc mà mỗi lần chỉ một số phần của mô hình xử lý dữ liệu.",
    },
  ],
};

const reason = (v: ReturnType<typeof parseStoryExplain>) =>
  v.ok ? "ok" : v.reason;

describe("parseStoryExplain", () => {
  it("accepts a good English answer", () => {
    const v = parseStoryExplain(EN_GOOD, "en", EN_SOURCE);
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.value.terms).toHaveLength(2);
  });

  it("accepts a good Vietnamese answer, folding accents for terms", () => {
    expect(reason(parseStoryExplain(VI_GOOD, "vi", VI_SOURCE))).toBe("ok");
    const folded = {
      ...VI_GOOD,
      terms: [
        { term: "TRONG SO MO", definition: "Các con số được công khai." },
      ],
    };
    expect(reason(parseStoryExplain(folded, "vi", VI_SOURCE))).toBe("ok");
  });

  it("rejects a wrong shape", () => {
    expect(reason(parseStoryExplain(null, "en", EN_SOURCE))).toBe("shape");
    expect(
      reason(parseStoryExplain({ ...EN_GOOD, terms: [] }, "en", EN_SOURCE))
    ).toBe("shape");
    expect(
      reason(
        parseStoryExplain(
          {
            ...EN_GOOD,
            terms: [
              EN_GOOD.terms[0],
              EN_GOOD.terms[0],
              EN_GOOD.terms[0],
              EN_GOOD.terms[0],
            ],
          },
          "en",
          EN_SOURCE
        )
      )
    ).toBe("shape");
    expect(
      reason(parseStoryExplain({ ...EN_GOOD, why: 3 }, "en", EN_SOURCE))
    ).toBe("shape");
  });

  it("rejects an over-long field", () => {
    const long = { ...EN_GOOD, why: "x ".repeat(200) };
    expect(reason(parseStoryExplain(long, "en", EN_SOURCE))).toBe("length");
  });

  it("gives Vietnamese a quarter more room than English", () => {
    const simple =
      `Acme công bố Atlas. ${"Mô hình chạy được. ".repeat(24)}`.trim();
    expect(simple.length).toBeGreaterThan(420);
    expect(simple.length).toBeLessThanOrEqual(525);
    expect(
      reason(parseStoryExplain({ ...VI_GOOD, simple }, "vi", VI_SOURCE))
    ).not.toBe("length");
  });

  it("rejects English in the Vietnamese slot and Vietnamese in the English one", () => {
    expect(reason(parseStoryExplain(EN_GOOD, "vi", VI_SOURCE))).toBe(
      "language"
    );
    expect(reason(parseStoryExplain(VI_GOOD, "en", EN_SOURCE))).toBe(
      "language"
    );
  });

  it("rejects a number the story does not state", () => {
    const v = { ...EN_GOOD, why: "It beats the 405B baseline on most tests." };
    expect(reason(parseStoryExplain(v, "en", EN_SOURCE))).toBe("numbers");
  });

  it("lets a Vietnamese answer repeat a number only the English reference states", () => {
    const source = {
      ...VI_SOURCE,
      summary:
        "Acme vừa ra mắt Atlas, mô hình trọng số mở. Mô hình dùng kiến trúc mixture-of-experts.",
    };
    const v = {
      ...VI_GOOD,
      why: "Mô hình có 70B tham số nên chạy trên máy chủ riêng.",
    };
    expect(reason(parseStoryExplain(v, "vi", source))).toBe("ok");
  });

  it("rejects a term the story does not contain", () => {
    const v = {
      ...EN_GOOD,
      terms: [{ term: "transformer", definition: "A neural network design." }],
    };
    expect(reason(parseStoryExplain(v, "en", EN_SOURCE))).toBe(
      "term_not_in_story"
    );
  });

  it.each([
    [
      "first person",
      "We think this matters because teams can host it themselves.",
    ],
    [
      "advice",
      "You should switch to it, because teams can host it themselves.",
    ],
    ["a URL", "Teams can host it, see https://acme.example/atlas for details."],
    [
      "an emoji",
      "Teams can host it themselves 🚀 instead of paying for a service.",
    ],
  ])("rejects %s", (_name, why) => {
    expect(
      reason(parseStoryExplain({ ...EN_GOOD, why }, "en", EN_SOURCE))
    ).toBe("voice");
  });

  it("rejects first person and advice in Vietnamese", () => {
    expect(
      reason(
        parseStoryExplain(
          {
            ...VI_GOOD,
            why: "Chúng tôi cho rằng các nhóm nên tự chạy mô hình.",
          },
          "vi",
          VI_SOURCE
        )
      )
    ).toBe("voice");
    expect(
      reason(
        parseStoryExplain(
          { ...VI_GOOD, why: "Bạn nên chuyển sang dùng mô hình này ngay." },
          "vi",
          VI_SOURCE
        )
      )
    ).toBe("voice");
  });

  it("rejects a simple that is the summary again", () => {
    const v = { ...EN_GOOD, simple: EN_SOURCE.summary };
    expect(reason(parseStoryExplain(v, "en", EN_SOURCE))).toBe("copy");
  });

  it("does not call a US-state or country abbreviation first person", () => {
    const v = {
      ...EN_GOOD,
      why: "It matters to teams in the US that host their own models.",
    };
    expect(reason(parseStoryExplain(v, "en", EN_SOURCE))).toBe("ok");
  });
});

describe("readStoredExplain", () => {
  it("round-trips a stored answer and drops anything else", () => {
    expect(readStoredExplain(JSON.stringify(EN_GOOD))).toEqual(EN_GOOD);
    expect(readStoredExplain(null)).toBeNull();
    expect(readStoredExplain("not json")).toBeNull();
    expect(readStoredExplain(JSON.stringify({ simple: "a" }))).toBeNull();
    expect(
      readStoredExplain(JSON.stringify({ ...EN_GOOD, terms: [{ term: 1 }] }))
    ).toBeNull();
  });
});
