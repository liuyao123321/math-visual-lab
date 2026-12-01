import { beforeEach, describe, expect, it, vi } from "vitest";
import samples from "@/data/practice/papers.json";
import { importPersonalPapers, paperDocuments, PERSONAL_PAPERS_KEY, readPersonalPapers, removePersonalPaper, searchPaperQuestions, textbookDocuments } from "./knowledge-library";
import { pdfPracticeTranscriptions } from "./pdf-practice-questions";

const sample = () => ({ ...samples[0], id: "library-regression-only", paper: { ...samples[0].paper, title: "测试专用试卷" } });

describe("knowledge library data safety", () => {
  beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

  it("preserves corrupted storage and refuses mutations instead of replacing it", () => {
    localStorage.setItem(PERSONAL_PAPERS_KEY, "broken-json");
    expect(readPersonalPapers().error).not.toBe("");
    expect(() => importPersonalPapers(sample())).toThrow("原数据已保留");
    expect(() => removePersonalPaper("anything")).toThrow();
    expect(localStorage.getItem(PERSONAL_PAPERS_KEY)).toBe("broken-json");
  });

  it("rejects duplicate batch IDs and invalid questions atomically", () => {
    importPersonalPapers(sample());
    const before = localStorage.getItem(PERSONAL_PAPERS_KEY);
    expect(() => importPersonalPapers([{ ...sample(), id: "second" }, { ...sample(), id: "second" }])).toThrow();
    expect(() => importPersonalPapers({ ...sample(), id: "third", paper: { ...sample().paper, questions: [] } })).toThrow();
    expect(localStorage.getItem(PERSONAL_PAPERS_KEY)).toBe(before);
  });

  it("preserves existing records if storage quota is exhausted", () => {
    importPersonalPapers(sample());
    const before = localStorage.getItem(PERSONAL_PAPERS_KEY);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    expect(() => importPersonalPapers({ ...sample(), id: "another" })).toThrow("原有试卷已保留");
    expect(localStorage.getItem(PERSONAL_PAPERS_KEY)).toBe(before);
  });

  it("requires whole-paper removal for the last question and never removes built-ins", () => {
    const entry = sample();
    entry.paper.questions = entry.paper.questions.slice(0, 1);
    importPersonalPapers(entry);
    expect(() => removePersonalPaper(entry.id, entry.paper.questions[0].id)).toThrow("最后一题");
    removePersonalPaper(samples[0].id);
    expect(readPersonalPapers().papers).toHaveLength(1);
    removePersonalPaper(entry.id);
    expect(readPersonalPapers().papers).toHaveLength(0);
    expect(paperDocuments([])).toHaveLength(samples.length);
  });

  it("retains source fields and searches local question text without mutating records", () => {
    const entry = sample();
    entry.paper.questions[0] = { ...entry.paper.questions[0], question: "测试检索专用棱锥体积：求底面积为六且高为三的棱锥体积。" };
    const imported = importPersonalPapers(entry);
    const before = JSON.stringify(imported);
    const matches = searchPaperQuestions("棱锥体积", paperDocuments(imported));
    expect(matches[0].document.id).toBe(entry.id);
    expect(matches[0].node.source).toBe(entry.source);
    expect(JSON.stringify(imported)).toBe(before);
  });

  it("keeps removed packaged textbooks out of the shelf", () => {
    expect(textbookDocuments([])).toEqual([]);
  });

  it("includes the restored end-of-paper questions without replacing the existing entries", () => {
    const documents = paperDocuments([]);
    for (const { paperId, questions } of pdfPracticeTranscriptions.values()) {
      const document = documents.find(({ id }) => id === paperId)!;
      const previous = samples.find(({ id }) => id === paperId)!.paper.questions;
      expect(document.nodes).toHaveLength(previous.length + questions.length);
      for (const item of previous) expect(document.nodes.some(({ id }) => id === item.id)).toBe(true);
      for (const item of questions) expect(document.nodes.some(({ id }) => id === `pdf-question:${item.number}`)).toBe(true);
    }
    const results = searchPaperQuestions("奇点 格林公式", documents);
    expect(results.some(({ node }) => node.kind === "pdf-question" && node.question.number === "九")).toBe(true);
  });
});
