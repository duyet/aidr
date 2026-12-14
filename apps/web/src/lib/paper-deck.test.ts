import { describe, expect, it } from "vitest";
import {
  type Deck,
  type DeckEvidence,
  numberValues,
  parseDeck,
  untracedNumbers,
} from "./paper-deck";

const EVIDENCE: DeckEvidence = {
  text: [
    "Universal Brain Model is one foundation model for EEG, MEG, iEEG, fMRI and fNIRS.",
    "Trained on more than 100,000 hours from 35,000 people, it is in the top-3 on 73% of task-device pairs.",
    "A patch is one sensor over 0.5 s; the model hides 75% of tokens. Sleep scoring reaches 55.4 balanced accuracy, against 41.2 for the baseline.",
  ].join(" "),
  groundedOn: ["pwc", "x"],
};

const VIS = {
  compare: {
    kind: "compare",
    left: {
      label: "Before",
      text: "One model per device",
      big: "Silos",
      tone: "bad",
    },
    right: {
      label: "This paper",
      text: "One model for all devices",
      big: "One model",
      tone: "good",
    },
  },
  flow: {
    kind: "flow",
    stages: [
      [{ label: "Cut" }],
      [{ label: "Embed", tone: "accent" }],
      [{ label: "Encode", detail: "One shared transformer" }],
    ],
  },
  rows: {
    kind: "rows",
    rows: [
      { tag: "Data", text: "Five kinds of brain recording", tone: "plain" },
      { tag: "Limit", text: "No test on new devices", tone: "bad" },
    ],
    footer: { text: "Weights are open", tone: "accent" },
  },
  bars: {
    kind: "bars",
    unit: "",
    max: 100,
    bars: [
      { label: "Baseline", value: 41.2 },
      {
        label: "This paper",
        value: 55.4,
        highlight: true,
        note: "balanced accuracy",
      },
    ],
  },
  grid: {
    kind: "grid",
    cols: 4,
    cells: ["on", "off", "off", "hot", "off", "on", "off", "off"],
    legend: [
      { state: "on", label: "Kept token" },
      { state: "off", label: "Hidden token" },
      { state: "hot", label: "Predicted token" },
    ],
  },
} as const;

type Raw = {
  slides: Record<string, unknown>[];
  glossary: Record<string, unknown>[];
};

function slide(
  section: string,
  visual: unknown,
  lede: string
): Record<string, unknown> {
  return {
    section,
    visual,
    kicker: "The point",
    title: "One model, five devices",
    lede,
    idea: "One shared encoder reads every device.",
    takeaway: {
      kind: "matters",
      text: "Data-poor devices borrow from data-rich ones.",
    },
  };
}

function term(id: string, name: string): Record<string, unknown> {
  return {
    id,
    term: name,
    short: "A short definition.",
    inPaper: "How the paper uses it.",
    visual: null,
    marks: [name],
  };
}

/** A deck that passes: five slides, all five visual kinds, six terms. */
function rawDeck(): Raw {
  return {
    slides: [
      slide(
        "big-picture",
        VIS.compare,
        "A foundation model reads EEG and MEG."
      ),
      slide("problem", VIS.rows, "Each device had its own silo of models."),
      slide("method", VIS.flow, "Every patch becomes a token."),
      slide(
        "trick",
        VIS.grid,
        "The model is a masked autoencoder that hides 75% of tokens."
      ),
      slide(
        "result",
        VIS.bars,
        "Sleep scoring reaches 55.4, against 41.2 for the baseline."
      ),
    ],
    glossary: [
      term("foundation-model", "foundation model"),
      term("eeg", "EEG"),
      term("meg", "MEG"),
      term("patch", "patch"),
      term("token", "token"),
      term("masked-autoencoder", "masked autoencoder"),
    ],
  };
}

function withVisual(visual: unknown, at = 0): Raw {
  const raw = rawDeck();
  raw.slides[at] = { ...raw.slides[at], visual };
  return raw;
}

