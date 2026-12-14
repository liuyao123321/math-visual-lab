// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/tutor/route";
import { examples } from "@/lib/examples";
import { defaultSettings } from "@/lib/storage";
import { exampleMethods } from "@/lib/alternative-methods";
import { readTutorProgress, solveProgressHeader, tutorProgressType, type SolveProgress } from "@/lib/rag/progress";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

const upstream = (data: unknown) => new Response(JSON.stringify({ choices: [{ message: { content: typeof data === "string" ? data : JSON.stringify(data) } }] }), { status: 200 });
const completeAssessment = {
  classification: "complete", normalizedQuestion: examples[0].normalizedQuestion,
  message: "题目完整。", missingInformation: [], recommendedMode: "visual",
  modeReason: "观察函数零点与顶点有助理解。", visualizationUseful: true,
};
// These cases exercise model graph validation independently of local polynomial recognition.
const modelGraphQuestion = "在区间 [-2,6] 内讨论 f(x)=x^2-4x+3 的零点和顶点。";
const rankQuestion = "当 $s$ 等于几时，矩阵 $\\begin{pmatrix}12&1&1&2\\\\5&4&3&2\\\\9&5&2&s\\\\8&6&7&1\\end{pmatrix}$ 的秩为 3？";
const radialIntegralQuestion = "设 \\(C\\) 是从 \\(A(1,0)\\) 到 \\(B(3,4)\\) 的不经过原点的光滑曲线，求 \\(\\int_C\\frac{x\\,dx+y\\,dy}{\\sqrt{x^2+y^2}}\\)。";
const rankStep = {
  id: "rank-check", title: "解出参数并验证秩",
  explanation: "按第四列展开行列式。第 1、2、4 行与前 3 列形成的三阶子式为 107，所以矩阵的秩至少为 3。",
  formulas: ["\\det A=470-107s", "470-107s=0\\implies s=\\frac{470}{107}"],
  basis: "秩等于最高阶非零子式的阶数。",
};
const rankSolution = {
  ...examples[0], normalizedQuestion: rankQuestion, subject: "线性代数", topics: ["矩阵的秩"], steps: [rankStep],
  finalAnswerLatex: "s=\\frac{470}{107}", visualization: undefined,
};
const rankAssessment = { ...completeAssessment, normalizedQuestion: rankQuestion,
  recommendedMode: "detailed", modeReason: "需要计算行列式并验证三阶子式。", visualizationUseful: false };
const solveMock = (data: unknown) => vi.fn().mockResolvedValueOnce(upstream(completeAssessment)).mockResolvedValue(upstream(data));
const requestFor = (body: unknown, provider?: string) => new NextRequest("http://localhost/api/tutor", { method: "POST", headers: { Authorization: "Bearer sk-test-only", "Content-Type": "application/json", ...(provider ? { "X-MathLab-Provider": provider } : {}) }, body: JSON.stringify(body) });
const payloadOf = async (response: Response) => await response.json() as { code: string; data: { methods: unknown[]; questions: unknown[]; warnings: unknown[] } };

