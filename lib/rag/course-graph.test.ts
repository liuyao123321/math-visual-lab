import { describe, expect, it } from "vitest";
import { graphCards, testTextbookCard } from "@/testdata/textbook";
import { buildCourseGraph, courseKnowledgeLinks, expandCourseGraph } from "./course-graph";
import { ragSnapshotSchema, type EvidenceCard, type RagSnapshot } from "./schema";

const [bayes, totalProbability, conditionalProbability] = graphCards;

describe("course graph expansion", () => {
  it("keeps the first two direct results, avoids duplicates and caps the context at four cards", () => {
    const lowerHit = { ...testTextbookCard, id: testTextbookCard.id + "-secondary" };
    const direct = [bayes, testTextbookCard, lowerHit, totalProbability];
    const expanded = expandCourseGraph(direct, [...graphCards, testTextbookCard, lowerHit], "贝叶斯")!;
    expect(expanded.cards).toEqual([bayes, testTextbookCard, totalProbability, conditionalProbability]);
    expect(expanded.graphLinks).toHaveLength(2);
  });

  it("does not use absent, unreviewed or unrelated cards", () => {
    const unreviewed = { ...conditionalProbability, reviewStatus: "draft" as const };
    expect(expandCourseGraph([], graphCards, "贝叶斯")).toBeUndefined();
    expect(expandCourseGraph([testTextbookCard], graphCards, "费马")).toBeUndefined();
    expect(expandCourseGraph([bayes], [bayes, unreviewed], "贝叶斯")).toBeUndefined();
  });

  it("stops after one hop even when the related card has another outgoing link", () => {
    const bookId = "db-book-engineering-analysis-2";
    const [area, green, holes] = ["ch6-green-area", "ch6-green", "ch6-green-holes"].map((key) => ({
      ...bayes, id: `${bookId}:${key}`, sourceId: `${bookId}:s1`, source: { ...bayes.source, textbookId: bookId },
    }));
    const expanded = expandCourseGraph([area], [area, green, holes], "格林公式求面积")!;
    expect(expanded.cards).toEqual([area, green]);
    expect(expanded.graphLinks).toEqual([{ anchorId: area.id, cardId: green.id, relation: "justification" }]);
  });

  it("indexes every published card by section and uses an exact shared topic outside the curated graph", () => {
    const source = { title: "测试公开教材", section: "特征值", url: "https://example.com/algebra" };
    const anchor: EvidenceCard = { ...testTextbookCard, id: "legacy-eigen", sourceId: "algebra", source, keywords: ["谱半径", "特征值", "公式"] };
    const related: EvidenceCard = { ...anchor, id: "legacy-eigen-example", sourceId: "algebra-examples", kind: "excerpt", keywords: ["谱 半 径", "公式"] };
    const unrelated: EvidenceCard = { ...anchor, id: "legacy-limit", sourceId: "calculus", keywords: ["公式", "极限"] };
    const privateCard: EvidenceCard = { ...related, id: "private-excerpt", reviewStatus: "user_confirmed" };
    const cards = [anchor, related, unrelated, privateCard];
    const index = buildCourseGraph(cards);
    expect([...index.cards.keys()]).toEqual([anchor.id, related.id, unrelated.id]);
    expect([...index.sections.values()].flat()).toHaveLength(3);
    expect(index.topics.get("公式")).toBeUndefined();
    expect(index.topics.get("谱半径")).toEqual([anchor.id, related.id]);
    const expanded = expandCourseGraph([anchor], cards, "什么是谱半径？")!;
    expect(expanded.cards).toEqual([anchor, related]);
    expect(expanded.graphLinks).toEqual([{ anchorId: anchor.id, cardId: related.id, relation: "shared_topic", via: "谱半径" }]);
    expect(expandCourseGraph([anchor], [anchor, unrelated], "什么是谱半径？")).toBeUndefined();
  });

  it("requires query evidence for chapter neighbors and validates metadata for saved automatic links", () => {
    expect(expandCourseGraph([testTextbookCard], [testTextbookCard], "导数")).toBeUndefined();
    const related: EvidenceCard = { ...testTextbookCard, id: testTextbookCard.id + "-proof", keywords: ["拉格朗日余项"] };
    const cards = [testTextbookCard, related];
    expect(expandCourseGraph([testTextbookCard], cards, "费马定理")).toBeUndefined();
    const expanded = expandCourseGraph([testTextbookCard], cards, "费马定理与拉格朗日余项")!;
    expect(expanded.graphLinks).toEqual([{ anchorId: testTextbookCard.id, cardId: related.id, relation: "same_section", via: testTextbookCard.source.section }]);
    const snapshot: RagSnapshot = { version: 1, knowledgeBaseVersion: "test", status: "matched", retrievalMode: "text",
      vectorStatus: "not_requested", message: "", usedKnowledgeIds: [], retrievalMs: 0, ...expanded };
    expect(ragSnapshotSchema.safeParse(snapshot).success).toBe(true);
    expect(ragSnapshotSchema.safeParse({ ...snapshot, graphLinks: [{ ...expanded.graphLinks[0], via: "错误章节" }] }).success).toBe(false);
  });

  it("groups sections under the same chapter only inside the same textbook", () => {
    const anchor: EvidenceCard = { ...testTextbookCard, source: { ...testTextbookCard.source, section: "第二章 · 第一节 一元函数导数" } };
    const related: EvidenceCard = { ...anchor, id: anchor.id + "-related", sourceId: anchor.sourceId + "-other",
      source: { ...anchor.source, section: "第二章 · 第二节 隐函数求导" }, keywords: ["隐函数求导"] };
    const otherBook = { ...related, id: "db-book-other:implicit", sourceId: "db-book-other:s1",
      source: { ...related.source, textbookId: "db-book-other" } };
    const query = "隐函数求导";
    expect(expandCourseGraph([anchor], [anchor, otherBook], query)).toBeUndefined();
    expect(expandCourseGraph([anchor], [anchor, related, otherBook], query)?.graphLinks).toEqual([
      { anchorId: anchor.id, cardId: related.id, relation: "same_chapter", via: "第二章" },
    ]);
  });

  it("checks saved graph endpoints and reads older snapshots without graph metadata", () => {
    const base: RagSnapshot = { version: 1, knowledgeBaseVersion: "test", status: "matched", retrievalMode: "text",
      vectorStatus: "not_requested", message: "", cards: [bayes, totalProbability], usedKnowledgeIds: [], retrievalMs: 0 };
    const link = courseKnowledgeLinks.find(({ anchorId, cardId }) => anchorId === bayes.id && cardId === totalProbability.id)!;
    expect(ragSnapshotSchema.parse(base).graphLinks).toBeUndefined();
    expect(ragSnapshotSchema.parse({ ...base, status: "not_used", graphLinks: [link] }).graphLinks).toEqual([link]);
    expect(ragSnapshotSchema.safeParse({ ...base, cards: [bayes], graphLinks: [link] }).success).toBe(false);
  });
});