function reasons(raw: unknown): string[] {
  const r = parseDeck(raw, "en", EVIDENCE);
  return r.ok ? [] : r.reasons;
}

function enDeck(): Deck {
  const r = parseDeck(rawDeck(), "en", EVIDENCE);
  if (!r.ok) throw new Error(r.reasons.join("; "));
  return r.deck;
}

describe("parseDeck", () => {
  it("accepts a deck that uses every visual kind and marks its terms", () => {
    const deck = enDeck();
    expect(deck.slides.map((s) => s.visual.kind)).toEqual([
      "compare",
      "rows",
      "flow",
      "grid",
      "bars",
    ]);
    expect(deck.slides[0].lede).toEqual([
      { text: "A " },
      { text: "foundation model", term: "foundation-model" },
      { text: " reads " },
      { text: "EEG", term: "eeg" },
      { text: " and " },
      { text: "MEG", term: "meg" },
      { text: "." },
    ]);
    expect(
      deck.glossary.find((g) => g.id === "masked-autoencoder")?.slide
    ).toBe(4);
    expect(deck.groundedOn).toEqual(["pwc", "x"]);
  });

  it("drops an English term no lede, idea or takeaway mentions, so no flash card points nowhere", () => {
    const raw = rawDeck();
    raw.glossary.push(term("fnirs", "fNIRS"));
    const r = parseDeck(raw, "en", EVIDENCE);
    expect(r.ok && r.deck.glossary.map((g) => g.id)).not.toContain("fnirs");
    expect(r.ok && r.deck.glossary.length).toBe(6);
  });

  it("names an unmarked term even when a slide fails its caps, so one retry fixes both", () => {
    const raw = rawDeck();
    raw.glossary[0] = term(String(raw.glossary[0].id), "nowhere");
    raw.slides[1].title = "A title far longer than the thirty-six cap";
    const why = reasons(raw).join();
    expect(why).toMatch(/title is \d+ chars/);
    expect(why).toMatch(/none of its marks \("nowhere"\)/);
  });

  it("rejects an unmarked term when dropping it would leave fewer than 6", () => {
    const raw = rawDeck();
    raw.glossary[0] = term(String(raw.glossary[0].id), "nowhere");
    expect(reasons(raw).join()).toMatch(/none of its marks/);
  });

  describe("compare", () => {
    it("needs both sides", () => {
      expect(
        reasons(withVisual({ kind: "compare", left: VIS.compare.left })).join()
      ).toMatch(/right missing/);
    });
    it("needs a known tone", () => {
      const left = { ...VIS.compare.left, tone: "red" };
      expect(reasons(withVisual({ ...VIS.compare, left })).join()).toMatch(
        /tone/
      );
    });
  });

  describe("flow", () => {
    it("needs 2 to 5 stages", () => {
      expect(
        reasons(
          withVisual({ kind: "flow", stages: [[{ label: "Only" }]] }, 2)
        ).join()
      ).toMatch(/stages has 1/);
    });
    it("caps a stage at 5 nodes and the flow at 12", () => {
      const node = { label: "Node" };
      const six = Array.from({ length: 6 }, () => node);
      expect(
        reasons(withVisual({ kind: "flow", stages: [six, [node]] }, 2)).join()
      ).toMatch(/stage 1 has 6/);
      const five = Array.from({ length: 5 }, () => node);
      expect(
        reasons(
          withVisual(
            { kind: "flow", stages: [five, five, [node, node, node]] },
            2
          )
        ).join()
      ).toMatch(/13 nodes/);
    });
  });

  describe("rows", () => {
    it("needs 2 to 5 rows", () => {
      expect(
        reasons(
          withVisual({ kind: "rows", rows: [VIS.rows.rows[0]] }, 1)
        ).join()
      ).toMatch(/rows has 1/);
      const six = Array.from({ length: 6 }, () => VIS.rows.rows[0]);
      expect(
        reasons(withVisual({ kind: "rows", rows: six }, 1)).join()
      ).toMatch(/rows has 6/);
    });
  });

  describe("bars", () => {
    it("keeps every value between 0 and max", () => {
      const bars = [VIS.bars.bars[0], { label: "Over", value: 155.4 }];
      expect(reasons(withVisual({ ...VIS.bars, bars }, 4)).join()).toMatch(
        /outside 0 to 100/
      );
    });
    it("needs numeric values and at least 2 bars", () => {
      expect(
        reasons(
          withVisual(
            {
              ...VIS.bars,
              bars: [VIS.bars.bars[0], { label: "x", value: "55.4" }],
            },
            4
          )
        ).join()
      ).toMatch(/must be a number/);
      expect(
        reasons(withVisual({ ...VIS.bars, bars: [VIS.bars.bars[0]] }, 4)).join()
      ).toMatch(/bars has 1/);
    });
  });

  describe("grid", () => {
    it("needs whole rows", () => {
      expect(
        reasons(
          withVisual(
            { ...VIS.grid, cells: ["on", "off", "on", "off", "on"] },
            3
          )
        ).join()
      ).toMatch(/not whole rows/);
    });
    it("caps cells at 64 and names every state used", () => {
      const cells = Array.from({ length: 68 }, () => "on");
      expect(reasons(withVisual({ ...VIS.grid, cells }, 3)).join()).toMatch(
        /68 items/
      );
      const legend = VIS.grid.legend.slice(0, 2);
      expect(reasons(withVisual({ ...VIS.grid, legend }, 3)).join()).toMatch(
        /hot with no legend/
      );
    });
    it("takes only on, off and hot cells", () => {
      expect(
        reasons(
          withVisual({ ...VIS.grid, cells: ["on", "off", "x", "on"] }, 3)
        ).join()
      ).toMatch(/on, off or hot/);
    });
  });

  it("rejects a sixth visual kind", () => {
    expect(reasons(withVisual({ kind: "pie", slices: [] })).join()).toMatch(
      /kind must be/
    );
  });

  it("keeps sections in order, big picture first, none twice", () => {
    const raw = rawDeck();
    [raw.slides[0], raw.slides[1]] = [raw.slides[1], raw.slides[0]];
    expect(reasons(raw).join()).toMatch(/first slide must be big-picture/);
    const twice = rawDeck();
    twice.slides[2] = { ...twice.slides[2], section: "problem" };
    expect(reasons(twice).join()).toMatch(/none twice/);
  });

  it("needs three visual kinds, none more than three times", () => {
    const raw = rawDeck();
    raw.slides = raw.slides.map((s, i) => ({
      ...s,
      visual: i < 4 ? VIS.rows : VIS.compare,
    }));
    const r = reasons(raw).join();
    expect(r).toMatch(/2 visual kinds/);
    expect(r).toMatch(/rows is used 4 times/);
  });

  it("caps English fields and gives Vietnamese 15% more room", () => {
    const raw = rawDeck();
    raw.slides[0] = { ...raw.slides[0], title: "x".repeat(40) };
    expect(reasons(raw).join()).toMatch(/title is 40 chars, cap 36/);
    const vi = viRaw();
    vi.slides[0] = {
      ...vi.slides[0],
      title: "Một mô hình đọc mọi thiết bị đo não",
    };
    expect(parseDeck(vi, "vi", EVIDENCE, enDeck()).ok).toBe(true);
  });

  it("rejects a number the sources never state, even inside a bar", () => {
    const raw = rawDeck();
    raw.slides[1] = { ...raw.slides[1], idea: "It is 12x faster." };
    expect(reasons(raw).join()).toMatch(
      /slide 2 idea states 12x?, which the sources do not/
    );
    const bars = [VIS.bars.bars[0], { label: "This paper", value: 62 }];
    expect(reasons(withVisual({ ...VIS.bars, bars }, 4)).join()).toMatch(
      /slide 5 visual states 62/
    );
  });
});

