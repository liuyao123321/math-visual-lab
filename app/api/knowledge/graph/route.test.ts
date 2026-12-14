// @vitest-environment node
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { GET as getConcept } from "../concepts/route";
import { readTextbookTutorLinks, recommendTextbookGraphStarts, type readTextbookGraph, type searchTextbookGraph, type TextbookGraphQuery } from "@/lib/textbook-graph";
import { retrieveKnowledge } from "@/lib/rag/retrieve";
import type { EvidenceCard } from "@/lib/rag/schema";
import { textbookRelationsDdl } from "@/lib/textbook-relations-ddl.mjs";
import { textbookConceptsDdl, normalizeConceptTerm } from "@/lib/textbook-concepts-ddl.mjs";
import type { TextbookConceptData, searchTextbookConcepts } from "@/lib/textbook-concepts";
import { graphCards, graphQuestion, testTextbookCard } from "@/testdata/textbook";

let db: DatabaseSync;
const [bayes, totalProbability, conditionalProbability] = graphCards;
const otherBook = testTextbookCard;
const basis = "checked_card_content";
const rationale = "用于验证跨教材查询的测试关系。";

vi.mock("@server-textbook-store", () => ({
  readServerGraphRows: async ({ sql, params }: TextbookGraphQuery) => db.prepare(sql).all(...params),
  readServerCards: async (ids?: string[]) => [...graphCards, otherBook].filter(({ source }) => !ids ||
    ("textbookId" in source && ids.includes(source.textbookId))),
}));

function insertCard(card: EvidenceCard) {
  const { source } = card;
  if (!("kind" in source) || source.kind !== "textbook_pdf") throw new Error("Expected test PDF source");
  db.prepare("INSERT OR IGNORE INTO textbook VALUES (?, ?, ?, 10)").run(source.textbookId, source.title, "测试科目");
  db.prepare("INSERT OR IGNORE INTO textbook_section VALUES (?, ?, ?, 1, 10)").run(card.sourceId, source.textbookId, source.section);
  db.prepare("INSERT INTO textbook_card VALUES (?, ?, ?, ?, ?, ?)")
    .run(card.id, card.sourceId, source.pageNumber, source.pageEnd, source.category, JSON.stringify(card));
}

function insertEdge(from: EvidenceCard, to: EvidenceCard, relation: string) {
  db.prepare("INSERT INTO textbook_relation VALUES (?, ?, ?, ?, ?)").run(from.id, to.id, relation, basis, rationale);
}

const request = (params: Record<string, string>) => GET(new NextRequest(`http://localhost/api/knowledge/graph?${new URLSearchParams(params)}`));
type GraphData = Extract<Awaited<ReturnType<typeof readTextbookGraph>>, { status: "ok" }>["data"];
type SearchData = NonNullable<Awaited<ReturnType<typeof searchTextbookGraph>>>;

async function responseData<Data>(response: Response) {
  return (await response.json() as { data: Data }).data;
}

beforeEach(() => {
  db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  db.exec(readFileSync(new URL("../../../../tools/textbook-ingest/cloudflare-schema.sql", import.meta.url), "utf8"));
  db.exec(textbookRelationsDdl);
  [...graphCards, otherBook].forEach(insertCard);
  insertEdge(bayes, totalProbability, "uses");
  insertEdge(totalProbability, otherBook, "illustrates");
  insertEdge(totalProbability, bayes, "parallel_treatment");
});

afterEach(() => db.close());

