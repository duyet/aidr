import { describe, expect, it } from "vitest";
import type { TldrBullet, TldrItem } from "../llm/tldr.js";
import { groundTldrBullets } from "../tldr-grounding.js";

const bullet = (text: string, ...item_ids: string[]): TldrBullet => ({
  text,
  item_ids,
});

// Stored 2026-12-11 and 2026-12-12 bullets whose cited items hold one fact.
const TRUMP: TldrItem = {
  id: "f1a76077",
  title:
    "Trump signs a memorandum directing federal agencies to use AI to bolster cybersecurity and the NSC to improve the government's approach to incident response",
};
const GEMINI: TldrItem = {
  id: "8c4408d9",
  title: "Google raises Gemini 4 prices by 25%",
  summary: "The fastest path from prompt to production with Gemini",
};
const DEEPSEEK: TldrItem = {
  id: "97bac3bf",
  title:
    "DeepSeek weighs $250B IPO valuation, filing by early February, sources say",
};
const CLAUDE: TldrItem = {
  id: "7619d599",
  title:
    "Anthropic tries to block Claude from being used to crack security systems",
  summary:
    "Tech giants have urged organisations to beef up cyber-security measures over fears of AI attacks.",
};
const CHARACTER: TldrItem = {
  id: "dc2d09f0",
  title: "Character.ai to sell 21M chat histories in bankruptcy",
  summary:
    "Character.AI, in Chapter 11, plans to sell chat histories of over 21 million US accounts, including 2.1 million minors, with 42 state attorneys general opposing the sale for lacking safeguards.",
};

describe("groundTldrBullets", () => {
  it.each([
    [
      TRUMP,
      "Trump signed a memorandum directing federal agencies to use AI to strengthen cybersecurity and the National Security Council to improve the government’s incident response. The move targets both cyber defense and crisis handling.",
      "Trump signed a memorandum directing federal agencies to use AI to strengthen cybersecurity and the National Security Council to improve the government’s incident response.",
    ],
    [
      GEMINI,
      "Google raised Gemini 4 prices by 25%. The increase makes access to the model more expensive for users and developers.",
      "Google raised Gemini 4 prices by 25%.",
    ],
    [
      DEEPSEEK,
      "DeepSeek is weighing an IPO valuation of $250 billion and could file by early February, sources say. The report signals preparations for a potentially major public-market debut.",
      "DeepSeek is weighing an IPO valuation of $250 billion and could file by early February, sources say.",
    ],
  ])(
    "drops a closing sentence the cited items do not support: %#",
    (item, text, kept) => {
      const out = groundTldrBullets({ en: [bullet(text, item.id)], vi: [] }, [
        item,
      ]);
      expect(out.en[0].text).toBe(kept);
    }
  );

  it.each([
    [
      CLAUDE,
      "Anthropic is trying to stop Claude from being used to crack security systems. The move comes as tech giants urge organizations to strengthen cybersecurity over fears of AI attacks.",
    ],
    [
      CHARACTER,
      "Character.AI is seeking to sell chat histories from more than 21 million US accounts in bankruptcy, including 2.1 million belonging to minors. Forty-two state attorneys general want the sale stopped over privacy and safety concerns.",
    ],
  ])("keeps a closing sentence the cited items state: %#", (item, text) => {
    const out = groundTldrBullets({ en: [bullet(text, item.id)], vi: [] }, [
      item,
    ]);
    expect(out.en[0].text).toBe(text);
  });

  it("drops the same closing sentence from the Vietnamese twin", () => {
    const out = groundTldrBullets(
      {
        en: [
          bullet(
            "Google raised Gemini 4 prices by 25%. The increase makes access to the model more expensive for users and developers.",
            GEMINI.id
          ),
        ],
        vi: [
          bullet(
            "Google tăng giá Gemini 4 thêm 25%. Mức tăng khiến việc truy cập model này trở nên đắt hơn với người dùng và nhà phát triển.",
            GEMINI.id
          ),
        ],
      },
      [GEMINI]
    );
    expect(out.vi[0].text).toBe("Google tăng giá Gemini 4 thêm 25%.");
  });

  it("leaves a Vietnamese twin with a different sentence count alone", () => {
    const vi = bullet(
      "Google tăng giá Gemini 4 thêm 25%, khiến việc dùng model này đắt hơn.",
      GEMINI.id
    );
    const out = groundTldrBullets(
      {
        en: [
          bullet(
            "Google raised Gemini 4 prices by 25%. The increase makes access to the model more expensive for users and developers.",
            GEMINI.id
          ),
        ],
        vi: [vi],
      },
      [GEMINI]
    );
    expect(out.vi).toEqual([vi]);
  });

  it("leaves a one-sentence bullet and an unknown item alone", () => {
    const one = bullet("Google raised Gemini 4 prices by 25%.", GEMINI.id);
    const unknown = bullet("A. The move targets both cyber defense.", "zzz");
    const out = groundTldrBullets({ en: [one, unknown], vi: [] }, [GEMINI]);
    expect(out.en).toEqual([one, unknown]);
  });
});
