// @vitest-environment node
import { describe, expect, it } from "vitest";
import { findFormulaRegions, ocrRows, pdfTextRows, useOcr } from "./pdf-layout.mjs";
import { formulaReview } from "./formula-review-report.mjs";

const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });
const word = (text: string, b: ReturnType<typeof box>) => ({ text, box: b });
const row = (id: string, text: string, b: ReturnType<typeof box>, words = [word(text, b)]) => ({ id, text, box: b, words });

describe("PDF formula region extraction", () => {
  it("anchors exact labels, merges the two detection passes and never invents LaTeX", () => {
    const label = row("p32-b1", "（3．1）", box(.83, .41, .89, .426), [
      word("（", box(.83, .41, .834, .426)), word("3．1", box(.835, .41, .878, .426)), word("）", box(.88, .41, .89, .426)),
    ]);
    const body = row("p32-b2", "f(x) = 1 / x", box(.25, .39, .73, .442));
    const regions = findFormulaRegions(32, [label, body], [label]);
    expect(regions).toHaveLength(1);
    expect(regions[0]).toMatchObject({ id: "p32-f1", equationNumber: "3.1", status: "needs_review", signals: ["page", "margin"], blockIds: ["p32-b2"] });
    expect(regions[0].reviewBox.y0).toBeLessThan(.39);
    expect(regions[0].reviewBox.y1).toBeGreaterThan(.442);
    expect(regions[0]).not.toHaveProperty("latex");
  });

  it("keeps a margin-only candidate but excludes inline references and rejects lookalike labels", () => {
    const inline = row("b1", "见式 (3.9) 可知", box(.55, .35, .94, .368), [
      word("见式", box(.55, .35, .59, .368)), word("(3.9)", box(.76, .35, .84, .368)), word("可知", box(.85, .35, .94, .368)),
    ]);
    const unclear = row("b2", "(3.l0)", box(.82, .44, .88, .46));
    const margin = row("b3", "(3.13)", box(.82, .61, .88, .63));
    const regions = findFormulaRegions(40, [inline, unclear], [margin]);
    expect(regions.map(({ equationNumber }) => equationNumber)).toEqual(["3.13"]);
    expect(regions[0].signals).toEqual(["margin"]);
    expect(regions[0].blockIds).toEqual([]);
  });

  it("groups fragments across a split fraction and doesn't label brief prose as a formula", () => {
    const rows = [
      row("b1", "由定义可得", box(.13, .19, .32, .206)),
      row("b2", "f(x+Ax) - f(x)", box(.33, .22, .65, .24)),
      row("b3", "lm Ax", box(.36, .241, .60, .258)),
      row("b4", "接着对原式求导", box(.13, .286, .36, .302)),
    ];
    expect(findFormulaRegions(33, rows)).toMatchObject([{ id: "p33-f1", status: "needs_review",
      signals: ["stacked-layout"], blockIds: ["b2", "b3"] }]);
  });

  it("normalizes OCR geometry and leaves an unpositioned PDF row available as readable text", () => {
    const b = box(10, 30, 45, 55);
    const data = { blocks: [{ paragraphs: [{ lines: [{ text: "数 学", bbox: b, words: [{ text: "数", bbox: b }] }] }] }] };
    expect(ocrRows(data, 100, 200)).toMatchObject([{ text: "数学", box: box(.1, .15, .45, .275) }]);
    expect(pdfTextRows([{ str: "vertical", dir: "ttb", width: 15, hasEOL: true, transform: [] }],
      { width: 100, height: 100, scale: 1, transform: [] }, () => [0, 12, -12, 0, 5, 5]))
      .toMatchObject([{ text: "vertical", words: [{ text: "vertical" }] }]);
    expect(useOcr([{ text: "23" }])).toBe(true);
    expect(useOcr([{ text: "This page has a real selectable text layer." }])).toBe(false);
  });

  it("separates an observed sidebar gutter and maps cropped OCR coordinates back to the page", () => {
    const data = { blocks: [{ paragraphs: [{ lines: [{ text: "正文 侧注", bbox: box(12, 80, 90, 90), words: [
      { text: "正文", bbox: box(12, 80, 43, 90) }, { text: "侧注", bbox: box(70, 80, 90, 90) },
    ] }] }] }] };
    expect(ocrRows(data, 100, 100).map((row: { text: string }) => row.text)).toEqual(["正文", "侧注"]);
    const label = { blocks: [{ paragraphs: [{ lines: [{ text: "(3.13)", bbox: box(8, 80, 15, 90), words: [
      { text: "(3.13)", bbox: box(8, 80, 15, 90) },
    ] }] }] }] };
    expect(ocrRows(label, 100, 100, 74)[0].box).toEqual(box(.82, .8, .89, .9));
  });

  it("flags a possible numbering gap and distinguishes old OCR from tested layout pages", () => {
    const formulas = findFormulaRegions(32, [
      row("b1", "(3.1)", box(.83, .21, .89, .226)), row("b2", "(3.3)", box(.83, .41, .89, .426)),
    ]);
    const result = formulaReview([{ number: 32, status: "extracted", layoutVersion: 2, formulaRegions: formulas }, { number: 33, status: "extracted" }]);
    expect(result.summary).toMatchObject({ pagesWithLayout: 1, legacyPages: 1, numbered: 2 });
    expect(result.numberingWarnings).toEqual([{ from: { page: 32, label: "3.1" }, to: { page: 32, label: "3.3" }, reason: "possible_gap" }]);
  });
});