describe("textbook graph API", () => {
  it("opens outgoing and incoming relations with original direction, provenance and distances", async () => {
    const response = await request({ focus: bayes.id, depth: "2" });
    expect(response.status).toBe(200);
    const data = await responseData<GraphData>(response);
    expect(data.nodes.map(({ id, distance }) => [id, distance])).toEqual([
      [bayes.id, 0], [totalProbability.id, 1], [otherBook.id, 2],
    ]);
    expect(data.edges).toHaveLength(3);
    expect(data.edges).toContainEqual({ from: totalProbability.id, to: bayes.id, relation: "parallel_treatment", basis, rationale });
    expect(data.nodes[2].source).toEqual(otherBook.source);
    expect(data.truncated).toBe(false);
    const firstHop = await responseData<GraphData>(await request({ focus: bayes.id }));
    expect(firstHop.nodes).toHaveLength(2);
  });

  it("finds published cards by title or keyword with optional textbook scope", async () => {
    const nodesFor = async (params: Record<string, string>) => (await responseData<SearchData>(await request(params))).nodes;
    expect(await nodesFor({ q: "驻点" })).toMatchObject([{ id: otherBook.id }]);
    expect(await nodesFor({ q: "贝叶斯", textbookId: "db-book-test-calculus" })).toEqual([]);
    expect(await nodesFor({ q: "%" })).toEqual([]);
  });

  it("recommends by distinct published neighbors, with reciprocal edges counted once and textbook scoping", async () => {
    const draft = { ...otherBook, id: `${otherBook.id}-draft`, reviewStatus: "draft" as const };
    insertCard(draft);
    insertEdge(bayes, draft, "requires");
    const singleBook = await recommendTextbookGraphStarts("db-book-test-calculus");
    expect(singleBook).toMatchObject([{ id: otherBook.id, connections: 1 }]);
    const starts = await recommendTextbookGraphStarts();
    expect(starts?.[0]).toMatchObject({ id: totalProbability.id, connections: 2 });
    expect(starts?.find(({ id }) => id === bayes.id)).toMatchObject({ connections: 1 });
    expect(starts?.some(({ id }) => id === draft.id || id === conditionalProbability.id)).toBe(false);
  });

  it("rejects missing or invalid input and handles unavailable relationship storage", async () => {
    expect((await request({})).status).toBe(400);
    expect((await request({ focus: bayes.id, depth: "3" })).status).toBe(400);
    expect((await request({ focus: "missing" })).status).toBe(404);
    db.exec("DROP TABLE textbook_relation");
    expect((await request({ focus: bayes.id })).status).toBe(503);
    expect(await recommendTextbookGraphStarts()).toBeNull();
    expect((await request({ q: "贝叶斯" })).status).toBe(200);
    expect(await readTextbookTutorLinks([bayes.id])).toBeUndefined();
  });

  it("limits dense neighborhoods without returning edges to omitted nodes", async () => {
    for (let index = 0; index < 42; index++) {
      const card = { ...otherBook, id: `${otherBook.id}-${index}` };
      insertCard(card);
      insertEdge(bayes, card, "requires");
    }
    const data = await responseData<GraphData>(await request({ focus: bayes.id, depth: "2" }));
    const ids = new Set(data.nodes.map(({ id }) => id));
    expect(ids.size).toBe(40);
    expect(data.truncated).toBe(true);
    expect(data.edges.every(({ from, to }) => ids.has(from) && ids.has(to))).toBe(true);
  });

  it("uses stored outgoing relationships in scoped RAG retrieval", async () => {
    const { snapshot } = await retrieveKnowledge(graphQuestion, { mode: "text", expandGraph: true });
    expect(snapshot.graphLinks).toEqual([{ anchorId: bayes.id, cardId: totalProbability.id, relation: "justification" }]);
    expect(snapshot.cards.some(({ id }) => id === conditionalProbability.id)).toBe(false);
  });
});