describe("POST /api/tutor", () => {
  function progressive(question: string) {
    const request = requestFor({ action: "solve", question, mode: "auto" }, "deepseek");
    request.headers.set("accept", tutorProgressType);
    request.headers.set(solveProgressHeader, "1");
    return POST(request);
  }

  it.each([
    ["A(1,0)", "B(3,4)", "4"],
    ["A(3,4)", "B(1,0)", "-4"],
    ["A(-1,0)", "B(1,0)", "0"],
    ["A(-1,0)", "B(1,1)", "\\sqrt{2}-1"],
  ])("solves the radial line integral from %s to %s without model output", async (start, end, answer) => {
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    const question = radialIntegralQuestion.replace("A(1,0)", start).replace("B(3,4)", end);
    const response = await progressive(question);
    const result = await readTutorProgress(response.body!);
    expect(result).toMatchObject({ status: 200, payload: { data: {
      status: "solved", subject: "高等数学", normalizedQuestion: question, finalAnswerLatex: answer,
      steps: [
        { formulas: expect.arrayContaining(["dr=\\frac{x\\,dx+y\\,dy}{\\sqrt{x^2+y^2}}"]) },
        { title: "计算终点与起点的距离差" },
      ],
    } } });
    expect(model).not.toHaveBeenCalled();
  });

  it.each([
    radialIntegralQuestion.replace("不经过原点的", ""),
    radialIntegralQuestion.replace("A(1,0)", "A(0,0)"),
    radialIntegralQuestion.replace("x\\,dx+", "y\\,dx+"),
    radialIntegralQuestion.replace("\\int_C", "\\int_D"),
    radialIntegralQuestion + "并画出曲线。",
  ])("leaves a different or underspecified integral to the tutor model (%s)", async (question) => {
    const model = vi.fn().mockResolvedValueOnce(upstream({
      ...completeAssessment, normalizedQuestion: question, classification: "incomplete", missingInformation: ["需核对曲线条件"],
    }));
    vi.stubGlobal("fetch", model);
    const response = await POST(requestFor({ action: "solve", question, mode: "auto" }));
    expect(await response.json()).toMatchObject({ data: { status: "needs_more_info" } });
    expect(model).toHaveBeenCalledTimes(1);
  });

  it("streams a validated step before the remaining bytes, with one call for a simple equation", async () => {
    const question = "解方程 x+1=0";
    const step = { id: "s1", title: "移项", explanation: "等式两边同时减一。", formulas: ["x=\\frac{-1}{1}"] };
    const start = '{"status":"solved","steps":[' + JSON.stringify(step);
    const rest = '],"id":"x","normalizedQuestion":"解方程 x+1=0","subject":"其他","questionType":"方程","topics":["等式"],"difficulty":"基础","finalAnswerLatex":"x=-1"}';
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({ start(controller) { stream = controller; } });
    const model = vi.fn().mockResolvedValue(new Response(body, { headers: { "Content-Type": "text/event-stream" } }));
    vi.stubGlobal("fetch", model);
    const response = await progressive(question);
    const events: SolveProgress[] = [];
    const done = readTutorProgress(response.body!, undefined, (event) => events.push(event));
    const delta = (content: string) => encoder.encode("data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\r\n\r\n");
    for (const byte of delta(start.slice(0, -2))) stream.enqueue(Uint8Array.of(byte));
    stream.enqueue(delta(start.slice(-2)));
    await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ type: "step", step: expect.objectContaining(step) })));
    stream.enqueue(delta(rest));
    stream.enqueue(encoder.encode("data: [DONE]\n\n"));
    stream.close();
    expect(await done).toMatchObject({ status: 200, payload: { data: { finalAnswerLatex: "x=-1" } } });
    expect(model).toHaveBeenCalledTimes(1);
    expect(JSON.parse(model.mock.calls[0][1].body).stream).toBe(true);
    expect(events.filter((event) => event.type === "timing").map((item) => item.stage)).toEqual(["assessment", "generation"]);
  });

  it("clears provisional steps on validation retry and retains final validation", async () => {
    const model = vi.fn().mockResolvedValueOnce(upstream({ ...examples[0], steps: [] }))
      .mockResolvedValueOnce(upstream({ ...examples[0], steps: [] }));
    vi.stubGlobal("fetch", model);
    const response = await progressive("1+1");
    const events: SolveProgress[] = [];
    const result = await readTutorProgress(response.body!, undefined, (event) => events.push(event));
    expect(events).toContainEqual({ type: "retry" });
    expect(result?.status).toBe(502);
    expect(events.some((e) => e.type === "answer")).toBe(false);
    expect(model).toHaveBeenCalledTimes(2);
  });

  it("releases the checked answer while the graph request is still pending", async () => {
    const graph = Promise.withResolvers<Response>();
    const model = vi.fn().mockResolvedValueOnce(upstream(completeAssessment))
      .mockResolvedValueOnce(upstream({ ...examples[0], visualization: undefined }))
      .mockReturnValueOnce(graph.promise);
    vi.stubGlobal("fetch", model);
    const response = await progressive(modelGraphQuestion);
    const events: SolveProgress[] = [];
    const done = readTutorProgress(response.body!, undefined, (event) => events.push(event));
    await vi.waitFor(() => expect(events.some((e) => e.type === "answer")).toBe(true));
    const early = events.find((e) => e.type === "answer");
    expect(early?.solution.visualization).toBeUndefined();
    expect(early?.solution.finalAnswerLatex).toBe(examples[0].finalAnswerLatex);
    graph.resolve(upstream({ visualization: examples[0].visualization, steps: [{ id: examples[0].steps[0].id, visualLayerIds: ["curve"] }] }));
    expect(await done).toMatchObject({ status: 200, payload: { data: { id: early?.solution.id, visualization: { kind: "cartesian" } } } });
    expect(events.at(-1)).toMatchObject({ type: "timing", stage: "graph" });
  });

  it("retries a test-paper variant that merely rewords the numbers and returns a valid changed version", async () => {
    const source = { id: "s1", kind: "bank", question: "求函数 $f(x)=3x$ 在 $x=2$ 处的值。", topics: ["函数求值"] };
    const candidate = { sourceId: source.id, question: "计算 $f(2)$，其中 $f(x)=3x$。", answerLatex: "6",
      hint: "将自变量代入函数。", topics: source.topics, expectedConcepts: ["代入求值"], difficulty: "基础",
      choices: { options: ["$3$", "$5$", "$6$", "$9$"], correct: "C" } };
    const revised = { ...candidate, question: "计算 $f(3)$，其中 $f(x)=4x$。", answerLatex: "12",
      choices: { options: ["$4$", "$7$", "$12$", "$16$"], correct: "C" } };
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream({ questions: [candidate] })).mockResolvedValueOnce(upstream({ questions: [revised] }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "practice-variants", sources: [source] }));
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((await payloadOf(response)).data.questions).toEqual([revised]);
  });

  it("explains when the shared GLM key has not been configured", async () => {
    vi.stubEnv("MATHLAB_FREE_GLM_API_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(new NextRequest("http://localhost/api/tutor", { method: "POST" }));
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "missing_key", message: expect.stringContaining("本站免费答疑尚未配置") });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the site GLM key for the default route and rate-limits anonymous calls", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-17T01:02:00Z"));
    vi.stubEnv("MATHLAB_FREE_GLM_API_KEY", "site-fixture-key");
    const fetchMock = vi.fn(async () => upstream(exampleMethods(examples[0].id)));
    vi.stubGlobal("fetch", fetchMock);
    const request = () => new NextRequest("http://localhost/api/tutor", { method: "POST", body: JSON.stringify({ action: "multi-method", sourceQuestion: examples[0].normalizedQuestion }) });
    for (let count = 0; count < 6; count += 1) {
      const response = await POST(request());
      expect(response.status).toBe(200);
      expect(await response.text()).not.toContain("site-fixture-key");
    }
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(fetchMock).toHaveBeenCalledWith("https://open.bigmodel.cn/api/paas/v4/chat/completions", expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer site-fixture-key" }),
      body: expect.stringContaining('"model":"glm-4.7-flash"'),
    }));
    const blocked = await POST(request());
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBe("60");
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect((await POST(requestFor({ action: "multi-method", sourceQuestion: examples[0].normalizedQuestion }, "glm"))).status).toBe(200);
  });

  it("rejects arbitrary Qwen hosts and distinguishes free quota exhaustion from an invalid key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ error: { code: "AllocationQuota.FreeTierOnly" } }, { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);
    const makeRequest = (workspace: string) => new NextRequest("http://localhost/api/tutor", {
      method: "POST", headers: { Authorization: "Bearer user-fixture-key", "X-MathLab-Provider": "qwen", "X-MathLab-Qwen-Workspace": workspace },
      body: JSON.stringify({ action: "multi-method", sourceQuestion: examples[0].normalizedQuestion }),
    });
    expect((await POST(makeRequest("llm-a.example.com/path"))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    const response = await POST(makeRequest("llm-demo123"));
    expect(response.status).toBe(402);
    expect((await payloadOf(response)).code).toBe("free_quota_exhausted");
    expect(fetchMock.mock.calls[0][0]).toBe("https://llm-demo123.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ model: "qwen3.8-flash", enable_thinking: false, response_format: { type: "json_object" } });
    expect(body.thinking).toBeUndefined();
  });
  it("routes Kimi requests and retries using the supported reasoning and token parameters", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream("bad JSON")).mockResolvedValueOnce(upstream(exampleMethods(examples[0].id)));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "multi-method", sourceQuestion: examples[0].normalizedQuestion }, "kimi"));
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe("https://api.moonshot.cn/v1/chat/completions");
      expect(init.headers.Authorization).toBe("Bearer sk-test-only");
      const body = JSON.parse(init.body);
      expect(body).toMatchObject({ model: "kimi-k3.1-pro", reasoning_effort: "low", max_completion_tokens: 6000 });
      expect(body.thinking).toBeUndefined();
      expect(body.messages.some((message: { role: string }) => message.role === "assistant")).toBe(false);
    }
  });

  it("rejects an unknown provider before calling an upstream service", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: "x+1=0" }, "constructor"));
    expect(response.status).toBe(400);
    expect((await payloadOf(response)).code).toBe("invalid_provider");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("repairs invalid formulas embedded in explanation text", async () => {
    const valid = exampleMethods(examples[0].id)!;
    const invalid = structuredClone(valid);
    invalid.methods[0].steps[0].explanation = String.raw`使用 \(\unknowncommand{1}\)。`;
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream(invalid)).mockResolvedValueOnce(upstream(valid));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "multi-method", sourceQuestion: examples[0].normalizedQuestion }));
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects JSON control-character corruption instead of silently displaying rac", async () => {
    const invalid = structuredClone(exampleMethods(examples[0].id)!);
    invalid.methods[0].answerLatex = "\frac{1}{2}";
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(upstream(invalid))));
    const response = await POST(requestFor({ action: "multi-method", sourceQuestion: examples[0].normalizedQuestion }));
    expect(response.status).toBe(502);
  });
  it("repairs an invalid formula once before exposing multiple solutions", async () => {
    const valid = exampleMethods(examples[0].id)!;
    const invalid = structuredClone(valid);
    invalid.methods[0].answerLatex = "\\notARealMathCommand{";
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream(invalid)).mockResolvedValueOnce(upstream(valid));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "multi-method", sourceQuestion: examples[0].normalizedQuestion }));
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((await payloadOf(response)).data.methods).toHaveLength(2);
  });

  it("rejects repeated invalid JSON with a safe error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(upstream("not JSON"))));
    const response = await POST(requestFor({ action: "multi-method", sourceQuestion: examples[0].normalizedQuestion }));
    expect(response.status).toBe(502);
    expect((await payloadOf(response)).code).toBe("invalid_model_output");
  });

  it("repairs a paper whose question count differs from the request", async () => {
    const question = { id: "q1", question: "计算定积分", hint: "先求原函数", answerLatex: "1", topics: ["定积分"], difficulty: "基础", expectedConcepts: ["原函数"] };
    const paper = { title: "专项模拟", rationale: "针对积分错题", questions: Array.from({ length: 4 }, (_, index) => ({ ...question, id: `q${index}` })) };
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream(paper)).mockResolvedValueOnce(upstream({ ...paper, questions: paper.questions.slice(0, 3) }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "generate-paper", count: 3, sources: [{ question: "计算从0到1的定积分", topics: ["积分"], errorReason: "忘记上下限" }] }));
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((await payloadOf(response)).data.questions).toHaveLength(3);
  });

  it("passes material images and explicit uncertainty warnings without treating them as instructions", async () => {
    const fetchMock = vi.fn().mockResolvedValue(upstream({ title: "试卷", summary: "有模糊公式", topics: ["导数"], questions: [], warnings: ["请补充第二题的条件"] }));
    vi.stubGlobal("fetch", fetchMock);
    const image = "data:image/png;base64,iVBORw0KGgo=";
    const response = await POST(requestFor({ action: "analyze-material", text: "以下资料含有数学题目，请识别", images: [image] }));
    expect(response.status).toBe(200);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.messages[0].content).toContain("待分析数据");
    expect(body.messages[1].content).toContainEqual({ type: "image_url", image_url: { url: image, detail: "original" } });
    expect((await payloadOf(response)).data.warnings).toHaveLength(1);
  });

  it("reaches DeepSeek authentication with a Workers-compatible redirect policy", async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      if (init.redirect === "error") throw new TypeError("Invalid redirect value");
      return new Response(null, { status: 401 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: "x+1=0", mode: "concise" }, "deepseek"));
    expect(fetchMock).toHaveBeenCalledWith("https://api.deepseek.com/chat/completions", expect.objectContaining({ redirect: "manual" }));
    expect(response.status).toBe(401);
    expect((await payloadOf(response)).code).toBe("invalid_key");
  });

  it.each([302, 307, 308])("rejects upstream %i without following or exposing the target", async (status) => {
    const redirect = "https://untrusted.invalid/target";
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status, headers: { Location: redirect } }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: "x+1=0", mode: "concise" }, "deepseek"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].redirect).toBe("manual");
    expect(response.status).toBe(502);
    expect(response.headers.has("Location")).toBe(false);
    const payload = await payloadOf(response);
    expect(payload.code).toBe("upstream_error");
    expect(JSON.stringify(payload)).not.toContain(redirect);
  });

  it.each([[429, "rate_limited"], [503, "upstream_error"]])("maps upstream %i without leaking response details", async (status, code) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("private provider detail", { status })));
    const response = await POST(requestFor({ action: "multi-method", sourceQuestion: examples[0].normalizedQuestion }));
    const payload = await payloadOf(response);
    expect(payload.code).toBe(code);
    expect(JSON.stringify(payload)).not.toContain("private provider detail");
  });

  it("handles empty replies and aborted requests", async () => {
    const emptyMock = vi.fn().mockImplementation(() => Promise.resolve(upstream("")));
    vi.stubGlobal("fetch", emptyMock);
    let response = await POST(requestFor({ action: "multi-method", sourceQuestion: examples[0].normalizedQuestion }));
    expect((await payloadOf(response)).code).toBe("empty_response");
    expect(emptyMock).toHaveBeenCalledTimes(2);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("aborted", "AbortError")));
    response = await POST(requestFor({ action: "multi-method", sourceQuestion: examples[0].normalizedQuestion }));
    expect(response.status).toBe(504);
    expect((await payloadOf(response)).code).toBe("timeout");
  });
  it("rejects requests without an API key", async () => {
    const request = new NextRequest("http://localhost/api/tutor", { method: "POST", body: JSON.stringify({ action: "solve", question: "求 x+1=0", mode: "concise" }) });
    const response = await POST(request);
    expect(response.status).toBe(401);
  });

  it("returns validated structured solutions", async () => {
    const fetchMock = solveMock(examples[0]);
    vi.stubGlobal("fetch", fetchMock);
    const request = new NextRequest("http://localhost/api/tutor", {
      method: "POST",
      headers: { Authorization: "Bearer sk-demo", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "solve", question: "求 x²-4x+3 的零点", mode: "visual" }),
    });
    const response = await POST(request);
    const payload = await response.json() as { data: { status: string; id: string } };
    expect(response.status).toBe(200);
    expect(payload.data.status).toBe("solved");
    expect(payload.data.id).not.toBe(examples[0].id);
    const systemPrompt = JSON.parse(fetchMock.mock.calls[1][1].body).messages[0].content as string;
    const formatExample = JSON.parse(/例如 (\{.*\})。不要/.exec(systemPrompt)![1]);
    expect(formatExample.formulas[0]).toBe(String.raw`\frac{1}{2}`);
    expect(formatExample.explanation).toContain(String.raw`\(x^2=1\)`);
  });

  it("corrects a linear-algebra question mislabeled by the model", async () => {
    const question = "计算行列式的值，判断二次型是否存在正交变换。";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(upstream({ ...completeAssessment, normalizedQuestion: question, recommendedMode: "concise", visualizationUseful: false }))
      .mockResolvedValueOnce(upstream({ ...examples[0], normalizedQuestion: question, subject: "高等数学" }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question, mode: "concise" }));
    expect(response.status).toBe(200);
    const payload = await response.json() as { data: { subject: string } };
    expect(payload.data.subject).toBe("线性代数");
    const prompt = JSON.parse(fetchMock.mock.calls[1][1].body).messages[0].content;
    expect(prompt).toContain("科目依据题目实际考查的任务选择");
  });

  it("freezes invented sliders in an otherwise useful static graph", async () => {
    const data = { ...examples[0], visualization: { ...examples[0].visualization!,
      parameters: [{ key: "k", label: "常数项 k", min: 0, max: 6, step: 0.5, defaultValue: 3 }],
      layers: [{ id: "curve", label: "函数曲线", type: "function", expression: "x^2-4*x+k" }],
      interactiveParameters: [{ key: "k", reason: "模型擅自扩展", sourceQuote: "改变常数项" }],
    } };
    vi.stubGlobal("fetch", solveMock(data));
    const response = await POST(requestFor({ action: "solve", question: modelGraphQuestion, mode: "auto" }));
    const { data: result } = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(response.status).toBe(200);
    expect(result.visualization?.parameters).toEqual([]);
    expect(result.visualization?.layers[0].expression).toBe("x^2-4*x+(3)");
    expect(result.steps.length).toBeGreaterThan(0);
  });

  it("retains animations when the assessment grounds them in the actual request", async () => {
    const assessment = { ...completeAssessment, normalizedQuestion: examples[1].normalizedQuestion,
      interactiveParameters: examples[1].visualization!.interactiveParameters };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(upstream(assessment)).mockResolvedValueOnce(upstream(examples[1])));
    const response = await POST(requestFor({ action: "solve", question: examples[1].normalizedQuestion, mode: "auto" }));
    const { data } = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(response.status).toBe(200);
    expect(data.visualization?.parameters.map((parameter) => parameter.key)).toEqual(["t"]);
  });

  it("sends an uploaded question image as a vision input", async () => {
    const fetchMock = solveMock(examples[0]);
    vi.stubGlobal("fetch", fetchMock);
    const imageDataUrl = "data:image/png;base64,iVBORw0KGgo=";
    const request = new NextRequest("http://localhost/api/tutor", {
      method: "POST",
      headers: { Authorization: "Bearer sk-demo", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "solve", question: "", mode: "visual", imageDataUrl }),
    });

    const response = await POST(request);
    expect(response.status).toBe(200);
    const upstreamBody = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(upstreamBody.messages[1].content).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "image_url", image_url: { url: imageDataUrl, detail: "original" } }),
    ]));
  });

  it("maps an upstream authentication failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("unauthorized", { status: 401 })));
    const request = new NextRequest("http://localhost/api/tutor", {
      method: "POST",
      headers: { Authorization: "Bearer bad-key", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "solve", question: "求 x+1=0", mode: "concise" }),
    });
    const response = await POST(request);
    expect(response.status).toBe(401);
    expect((await response.json() as { code: string }).code).toBe("invalid_key");
  });

  it("passes only the supplied bounded learning summary to the model", async () => {
    const fetchMock = solveMock(examples[0]);
    vi.stubGlobal("fetch", fetchMock);
    const learningContext = {
      profile: defaultSettings.learnerProfile,
      weakTopics: [{ topic: "导数", unresolvedCount: 2 }],
      frequentErrorReasons: ["公式不会使用"],
      recentPracticeCount: 3,
    };
    const request = new NextRequest("http://localhost/api/tutor", {
      method: "POST",
      headers: { Authorization: "Bearer sk-demo", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "solve", question: "求 x+1=0", mode: "concise", learningContext }),
    });

    const response = await POST(request);
    expect(response.status).toBe(200);
    const upstreamBody = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    const messages = JSON.stringify(upstreamBody.messages);
    expect(messages).toContain("导数");
    expect(messages).toContain("公式不会使用");
    expect(messages).not.toContain("姓名");
  });

  it("validates a generated understanding check", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ id: "check", question: "若导数为零，是否一定是极值点？", type: "concept", hint: "想想驻点与极值点的关系。", expectedConcepts: ["驻点", "极值"] }) } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } })));
    const request = new NextRequest("http://localhost/api/tutor", {
      method: "POST",
      headers: { Authorization: "Bearer sk-demo", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "generate-check", sourceQuestion: "求函数极值", topics: ["导数"], difficulty: "基础" }),
    });

    const response = await POST(request);
    const payload = await response.json() as { data: { type: string; id: string } };
    expect(response.status).toBe(200);
    expect(payload.data.type).toBe("concept");
    expect(payload.data.id).not.toBe("check");
  });
  it.each(["incomplete", "not_math"])("stops after assessment for %s input", async (classification) => {
    const assessment = { ...completeAssessment, classification, recommendedMode: "detailed",
      visualizationUseful: false, message: classification === "incomplete" ? "请补充积分上下限。" : "请输入数学问题。",
      missingInformation: classification === "incomplete" ? ["积分下限与上限"] : [],
    };
    const fetchMock = vi.fn().mockResolvedValue(upstream(assessment));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: "请算这个积分", mode: "auto" }));
    const { data } = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(response.status).toBe(200);
    expect(data.status).toBe(classification === "incomplete" ? "needs_more_info" : "unsupported");
    expect(data.steps).toEqual([]);
    expect(data.finalAnswerLatex).toBe("");
    expect(data.limitations).toContain(assessment.message);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("recovers an empty assessment once without inventing an answer", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream(""))
      .mockResolvedValueOnce(upstream(completeAssessment)).mockResolvedValueOnce(upstream(examples[0]));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: examples[0].normalizedQuestion, mode: "auto" }));
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const call of fetchMock.mock.calls) {
      const body = JSON.parse(call[1].body);
      expect(body.thinking).toEqual({ type: "disabled" });
      expect(body.response_format).toEqual({ type: "json_object" });
    }
  });

  it("returns validated clarification options without solving or choosing an answer", async () => {
    const clarificationQuestions = [{ missingIndex: 0, title: "你希望求什么？", options: [{ label: "求零点", value: "求函数零点" }, { label: "求极值", value: "求函数极值" }] }];
    const assessment = { ...completeAssessment, classification: "incomplete", missingInformation: ["题目要求"], clarificationQuestions };
    const fetchMock = vi.fn().mockResolvedValue(upstream(assessment));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: "f(x)=x^2-4x+3，求什么还没写", mode: "auto" }));
    const { data } = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(response.status).toBe(200);
    expect(data.inputAssessment?.clarificationQuestions).toEqual(clarificationQuestions);
    expect(data.steps).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const prompt = JSON.parse(fetchMock.mock.calls[0][1].body).messages[0].content;
    expect(prompt).toContain("不能凭空编造数值或公式作为候选");
    expect(prompt).toContain("仍应返回 incomplete");
  });

  it("repairs invalid clarification references once within the existing request budget", async () => {
    const assessment = { ...completeAssessment, classification: "incomplete", missingInformation: ["积分上下限"], clarificationQuestions: [{ missingIndex: 0, title: "积分上下限？", options: [] }] };
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream({ ...assessment, clarificationQuestions: [{ ...assessment.clarificationQuestions[0], missingIndex: 4 }] })).mockResolvedValueOnce(upstream(assessment));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: "计算 x^2 的定积分" }));
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const { data } = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(data.inputAssessment?.clarificationQuestions?.[0].options).toEqual([]);
  });

  it.each(["empty", "length"])("recovers a %s solve reply once", async (failure) => {
    const broken = failure === "empty" ? upstream("") : new Response(JSON.stringify({
      choices: [{ finish_reason: "length", message: { content: '{"steps":', reasoning_content: "not a final answer" } }],
    }), { status: 200 });
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream(completeAssessment))
      .mockResolvedValueOnce(broken).mockResolvedValueOnce(upstream(examples[0]));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: examples[0].normalizedQuestion, mode: "auto" }));
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("rejects a solved result with empty steps and answer then repairs it", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream(completeAssessment))
      .mockResolvedValueOnce(upstream({ ...examples[0], steps: [], finalAnswerLatex: "" }))
      .mockResolvedValueOnce(upstream(examples[0]));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: examples[0].normalizedQuestion, mode: "auto" }));
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    { finalAnswerLatex: "s=\\text{候选值}" },
    { finalAnswerLatex: "470-107s=0" },
    { finalAnswerLatex: "470 - 107 s = 0" },
    { finalAnswerLatex: "", finalAnswerText: "令行列式等于零，再代回矩阵验证。" },
  ])("retries a rank solution with no completed result: %j", async (placeholder) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream(rankAssessment))
      .mockResolvedValueOnce(upstream({ ...rankSolution, ...placeholder })).mockResolvedValueOnce(upstream(rankSolution));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: rankQuestion, mode: "detailed" }));
    const retry = JSON.parse(fetchMock.mock.calls[2][1].body);
    expect(retry.messages.at(-1).content).toContain("真正算出并核对 s 的取值");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { finalAnswerLatex: rankSolution.finalAnswerLatex } });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("returns an explicit failure when both rank solutions stop at an intermediate equation", async () => {
    const unfinished = { ...rankSolution, finalAnswerLatex: "470-107s=0" };
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream(rankAssessment))
      .mockImplementation(async () => upstream(unfinished));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: rankQuestion }));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: "incomplete_answer", message: expect.stringContaining("未给出明确答案") });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("repairs a follow-up that did not calculate the explicitly requested value", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream({
      title: "如何求 s", explanation: "行列式为零时再核对三阶子式。", formulas: ["470-107s=0"],
    })).mockResolvedValueOnce(upstream({
      title: "求出 s", explanation: rankStep.explanation, formulas: rankStep.formulas, finalAnswerLatex: rankSolution.finalAnswerLatex,
    }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "explain-step", question: rankQuestion, step: rankStep,
      reason: "给我解出s的值啊", mode: "detailed", perspective: "foundation" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { finalAnswerLatex: rankSolution.finalAnswerLatex } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).messages[0].content).toContain("必须实际完成所问部分");
  });

  it.each([
    { reason: "为什么要解出 s 的值？", perspective: "foundation" },
    { reason: "给我解出 s 的值", perspective: "hint-only" },
  ])("keeps local explanations and explicit hints available: %j", async ({ reason, perspective }) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream({
      title: "行列式与秩", explanation: "四阶行列式为零，说明秩至多为三。",
      ...(perspective === "hint-only" ? { finalAnswerLatex: rankSolution.finalAnswerLatex } : {}),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "explain-step", question: rankQuestion, step: rankStep,
      reason, mode: "detailed", perspective }));
    expect(response.status).toBe(200);
    const { data } = await response.json() as { data: unknown };
    expect(data).not.toHaveProperty("finalAnswerLatex");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("recommends concise text for a simple question and does not force visualization", async () => {
    const assessment = { ...completeAssessment, normalizedQuestion: "解方程 x+1=0",
      recommendedMode: "concise", modeReason: "只需移项。", visualizationUseful: false };
    const fetchMock = vi.fn().mockResolvedValueOnce(upstream(assessment)).mockResolvedValueOnce(upstream({
      ...examples[0], normalizedQuestion: assessment.normalizedQuestion, visualization: null,
    }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: assessment.normalizedQuestion, mode: "auto" }));
    const { data } = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(response.status).toBe(200);
    expect(data).toMatchObject({ recommendedMode: "concise", explanationMode: "concise" });
    expect(data.visualization).toBeUndefined();
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.messages[1].content).toContain("本次讲解模式：concise");
    expect(body.messages[1].content).toContain("本题无需图像");
    expect(body.messages[1].content).toContain("答案卡");
    expect(body.messages[1].content).toContain("不为凑短而跳过证明");
  });

  it("honors a requested detailed explanation while preserving the AI recommendation", async () => {
    const fetchMock = solveMock(examples[0]);
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: modelGraphQuestion, mode: "detailed" }));
    const { data } = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(data).toMatchObject({ recommendedMode: "visual", explanationMode: "detailed" });
    expect(data.visualization?.layers).toEqual(examples[0].visualization?.layers);
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.messages[1].content).toContain("第一次学习此方法");
    expect(body.messages[1].content).toContain("verification");
    expect(body.messages[1].content).toContain("不输出内部思考");
  });

  it("draws the original tangent and binds it to the tangent step when assessment and model miss the graph", async () => {
    const question = "求函数 $f(x)=x^3-2x$ 在 $x=2$ 处的切线方程。";
    const original = examples[0];
    const steps = [
      { ...original.steps[0], title: "求导", explanation: "逐项求导。", formulas: ["f'(x)=3x^2-2"] },
      { ...original.steps[1], title: "求切点坐标", explanation: "代入横坐标得到切点。", formulas: ["f(2)=4"] },
      { ...original.steps[2], title: "写出切线方程", explanation: "用点斜式。", formulas: ["y=10x-16"] },
    ];
    const model = vi.fn()
      .mockResolvedValueOnce(upstream({ ...completeAssessment, normalizedQuestion: question, recommendedMode: "detailed", visualizationUseful: false }))
      .mockResolvedValueOnce(upstream({ ...original, normalizedQuestion: question, steps, finalAnswerLatex: "y=10x-16", visualization: undefined }));
    vi.stubGlobal("fetch", model);
    const response = await POST(requestFor({ action: "solve", question, mode: "detailed" }));
    const { data } = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(response.status).toBe(200);
    expect(data.explanationMode).toBe("detailed");
    expect(data.visualization?.layers.find(({ id }) => id === "contact")).toMatchObject({ x: [2], y: [4] });
    expect(data.visualization?.layers.find(({ id }) => id === "tangent")).toMatchObject({ x: [1, 3], y: [-6, 14] });
    expect(data.steps.map(({ visualLayerIds }) => visualLayerIds)).toEqual([["curve"], ["curve", "contact"], ["curve", "contact", "tangent"]]);
    expect(model).toHaveBeenCalledTimes(2);
  });

  it("recovers an omitted graph with existing step IDs without generating another solution", async () => {
    const original = examples[0];
    const model = vi.fn().mockResolvedValueOnce(upstream(completeAssessment))
      .mockResolvedValueOnce(upstream({ ...original, visualization: undefined }))
      .mockResolvedValueOnce(upstream({
        visualization: original.visualization,
        steps: [{ id: original.steps[0].id, visualLayerIds: ["curve", "missing"] }],
      }));
    vi.stubGlobal("fetch", model);
    const response = await POST(requestFor({ action: "solve", question: modelGraphQuestion }));
    const { data } = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(response.status).toBe(200);
    expect(data.visualization?.kind).toBe("cartesian");
    expect(data.steps[0].visualLayerIds).toEqual(["curve"]);
    expect(data.finalAnswerLatex).toBe(original.finalAnswerLatex);
    expect(model).toHaveBeenCalledTimes(3);
  });

  it("preserves structured teaching fields through proxy validation", async () => {
    const lesson = { ...examples[0], steps: [{ ...examples[0].steps[0], summary: "选用配方法", goal: "定位顶点", conditions: ["自变量为实数"], verification: "展开核对系数" }] };
    vi.stubGlobal("fetch", solveMock(lesson));
    const response = await POST(requestFor({ action: "solve", question: lesson.normalizedQuestion, mode: "detailed" }));
    expect(response.status).toBe(200);
    const { data } = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(data.steps[0]).toMatchObject({ summary: "选用配方法", goal: "定位顶点", conditions: ["自变量为实数"], verification: "展开核对系数" });
  });

  it("preserves valid text when a graph has malformed configuration", async () => {
    const fetchMock = solveMock({ ...examples[0], visualization: { kind: "unknown" } });
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: modelGraphQuestion, mode: "auto" }));
    const { data } = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(response.status).toBe(200);
    expect(data.steps.length).toBeGreaterThan(0);
    expect(data.visualization).toBeUndefined();
    expect(data.limitations).toContain("图像数据不完整，已保留文字解析。");
  });

  it("keeps the drawable layers when a supplemental graph layer is invalid", async () => {
    const lesson = examples[0];
    const spec = lesson.visualization!;
    const fetchMock = solveMock({
      ...lesson,
      visualization: { ...spec, layers: [...spec.layers, { type: "function", id: "bad", label: "无效曲线", expression: "sqrt(-1)" }] },
      steps: [{ ...lesson.steps[0], visualLayerIds: ["curve", "bad"] }],
    });
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(requestFor({ action: "solve", question: modelGraphQuestion, mode: "auto" }));
    const { data } = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(response.status).toBe(200);
    expect(data.visualization?.layers.map(({ id }) => id)).toEqual(spec.layers.map(({ id }) => id));
    expect(data.steps[0].visualLayerIds).toEqual(["curve"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("withholds an answer if solving discovers more missing conditions", async () => {
    vi.stubGlobal("fetch", solveMock({ ...examples[0], status: "needs_more_info", limitations: ["请补充参数范围。"] }));
    const response = await POST(requestFor({ action: "solve", question: examples[0].normalizedQuestion, mode: "auto" }));
    const { data } = await response.json() as { data: import("@/lib/math-schema").SolveResult };
    expect(response.status).toBe(200);
    expect(data.steps).toEqual([]);
    expect(data.finalAnswerLatex).toBe("");
    expect(data.visualization).toBeUndefined();
  });

});
