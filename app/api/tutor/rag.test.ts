// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { retrieveKnowledge } from "@/lib/rag/retrieve";
import { examples } from "@/lib/examples";
import { graphCards, graphQuestion, graphTextbook, testTextbook, testTextbookCard } from "@/testdata/textbook";
import { ragSnapshotSchema } from "@/lib/rag/schema";
import { readTutorProgress, tutorProgressType } from "@/lib/rag/progress";

vi.mock("@server-textbook-store", () => ({
  readServerGraphRows: async () => null,
  readServerCards: async (ids?: string[]) => [
    ...(!ids || ids.includes(testTextbook.id) ? [testTextbookCard] : []),
    ...(ids?.includes(graphTextbook.id) ? graphCards : []),
  ],
}));

vi.mock("@/lib/rag/retrieve", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rag/retrieve")>();
  return { ...actual, retrieveKnowledge: (query: string, options: import("@/lib/rag/retrieve").RetrievalOptions = {}) => actual.retrieveKnowledge(query, { ...options, mode: "text" }) };
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const question = "导数为零的点一定是极值点吗？";
const assessment = { classification: "complete", normalizedQuestion: question, message: "条件完整", missingInformation: [], recommendedMode: "detailed", modeReason: "概念辨析", visualizationUseful: false };
const upstream = (data: unknown) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(data) } }] }));
const request = (enabled = true, textbookIds?: string[], query = question, accept = "application/json") => new NextRequest("http://localhost/api/tutor", { method: "POST", headers: { Authorization: "Bearer mock-key-only", "Content-Type": "application/json", Accept: accept }, body: JSON.stringify({ action: "solve", question: query, mode: "auto", ragEnabled: enabled, textbookIds }) });
async function validAnswer() {
  const snapshot = (await retrieveKnowledge(question)).snapshot;
  const answer = structuredClone(examples[0]);
  answer.normalizedQuestion = question;
  answer.steps[0] = { ...answer.steps[0], knowledgeIds: [snapshot.cards[0].id], citationPurpose: "explain", conditionChecks: [] };
  return answer;
}