describe("textbook concept API", () => {
  const first = "fixture-first";
  const second = "fixture-second";
  const get = (params: Record<string, string>) => getConcept(new NextRequest(`http://localhost/api/knowledge/concepts?${new URLSearchParams(params)}`));
  type ConceptResults = NonNullable<Awaited<ReturnType<typeof searchTextbookConcepts>>>;

  function seedConcepts() {
    db.exec(textbookConceptsDdl);
    const concept = db.prepare("INSERT INTO textbook_concept VALUES (?, ?, ?)");
    concept.run(first, "验收概念甲", "测试适用范围甲");
    concept.run(second, "验收概念乙", "测试适用范围乙");
    const alias = db.prepare("INSERT INTO textbook_concept_alias VALUES (?, ?, ?)");
    for (const [id, term] of [[first, "验收概念甲"], [first, "同名术语"], [first, "Test Alias"],
      [second, "验收概念乙"], [second, "同名术语"], [second, "同名术语补充"]]) {
      alias.run(id, normalizeConceptTerm(term), term);
    }
    const card = db.prepare("INSERT INTO textbook_concept_card VALUES (?, ?, ?, ?)");
    card.run(first, bayes.id, "definition", rationale);
    card.run(first, otherBook.id, "application", rationale);
    card.run(second, otherBook.id, "definition", rationale);
    db.prepare("INSERT INTO textbook_concept_relation VALUES (?, ?, ?, ?)").run(first, second, "uses", rationale);
  }

  it("resolves full-width and spaced aliases and preserves all exact senses of a shared term", async () => {
    seedConcepts();
    const results = async (q: string) => responseData<ConceptResults>(await get({ q }));
    expect(await results("ＴＥＳＴ　Ａｌｉａｓ")).toMatchObject({ match: "exact", concepts: [{ id: first, bookCount: 2 }] });
    const shared = await results("同名术语");
    expect(shared.match).toBe("exact");
    expect(shared.concepts.map(({ id }) => id).sort()).toEqual([first, second]);
    expect(await results("同名术语补")).toMatchObject({ match: "partial", concepts: [{ id: second }] });
  });

  it("returns original evidence and conditions, directed concept edges, and graph links", async () => {
    seedConcepts();
    const concept = await responseData<TextbookConceptData>(await get({ id: first }));
    expect(concept.aliases).toContain("Test Alias");
    expect(concept.sources).toEqual([{ card: bayes, role: "definition", rationale }, { card: otherBook, role: "application", rationale }]);
    expect(concept.relations).toMatchObject([{ from: first, to: second, relation: "uses", rationale }]);
    const reverse = await responseData<TextbookConceptData>(await get({ id: second }));
    expect(reverse.relations[0]).toEqual(concept.relations[0]);
    const graph = await responseData<GraphData>(await request({ focus: bayes.id }));
    expect(graph.nodes[0].concepts).toEqual([{ id: first, name: "验收概念甲", role: "definition" }]);
  });

  it("returns real paper questions at concept and published definition card scope", async () => {
    seedConcepts();
    const id = "jacobian-matrix";
    db.prepare("INSERT INTO textbook_concept VALUES (?, ?, ?)").run(id, "雅可比矩阵", "测试适用范围");
    db.prepare("INSERT INTO textbook_concept_card VALUES (?, ?, ?, ?)").run(id, bayes.id, "definition", rationale);
    const concept = await responseData<TextbookConceptData>(await get({ id }));
    const graph = await responseData<GraphData>(await request({ focus: bayes.id }));
    expect(concept.practice).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: "bupt-yuan-analysis-2024-spring-final:pdf-question:二-1", solveHref: expect.stringContaining("/solve?draft=1#") }),
    ]));
    expect(graph.nodes[0].practice).toEqual([
      expect.objectContaining({ key: "bupt-analysis-2026-spring-midterm:question:i-6" }),
    ]);
  });

  it("keeps the card graph available before concept migration and hides edges to concepts without live sources", async () => {
    expect((await get({ id: first })).status).toBe(503);
    expect((await request({ focus: bayes.id })).status).toBe(200);
    seedConcepts();
    expect((await get({ id: "missing" })).status).toBe(404);
    expect((await get({ id: first, q: "有歧义的参数" })).status).toBe(400);
    db.prepare("DELETE FROM textbook_card WHERE id=?").run(otherBook.id);
    const concept = await responseData<TextbookConceptData>(await get({ id: first }));
    expect(concept.sources).toHaveLength(1);
    expect(concept.relations).toEqual([]);
  });
});