function viRaw(): Raw {
  const raw = rawDeck();
  const vi: [string, string][] = [
    ["Một foundation model đọc EEG và MEG.", "foundation model"],
    ["Mỗi thiết bị từng có kho mô hình riêng.", ""],
    ["Mỗi patch trở thành một token.", ""],
    ["Mô hình là một masked autoencoder, giấu 75% token.", ""],
    ["Chấm điểm giấc ngủ đạt 55,4, so với 41,2 của baseline.", ""],
  ];
  raw.slides = raw.slides.map((s, i) => ({
    ...s,
    kicker: "Ý chính",
    title: "Một mô hình, năm thiết bị",
    lede: vi[i][0],
    idea: "Một bộ mã hóa chung đọc mọi thiết bị.",
    takeaway: {
      kind: "matters",
      text: "Thiết bị ít dữ liệu học nhờ thiết bị nhiều dữ liệu.",
    },
  }));
  return raw;
}

describe("parseDeck in Vietnamese", () => {
  it("accepts the same skeleton in Vietnamese", () => {
    const r = parseDeck(viRaw(), "vi", EVIDENCE, enDeck());
    expect(r.ok ? r.deck.glossary.map((g) => g.slide) : r.reasons).toEqual([
      1, 1, 1, 3, 3, 4,
    ]);
  });

  it("rejects a visual that differs from the English deck", () => {
    const raw = viRaw();
    raw.slides[3] = {
      ...raw.slides[3],
      visual: {
        ...VIS.grid,
        cells: ["on", "on", "off", "hot", "off", "on", "off", "off"],
      },
    };
    const r = parseDeck(raw, "vi", EVIDENCE, enDeck());
    expect(r.ok ? [] : r.reasons).toContain(
      "slide 4 visual differs from English"
    );
  });

  it("rejects English left in a lede, never showing English in its place", () => {
    const raw = viRaw();
    raw.slides[1] = {
      ...raw.slides[1],
      lede: "Each device had its own silo of models.",
    };
    const r = parseDeck(raw, "vi", EVIDENCE, enDeck());
    expect(r.ok ? [] : r.reasons).toContain("slide 2 lede is not Vietnamese");
  });
});