describe("RAG generation protocol (mock model, not a quality benchmark)", () => {
  it("shows retrieval for a directly calculated integral without claiming any citations", async () => {
    const query = "设 $C$ 为从 $A(1,0)$ 到 $B(3,4)$ 的不经过原点的光滑曲线，求 $\\int_{C}\\frac{x\\,dx+y\\,dy}{\\sqrt{x^{2}+y^{2}}}$。";
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    const response = await POST(request(true, [testTextbook.id], query, tutorProgressType));
    const received = vi.fn();
    const final = await readTutorProgress(response.body!, received);
    expect(received).toHaveBeenCalledWith({ type: "searching", query });
    expect(received).toHaveBeenCalledWith(expect.objectContaining({ type: "retrieved" }));
    expect(final).toMatchObject({ status: 200, payload: { data: {
      finalAnswerLatex: "4", rag: { usedKnowledgeIds: [], trace: { query } },
    } } });
    expect(model).not.toHaveBeenCalled();
  });

  it("streams the actual search before the answer and attaches verified citations only at completion", async () => {
    const answer = await validAnswer();
    const output = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(upstream(assessment)).mockReturnValueOnce(output.promise));
    const response = await POST(request(true, [testTextbook.id], question, tutorProgressType));
    expect(response.headers.get("content-type")).toBe(tutorProgressType);
    const received = vi.fn();
    const retrieved = Promise.withResolvers<void>();
    const result = readTutorProgress(response.body!, (event) => {
      received(event);
      if (event.type === "retrieved") retrieved.resolve();
    });
    await retrieved.promise;
    expect(received.mock.calls).toEqual([
      [{ type: "searching", query: question }],
      [{ type: "retrieved", snapshot: expect.objectContaining({
        trace: expect.objectContaining({ query: question, database: { cards: 1, keywordHits: 1 } }),
        usedKnowledgeIds: [],
      }) }],
    ]);
    output.resolve(upstream(answer));
    const final = await result;
    expect(final?.status).toBe(200);
    expect(final?.payload.data).toMatchObject({ rag: { usedKnowledgeIds: [testTextbookCard.id] } });
  });

  it("keeps the selected textbook scope in ordinary-answer evidence", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(upstream(assessment)).mockResolvedValueOnce(upstream(await validAnswer()));
    vi.stubGlobal("fetch", fetcher);
    const response = await POST(request(true, [testTextbook.id]));
    const payload = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(response.status).toBe(200);
    expect(payload.data.rag?.textbookIds).toEqual([testTextbook.id]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("rejects an unknown selected textbook without calling the model", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    expect((await POST(request(true, ["not-imported"]))).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("passes actual retrieved knowledge and replaces model-invented snapshots", async () => {
    const answer = { ...await validAnswer(), rag: { source: "invented" } };
    const fetcher = vi.fn().mockResolvedValueOnce(upstream(assessment)).mockResolvedValueOnce(upstream(answer));
    vi.stubGlobal("fetch", fetcher);
    const response = await POST(request());
    const payload = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(response.status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(payload.data.rag?.cards[0].source).toEqual(testTextbookCard.source);
    expect(payload.data.rag?.usedKnowledgeIds).toHaveLength(1);
    const messages = JSON.parse(fetcher.mock.calls[1][1].body).messages;
    expect(messages[1].content).toContain(payload.data.rag!.cards[0].id);
  });
  it("repairs fabricated knowledge IDs within the existing one-repair budget", async () => {
    const good = await validAnswer(); const bad = structuredClone(good);
    bad.steps[0].knowledgeIds = ["MADE-UP"];
    const fetcher = vi.fn().mockResolvedValueOnce(upstream(assessment)).mockResolvedValueOnce(upstream(bad)).mockResolvedValueOnce(upstream(good));
    vi.stubGlobal("fetch", fetcher);
    expect((await POST(request())).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(JSON.parse(fetcher.mock.calls[2][1].body).messages.at(-1).content).toContain("禁止编造引用");
  });
  it("does not expose a persistently invalid citation as a verified result", async () => {
    const bad = await validAnswer(); bad.steps[0].knowledgeIds = ["MADE-UP"];
    const fetcher = vi.fn().mockResolvedValueOnce(upstream(assessment)).mockResolvedValue(upstream(bad));
    vi.stubGlobal("fetch", fetcher);
    const response = await POST(request());
    expect(response.status).toBe(502);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it("keeps the existing no-RAG request path and does not attach fabricated model metadata", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(upstream(assessment)).mockResolvedValueOnce(upstream({ ...examples[0], rag: { invented: true } })));
    const response = await POST(request(false));
    expect(response.status).toBe(200);
    expect((await response.json() as { data: { rag?: unknown } }).data.rag).toBeUndefined();
  });
  it.each([true, false])("passes graph evidence to the solver and records actual citations (cited=%s)", async (cited) => {
    const answer = structuredClone(examples[0]);
    const target = graphCards[1];
    if (cited) answer.steps[0] = { ...answer.steps[0], knowledgeIds: [target.id], citationPurpose: "apply",
      conditionChecks: [{ knowledgeId: target.id, conditionId: "partition", status: "satisfied", evidence: "按互斥且穷尽的来源分类" }] };
    const fetcher = vi.fn().mockResolvedValueOnce(upstream({ ...assessment, normalizedQuestion: graphQuestion })).mockResolvedValueOnce(upstream(answer));
    vi.stubGlobal("fetch", fetcher);

    const response = await POST(request(true, [graphTextbook.id], graphQuestion));
    expect(response.status).toBe(200);
    const payload = await response.json() as { data: { rag: unknown } };
    const snapshot = ragSnapshotSchema.parse(payload.data.rag);
    expect(snapshot.graphLinks).toContainEqual({ anchorId: graphCards[0].id, cardId: target.id, relation: "justification" });
    expect(snapshot.status).toBe(cited ? "matched" : "not_used");
    expect(snapshot.usedKnowledgeIds).toEqual(cited ? [target.id] : []);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetcher.mock.calls[1][1].body).messages[1].content).toContain(JSON.stringify(snapshot.graphLinks));
  });
});
