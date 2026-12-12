import { describe, expect, it } from "vitest";
import {
  echoesExample,
  isForeignTranslation,
} from "../translation-relatedness.js";

// Prod 2026-12-07: the Burj Khalifa item stored the Viktor Series B text.
const burj = {
  title:
    "Burj Khalifa builder bets on AI agents and warns labs they'll face lawsuits if they can't keep their models in check",
  summary:
    "Emaar founder Mohamed Ali Alabbar uses AI agents for job interviews and hotel checks, and threatens to sue AI labs over security failures.",
};
const viktorVi = {
  title: "Viktor của Ba Lan gọi vốn 100 triệu USD Series B, định giá 2 tỷ USD",
  summary:
    "Viktor, startup agentic AI Ba Lan, huy động 100 triệu USD Series B do DST dẫn đầu, định giá 2 tỷ USD, tăng từ 450 triệu USD hồi tháng 5.",
};

describe("isForeignTranslation", () => {
  it("flags the text of another story", () => {
    expect(isForeignTranslation(burj, viktorVi)).toBe(true);
  });

  it("passes the real translation of the same story", () => {
    expect(
      isForeignTranslation(burj, {
        title:
          "Nhà thầu Burj Khalifa đặt cược vào AI agent và cảnh báo các lab sẽ bị kiện nếu không kiểm soát được mô hình",
        summary:
          "Người sáng lập Emaar Mohamed Ali Alabbar dùng AI agent để phỏng vấn tuyển dụng và kiểm tra khách sạn, đồng thời dọa kiện các lab AI vì lỗi bảo mật.",
      })
    ).toBe(false);
  });

  it("passes a story whose names the Vietnamese translates", () => {
    // Nothing to compare in Latin letters: not enough to call it foreign.
    expect(
      isForeignTranslation(
        {
          title: "Education Minister Resigns After Anti-Cheating Chaos",
          summary: "South Korea's education minister quit on Friday.",
        },
        {
          title:
            "Bộ trưởng Giáo dục Hàn Quốc từ chức sau hỗn loạn chống gian lận",
          summary: "Bộ trưởng giáo dục Hàn Quốc đã từ chức vào thứ Sáu.",
        }
      )
    ).toBe(false);
  });

  it("keeps a row that carries over one name or number of its source", () => {
    expect(
      isForeignTranslation(
        { title: "Nvidia ships H200 to China", summary: "" },
        {
          title: "Nvidia giao H200 cho Trung Quốc",
          summary: "Lô hàng 2024 gồm 100 triệu USD, do DST và GPT-6 dẫn dắt.",
        }
      )
    ).toBe(false);
  });

  it("reads numbers across separators and units", () => {
    expect(
      isForeignTranslation(
        { title: "Startup raises $50,000,000 at 2.4T valuation", summary: "" },
        {
          title: "Startup huy động 50.000.000 USD ở mức định giá 2,4T",
          summary: "Vòng này do DST và ABC dẫn đầu, tăng từ 450 triệu USD.",
        }
      )
    ).toBe(false);
  });
});

describe("echoesExample", () => {
  const examples = [
    "Clef ra mắt decision model open-weight",
    "Nvidia và SoftBank giao nốt 20 tỷ USD",
  ];
  const sessionGraph = {
    title: "SessionGraph: Visualize all your coding agent sessions",
    summary: "",
  };

  it("flags a prompt example given as the translation", () => {
    expect(
      echoesExample(
        sessionGraph,
        { title: "Clef ra mắt decision model open-weight", summary: "" },
        examples
      )
    ).toBe(true);
  });

  it("finds the example inside a longer summary, ignoring case", () => {
    expect(
      echoesExample(
        sessionGraph,
        {
          title: "SessionGraph",
          summary: "Mô tả. CLEF RA MẮT DECISION MODEL OPEN-WEIGHT. Hết.",
        },
        examples
      )
    ).toBe(true);
  });

  it("passes a story that is about the example's subject", () => {
    expect(
      echoesExample(
        { title: "Nvidia and SoftBank deliver the last $20B", summary: "" },
        { title: "Nvidia và SoftBank giao nốt 20 tỷ USD", summary: "" },
        examples
      )
    ).toBe(false);
  });
});