describe("untracedNumbers", () => {
  const deckSaying = (text: string, _lang: "en" | "vi" = "en") =>
    ({
      slides: [{ ...enDeck().slides[0], idea: [{ text }] }],
      glossary: [],
    }) as Pick<Deck, "slides" | "glossary">;
  const untraced = (text: string, lang: "en" | "vi" = "en") =>
    untracedNumbers(deckSaying(text, lang), lang, EVIDENCE.text).flatMap(
      (c) => c.numbers
    );

  it("traces numbers the sources state, whatever the number style", () => {
    expect(
      untraced("Trained on 100,000 hours, top-3 on 73% of pairs.")
    ).toEqual([]);
    expect(untraced("Trained on 100k hours from 35,000 people.")).toEqual([]);
    expect(
      untraced("Huấn luyện trên 100.000 giờ, đạt 55,4 điểm.", "vi")
    ).toEqual([]);
    expect(untraced("Huấn luyện trên 100 nghìn giờ.", "vi")).toEqual([]);
  });

  it("flags a number that only looks like digits the sources contain", () => {
    expect(untraced("Each patch lasts 0.5 s.")).toEqual([]);
    expect(untraced("Each patch lasts 5 s.")).toEqual(["5"]);
    expect(untraced("Each patch lasts 0.75 s.")).toEqual(["0.75"]);
    expect(untraced("It hides 57% of tokens.")).toEqual(["57"]);
  });

  it("reads Vietnamese decimals and thousands the Vietnamese way", () => {
    expect(numberValues("55,4%", "vi")[0].values).toEqual([55.4]);
    expect(numberValues("4.800 USD", "vi")[0].values).toEqual([4800]);
    expect(numberValues("4,800 USD", "en")[0].values).toEqual([4800]);
    expect(numberValues("2,5 tỷ", "vi")[0].values).toEqual([
      2.5, 2_500_000_000,
    ]);
  });
});
