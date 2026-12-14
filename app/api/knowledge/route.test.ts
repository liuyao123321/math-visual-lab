// @vitest-environment node
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { vi } from "vitest";
import { graphCards, graphQuestion, graphTextbook, testTextbook, testTextbookCard } from "@/testdata/textbook";
import { ragSnapshotSchema } from "@/lib/rag/schema";

const automaticBook = "db-book-test-series";
const seriesSource = { ...testTextbookCard.source, kind: "textbook_pdf" as const, textbookId: automaticBook,
  title: "级数测试教材", fileName: "test-series.pdf", section: "函数项级数", pageNumber: 1, pageEnd: 1, category: "knowledge" as const };
const seriesCards = [
  { ...testTextbookCard, id: `${automaticBook}:uniform`, sourceId: `${automaticBook}:s1`, source: seriesSource,
    title: "一致收敛检验", keywords: ["一致收敛", "函数项级数"], statement: "检查函数项级数的余项。", conditions: [], formulas: [], pitfalls: [] },
  { ...testTextbookCard, id: `${automaticBook}:sum`, sourceId: `${automaticBook}:s1`, source: seriesSource,
    title: "函数项级数的部分和", keywords: ["函数项级数"], statement: "把前 n 项相加，得到部分和。", conditions: [], formulas: [], pitfalls: [] },
];

vi.mock("@server-textbook-store", () => ({
  listServerBooks: async () => [testTextbook],
  readServerGraphRows: async () => null,
  readServerCards: async (ids?: string[]) => [
    ...(!ids || ids.includes(testTextbook.id) ? [testTextbookCard] : []),
    ...(ids?.includes(graphTextbook.id) ? graphCards : []),
    ...(ids?.includes(automaticBook) ? seriesCards : []),
  ],
}));

const request = (body: unknown) => new NextRequest("http://localhost/api/knowledge", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
describe("public course retrieval", () => {
  it("returns chapter metadata without needing a generation key", async () => {
    expect((await (await GET()).json() as { count: number }).count).toBe(testTextbook.count);
  });
  it("retrieves real course cards with no model-generation call", async () => {
    const response = await POST(request({ query: "费马定理适用条件", mode: "text" }));
    expect(response.status).toBe(200);
    const payload = await response.json() as { data: { status: string; cards: unknown[] } };
    expect(payload.data.status).toBe("matched");
    expect(payload.data.cards.length).toBeGreaterThan(0);
  });
  it("rejects empty, overlong and malformed queries", async () => {
    for (const body of [{ query: "" }, { query: "x".repeat(2001) }, null]) expect((await POST(request(body))).status).toBe(400);
  });
  it("publishes the real textbook catalog and scopes retrieval to the chosen source set", async () => {
    const catalog = await (await GET()).json() as { textbooks: Array<{ id: string; count: number; coverage: string }> };
    expect(catalog.textbooks.map(({ id }) => id)).toEqual([testTextbook.id]);
    expect(catalog.textbooks[0].count).toBe(testTextbook.count);
    const response = await POST(request({ query: "费马定理适用条件", mode: "text", textbookIds: [catalog.textbooks[0].id] }));
    const payload = await response.json() as { data: { textbookIds: string[]; cards: Array<{ source: { title: string } }> } };
    expect(response.status).toBe(200);
    expect(payload.data.textbookIds).toEqual([catalog.textbooks[0].id]);
    expect(payload.data.cards.map((card) => card.source.title)).toEqual([testTextbook.title]);
  });
  it("does not silently substitute all textbooks for an unknown or empty choice", async () => {
    for (const textbookIds of [["missing"], ["openstax-calculus-1"], []]) {
      expect((await POST(request({ query: "导数定义", textbookIds }))).status).toBe(400);
    }
  });
  it("expands by default within the selected textbook and allows a plain-search baseline", async () => {
    const search = async (textbookIds: string[], expandGraph?: boolean) => {
      const response = await POST(request({ query: graphQuestion, mode: "text", textbookIds, expandGraph }));
      expect(response.status).toBe(200);
      const payload = await response.json() as { data: unknown };
      return ragSnapshotSchema.parse(payload.data);
    };
    const baseline = await search([graphTextbook.id], false);
    expect(baseline.cards.map(({ id }) => id)).toEqual([graphCards[0].id]);
    expect(baseline.graphLinks).toBeUndefined();
    const expanded = await search([graphTextbook.id]);
    expect(expanded.cards.map(({ id }) => id)).toEqual(graphCards.map(({ id }) => id));
    expect(expanded.graphLinks).toEqual([
      { anchorId: graphCards[0].id, cardId: graphCards[1].id, relation: "justification" },
      { anchorId: graphCards[0].id, cardId: graphCards[2].id, relation: "prerequisite" },
    ]);
    expect(expanded.usedKnowledgeIds).toEqual([]);
    expect(await search([testTextbook.id], true)).toMatchObject({ status: "no_match", cards: [] });
  });
  it("includes a source-linked automatic neighbor from a newly imported textbook with no curated relations", async () => {
    const response = await POST(request({ query: "一致收敛", textbookIds: [automaticBook], mode: "text" }));
    const payload = await response.json() as { data: unknown };
    expect(response.status).toBe(200);
    const snapshot = ragSnapshotSchema.parse(payload.data);
    expect(snapshot.cards.map(({ id }) => id)).toEqual(seriesCards.map(({ id }) => id));
    expect(snapshot.graphLinks).toEqual([{ anchorId: seriesCards[0].id, cardId: seriesCards[1].id, relation: "shared_topic", via: "函数项级数" }]);
  });
});
