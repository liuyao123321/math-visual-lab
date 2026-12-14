import links from "@/data/practice/textbook-question-links.json";
import concepts from "@/docs/textbook-graph/concepts.json";
import { describe, expect, it } from "vitest";
import { paperDocuments } from "./knowledge-library";
import { publicPracticeArchives } from "./public-practice-archives";
import { textbookPracticeForCard, textbookPracticeForConcept } from "./textbook-practice";

describe("curated textbook practice links", () => {
  it("resolves every curated link against an original paper question and its known concept", () => {
    const papers = new Map(paperDocuments([], publicPracticeArchives).map((paper) => [paper.id, paper]));
    const knownConcepts = new Set(concepts.concepts.map(({ id }) => id));
    const keys = new Set<string>();
    for (const { paperId, kind, questionId, conceptIds, cardIds } of links) {
      const key = `${paperId}:${kind}:${questionId}`;
      expect(keys.has(key), key).toBe(false);
      keys.add(key);
      expect(paperId).not.toBe("calculus-intake-demo");
      const paper = papers.get(paperId);
      const id = kind === "pdf-question" ? `pdf-question:${questionId}` : questionId;
      const node = paper?.nodes.find((node) => node.kind === kind && node.id === id);
      expect(!!(conceptIds?.length || cardIds?.length), key).toBe(true);
      expect(node, key).toBeDefined();
      if (node?.kind !== "question" && node?.kind !== "pdf-question") throw new Error(key);
      const matches = [
        ...(conceptIds ?? []).map((id) => {
          expect(knownConcepts.has(id), id).toBe(true);
          return textbookPracticeForConcept(id);
        }),
        ...(cardIds ?? []).map((id) => textbookPracticeForCard(id)),
      ];
      for (const result of matches) {
        const item = result.find((question) => question.key === key);
        expect(item, key).toBeDefined();
        const solve = new URL(item!.solveHref, "http://localhost");
        expect(solve.pathname).toBe("/solve");
        const draft = new URLSearchParams(solve.hash.slice(1)).get("question");
        if (node.kind === "question") {
          expect(node.question.original?.stem, key).toBeTruthy();
          expect(draft?.startsWith(node.question.original!.stem), key).toBe(true);
        } else {
          expect(draft?.startsWith(node.question.stem), key).toBe(true);
          expect(item?.pdfHref, key).toBe(node.pdfUrl);
          expect(item?.pdfHref, key).toMatch(/#page=\d+$/);
        }
      }
    }
  });

  it("merges specific card links with core concept links, preserving a single copy of each question", () => {
    const concept = { id: "jacobian-matrix", name: "雅可比矩阵", role: "definition" as const };
    const id = "db-book-engineering-analysis-2:ch5-jacobian-matrix";
    const direct = textbookPracticeForCard(id);
    const inherited = textbookPracticeForCard(id, [concept]);
    expect(direct.length).toBeGreaterThan(0);
    expect(inherited).toEqual(expect.arrayContaining(direct));
    expect(inherited).toEqual(expect.arrayContaining([...textbookPracticeForConcept(concept.id)]));
    expect(inherited).toHaveLength(new Set(inherited.map(({ key }) => key)).size);
    expect(textbookPracticeForCard("other", [{ ...concept, role: "application" }])).toEqual([]);
    expect(textbookPracticeForConcept("unmapped")).toEqual([]);
  });

  it("keeps explicitly scoped questions on their checked cards", () => {
    const concept = { id: "jacobian-measure-factor", name: "雅可比因子", role: "treatment" as const };
    const planar = textbookPracticeForCard("db-book-engineering-analysis-2:ch6-jacobian-2d", [concept]);
    const spatial = textbookPracticeForCard("db-book-engineering-analysis-2:ch6-jacobian-3d", [concept]);
    expect(planar).toHaveLength(4);
    expect(spatial).toHaveLength(2);
    expect(planar.some(({ key }) => spatial.some((question) => question.key === key))).toBe(false);
    expect(textbookPracticeForConcept(concept.id)).toEqual(expect.arrayContaining([...planar, ...spatial]));
  });
});
