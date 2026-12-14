import { beforeEach, describe, expect, it, vi } from "vitest";
import samples from "@/data/practice/papers.json";
import demoPaper from "@/testdata/practice-demo.json";
import { importPersonalPapers, paperDocuments, PERSONAL_PAPERS_KEY, readPersonalPapers, removePersonalPaper, searchPaperQuestions, textbookDocuments } from "./knowledge-library";
import { pdfPracticeTranscriptions } from "./pdf-practice-questions";

const sample = () => ({ ...demoPaper, id: "library-regression-only", paper: { ...demoPaper.paper, questions: [...demoPaper.paper.questions], title: "测试专用试卷" } });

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
    expect(paperDocuments([]).every(({ personal }) => !personal)).toBe(true);
  });

  it("retains source fields and searches local question text without mutating records", () => {
    const entry = sample();
    entry.paper.questions[0] = { ...entry.paper.questions[0], question: "测试检索专用棱锥体积：求底面积为六且高为三的棱锥体积。" };
    const imported = importPersonalPapers(entry);
    const before = JSON.stringify(imported);
    const { matches } = searchPaperQuestions("测试检索专用棱锥体积", paperDocuments(imported));
    expect(matches[0].document.id).toBe(entry.id);
    expect(matches[0].node.source).toBe(entry.source);
    expect(JSON.stringify(imported)).toBe(before);
  });

  it("keeps removed packaged textbooks out of the shelf", () => {
    expect(textbookDocuments([])).toEqual([]);
  });

  it("hides an old local copy of the demo without altering the stored paper data", () => {
    importPersonalPapers([demoPaper, sample()]);
    const before = localStorage.getItem(PERSONAL_PAPERS_KEY);
    const { papers } = readPersonalPapers();
    const documents = paperDocuments(papers);
    expect(documents.some(({ id }) => id === demoPaper.id)).toBe(false);
    expect(documents.some(({ id }) => id === sample().id)).toBe(true);
    expect(localStorage.getItem(PERSONAL_PAPERS_KEY)).toBe(before);
  });

  it("includes the restored end-of-paper questions without replacing the existing entries", () => {
    const documents = paperDocuments([]);
    for (const { paperId, questions } of pdfPracticeTranscriptions.values()) {
      const document = documents.find(({ id }) => id === paperId)!;
      const previous = samples.find(({ id }) => id === paperId)?.paper.questions ?? [];
      expect(document.nodes).toHaveLength(previous.length + questions.length);
      for (const item of previous) expect(document.nodes.some(({ id }) => id === item.id)).toBe(true);
      for (const item of questions) expect(document.nodes.some(({ id }) => id === `pdf-question:${item.number}`)).toBe(true);
    }
    const { matches } = searchPaperQuestions("奇点 格林公式", documents);
    expect(matches.some(({ node }) => node.kind === "pdf-question" && node.question.number === "九")).toBe(true);
  });

  it("includes a BYR Docs paper once, with question numbers and matching PDF pages", () => {
    const id = "byrdocs-probability-2025-2026-1-midterm-future";
    const transcription = pdfPracticeTranscriptions.get(id)!;
    const sha = transcription.pdfSha256!;
    const archive = {
      id, title: transcription.source!.title, subject: "概率统计", academicYear: "2025-2026", examType: "期中" as const,
      files: [{ id: sha, name: "期中试卷.pdf", label: "原卷 PDF", pageCount: 1 }],
    };
    const documents = paperDocuments([], [archive]);
    const papers = documents.filter((document) => document.id === id || document.archive?.id === id);
    expect(papers).toHaveLength(1);
    expect(papers[0].nodes[1]).toMatchObject({
      title: "第一题第2小题", kind: "pdf-question", pdfUrl: "/api/knowledge/practice-pdf?id=" + sha + "#page=1",
      question: { correctOption: "D" },
    });
    const { matches } = searchPaperQuestions("玻璃杯 残次品", papers);
    expect(matches.map(({ node }) => node.title)).toEqual(expect.arrayContaining(["第二题第1小题", "第二题第2小题"]));
  });

  it("merges wiki-sourced advanced math transcriptions in original order including lettered subparts", () => {
    const documents = paperDocuments([]);
    const springIntl = documents.find(({ id }) => id === "bupt-advanced-a-2025-spring-midterm-international")!;
    expect(springIntl.nodes.map(({ title }) => title)).toEqual([
      "第一题第a小题", "第一题第b小题", "第二题第a小题", "第二题第b小题",
      "第三题第a小题", "第三题第b小题", "第四题第a小题", "第四题第b小题", "第五题", "第六题",
    ]);
    expect(springIntl.sourceUrl).toMatch(/^https:\/\/wiki\.byrdocs\.org\/exam\//);
    expect(springIntl.sourceNote).toBeTruthy();

    const autumnIntl = documents.find(({ id }) => id === "bupt-advanced-a-2025-autumn-midterm-international")!;
    expect(autumnIntl.nodes).toHaveLength(13);
    expect(autumnIntl.nodes.map(({ title }) => title)).toEqual([
      "第一题第1小题", "第一题第2小题", "第一题第3小题", "第一题第4小题", "第一题第5小题", "第一题第6小题",
      "第二题第a小题", "第二题第b小题", "第二题第c小题", "第三题第a小题", "第三题第b小题", "第四题", "第五题",
    ]);

    const expectedCounts: Record<string, number> = {
      "bupt-advanced-b-2026-spring-final": 5,
      "bupt-advanced-a-2026-spring-final": 5,
      "bupt-advanced-a-2025-autumn-final": 14,
      "bupt-advanced-a-2025-autumn-midterm-international": 13,
      "bupt-advanced-a-2025-spring-midterm-international": 10,
      "bupt-advanced-2024-autumn-midterm-international": 14,
    };
    for (const [id, count] of Object.entries(expectedCounts)) {
      const doc = documents.find((item) => item.id === id)!;
      expect(doc.nodes).toHaveLength(count);
      expect(doc.sourceUrl).toMatch(/^https:\/\/wiki\.byrdocs\.org\/exam\//);
    }
  });

  it("counts every keyword hit before limiting the ranked results and skips archive-only papers", () => {
    const paper = paperDocuments([])[0];
    const documents = Array.from({ length: 8 }, (_, index) => ({
      ...paper, id: `paper-${index}`, title: "切线方程练习", nodes: paper.nodes.slice(0, 1),
    }));
    const retrieval = searchPaperQuestions("切线方程", [...documents, { ...paper, nodes: [] }]);
    expect(retrieval).toMatchObject({ paperCount: 8, questionCount: 8, keywordHits: 8 });
    expect(retrieval.matches).toHaveLength(6);
    expect(retrieval.matches.every(({ score }) => score > 0)).toBe(true);
    expect(retrieval.elapsedMs).toBeGreaterThanOrEqual(0);
  });
});
