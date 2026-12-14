import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SolveWorkspace } from "@/components/solve-workspace";
import { examples as retiredFixtures } from "@/lib/examples";
import { exampleExplanation } from "@/lib/example-explanations";
import { exampleMethods } from "@/lib/alternative-methods";
import { defaultSettings } from "@/lib/storage";
import { useMathLabStore } from "@/lib/store";
import { saveSolveHandoff, savePhotoHandoff } from "@/lib/solve-handoff";
import { readHandwritingSession } from "@/lib/handwriting-session";
import { recognition, evaluation } from "@/testdata/handwriting";
import type { HandwritingRecognition } from "@/lib/handwriting-schema";
import { readSolveSession, SOLVE_SESSION_KEY } from "@/lib/solve-session";
import { recordSolveHistory } from "@/lib/solve-history";
import { questionAssessmentSchema } from "@/lib/math-schema";
import * as photoInput from "@/lib/question-photo";
import { TUTOR_MODE_EVENT } from "@/lib/tutor-navigation";
import { readPracticeHistory, recordPracticeBasis } from "@/lib/practice-basis";
import { TutorError } from "@/lib/tutor-client";
import { questionSolveHref } from "@/lib/solve-links";
import { mistakeFixture } from "@/testdata/mistake-view";
import { testTextbook, testTextbookCard } from "@/testdata/textbook";
import type { RagProgress, SolveProgress } from "@/lib/rag/progress";
import type { RagSnapshot } from "@/lib/rag/schema";

const testState = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  callTutor: vi.fn(),
}));

const examples = retiredFixtures.map((item) => ({ ...item, id: "fixture-" + item.id }));

function seedAnswer(index: number) {
  useMathLabStore.setState({ currentSolution: examples[index] });
}

const clarificationResult = {
  ...examples[0], id: "clarify-goal", normalizedQuestion: "函数 f(x)=x^2-4x+3，题目要求尚未说明。",
  status: "needs_more_info" as const, steps: [], finalAnswerLatex: "", visualization: undefined,
  limitations: ["请确认题目要求。"], inputAssessment: questionAssessmentSchema.parse({
    classification: "incomplete", normalizedQuestion: "函数 f(x)=x^2-4x+3，题目要求尚未说明。",
    message: "请确认题目要求。", missingInformation: ["题目要求"], recommendedMode: "detailed",
    modeReason: "需要先确认题意。", visualizationUseful: false,
    clarificationQuestions: [{ missingIndex: 0, title: "你希望求什么？", options: [{ label: "求零点", value: "求函数零点" }, { label: "求极值", value: "求函数极值" }] }],
  }),
};

vi.mock("next/navigation", () => ({ useSearchParams: () => ({ get: (key: string) => testState.params[key] ?? null }) }));
vi.mock("@/components/math-plot", () => ({ MathPlot: () => <div data-testid="math-plot" /> }));
vi.mock("mathlive", () => {
  class MathfieldElement extends HTMLElement {
    value = "";
    position = 0;
    lastOffset = 0;
    setValue(value: string) { this.value = value; }
    executeCommand() { return true; }
    insert(template: string) { this.dataset.template = template; }
  }
  if (!customElements.get("math-field")) customElements.define("math-field", MathfieldElement);
  return { MathfieldElement };
});
vi.mock("@/lib/tutor-client", () => ({
  TutorError: class TutorError extends Error {
    constructor(message: string, public code: string) { super(message); }
  },
  callTutor: testState.callTutor,
}));

describe("SolveWorkspace tutoring flow", () => {
  it("previews only the allowed steps, clears retries, and ignores a late graph after editing", async () => {
    useMathLabStore.setState({ currentSolution: null });
    const pending = Promise.withResolvers<unknown>();
    const answer = { ...examples[0], visualization: undefined, normalizedQuestion: "测试函数的性质" };
    let emit!: (event: SolveProgress) => void;
    testState.callTutor.mockImplementationOnce((_request, options) => {
      emit = options.onSolveProgress;
      return pending.promise;
    });
    render(<SolveWorkspace />);
    const input = screen.getByLabelText("数学题目");
    fireEvent.change(input, { target: { value: answer.normalizedQuestion } });
    fireEvent.click(screen.getByRole("button", { name: "开始解析" }));
    act(() => {
      emit({ type: "timing", stage: "assessment", ms: 125 });
      emit({ type: "step", step: { ...answer.steps[0], title: "第一步预览" } });
      emit({ type: "step", step: { ...answer.steps[1], title: "第二步预览" } });
    });
    expect(screen.getByText("第一步预览")).toBeVisible();
    expect(screen.queryByText("第二步预览")).toBeNull();
    act(() => emit({ type: "retry" }));
    expect(screen.queryByText("第一步预览")).toBeNull();
    act(() => emit({ type: "answer", solution: answer }));
    expect(input).toBeEnabled();
    expect(screen.getByText("正在补充图形…")).toBeVisible();
    expect(useMathLabStore.getState().currentSolution?.id).toBe(answer.id);
    fireEvent.change(input, { target: { value: "新的题目" } });
    await act(async () => pending.resolve(examples[0]));
    expect(input).toHaveValue("新的题目");
    expect(useMathLabStore.getState().currentSolution?.visualization).toBeUndefined();
  });

  it("keeps the same 3D plot when revealing steps and after the solution completes", async () => {
    testState.params = { mode: "visual" };
    seedAnswer(3);
    render(<SolveWorkspace />);
    const figure = await screen.findByRole("figure", { name: "本题共享三维图形" });
    const plot = within(figure).getByTestId("math-plot");
    for (let next = 0; next < 2; next++) {
      fireEvent.click(screen.getByRole("button", { name: "我理解了，继续" }));
      expect(screen.getByTestId("math-plot")).toBe(plot);
    }
    const steps = screen.getByLabelText("图形对应步骤");
    fireEvent.change(steps, { target: { value: "0" } });
    expect(screen.getByTestId("math-plot")).toBe(plot);
    expect(steps).toHaveValue("0");
  });

  it("keeps the custom drawing on the shared chart while releasing only the current step's layers", async () => {
    testState.params = { mode: "detailed" };
    seedAnswer(0);
    render(<SolveWorkspace />);
    const figure = within(await screen.findByRole("figure", { name: "本题绘图工作台" }));
    expect(figure.getByTestId("math-plot")).toBeVisible();
    expect(figure.queryByRole("button", { name: "隐藏顶点" })).not.toBeInTheDocument();
    fireEvent.change(figure.getByRole("textbox", { name: "输入公式或坐标" }), { target: { value: "A = (1, 2)" } });
    fireEvent.click(figure.getByRole("button", { name: "添加对象" }));
    expect(figure.getByRole("button", { name: "编辑 A = (1, 2)" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "我理解了，继续" }));
    expect(figure.getByRole("button", { name: "隐藏顶点" })).toBeVisible();
    expect(figure.getByRole("button", { name: "编辑 A = (1, 2)" })).toBeInTheDocument();
    fireEvent.click(figure.getByRole("button", { name: "编辑 A = (1, 2)" }));
    fireEvent.change(figure.getByRole("textbox", { name: "输入公式或坐标" }), { target: { value: "A = (3, 4)" } });
    fireEvent.click(figure.getByRole("button", { name: "保存对象" }));
    expect(figure.getByRole("button", { name: "编辑 A = (3, 4)" })).toBeInTheDocument();
    fireEvent.click(figure.getByRole("button", { name: "撤销绘图" }));
    expect(figure.getByRole("button", { name: "编辑 A = (1, 2)" })).toBeInTheDocument();
    fireEvent.click(figure.getByRole("button", { name: "重做绘图" }));
    expect(figure.getByRole("button", { name: "编辑 A = (3, 4)" })).toBeInTheDocument();
  });

  it("guides a step with released context and lets the learner opt into the full figure", async () => {
    testState.params = { mode: "visual" };
    seedAnswer(0);
    render(<SolveWorkspace />);
    const figure = within(await screen.findByRole("figure", { name: "本题绘图工作台" }));
    expect(figure.getByRole("heading", { name: "本步看图" })).toBeVisible();
    fireEvent.click(figure.getByRole("button", { name: "图解下一步" }));
    expect(figure.getByRole("list", { name: "本步高亮图层" })).toHaveTextContent("顶点新增");
    expect(figure.getByText(/前序图层.*函数曲线/)).toBeVisible();
    expect(figure.queryByRole("button", { name: "隐藏零点" })).not.toBeInTheDocument();
    fireEvent.click(figure.getByRole("button", { name: "完整全图" }));
    expect(figure.getByRole("button", { name: "隐藏零点" })).toBeVisible();
    fireEvent.click(figure.getByRole("button", { name: "当前步渐进" }));
    fireEvent.click(figure.getByRole("button", { name: "图解上一步" }));
    expect(figure.getByLabelText("图形对应步骤")).toHaveValue("0");
    expect(figure.queryByRole("button", { name: "隐藏顶点" })).not.toBeInTheDocument();
  });

  it("lets an unplotted solution switch separate free canvases and reset explorations", async () => {
    const normalizedQuestion = "解释充分条件和必要条件的区别。";
    testState.callTutor.mockResolvedValueOnce({ ...examples[0], id: "unplotted-test", normalizedQuestion, visualization: undefined });
    render(<SolveWorkspace />);
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: normalizedQuestion } });
    fireEvent.click(screen.getByRole("button", { name: "开始解析" }));
    fireEvent.click(await screen.findByRole("button", { name: "打开二维绘图工作台" }));
    const figure = within(await screen.findByRole("figure", { name: "自由绘图工作台" }));
    fireEvent.change(figure.getByRole("textbox", { name: "输入公式或坐标" }), { target: { value: "y = a*x" } });
    fireEvent.click(figure.getByRole("button", { name: "添加对象" }));
    expect(figure.getByRole("slider", { name: "参数 a · y = a*x" })).toHaveValue("1");
    fireEvent.click(figure.getByRole("button", { name: "三维画布" }));
    expect(figure.queryByRole("slider", { name: "参数 a · y = a*x" })).not.toBeInTheDocument();
    const drawingInput = figure.getByRole("textbox", { name: "输入公式或坐标" });
    expect(drawingInput).toHaveValue("");
    fireEvent.change(drawingInput, { target: { value: "Sphere((0, 0, 0), 2)" } });
    fireEvent.click(figure.getByRole("button", { name: "添加对象" }));
    expect(figure.getByRole("button", { name: /编辑 Sphere/ })).toBeInTheDocument();
    fireEvent.click(figure.getByRole("button", { name: "二维画布" }));
    expect(figure.getByRole("slider", { name: "参数 a · y = a*x" })).toBeVisible();
    fireEvent.click(figure.getByRole("button", { name: "恢复画布" }));
    expect(figure.queryByRole("slider", { name: "参数 a · y = a*x" })).not.toBeInTheDocument();
  });

  it("keeps the retrieval details open while actual candidates become cited results", async () => {
    const question = "驻点一定是极值点吗？";
    const pending = Promise.withResolvers<unknown>();
    const snapshot: RagSnapshot = {
      version: 1, knowledgeBaseVersion: "test", status: "matched", retrievalMode: "text", vectorStatus: "not_requested",
      message: "找到教材资料。", cards: [testTextbookCard], usedKnowledgeIds: [], retrievalMs: 17,
      textbookIds: [testTextbook.id],
      trace: { query: question, bundled: { status: "no_cards", keywordHits: 0, semanticHits: 0, vectorStatus: "not_requested" },
        database: { cards: 1, keywordHits: 1 }, personalExcerpts: 0, graphRequested: true },
    };
    let onProgress: (event: RagProgress) => void = () => undefined;
    testState.callTutor.mockImplementationOnce((_request, options) => {
      onProgress = options.onRagProgress;
      return pending.promise;
    });
    render(<SolveWorkspace />);
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: question } });
    fireEvent.click(screen.getByRole("button", { name: "开始解析" }));
    fireEvent.click(screen.getByText("查看检索过程"));
    expect(await screen.findByRole("heading", { name: "知识库检索详情" })).toBeVisible();

    act(() => onProgress({ type: "retrieved", snapshot }));
    expect(screen.getByText("扫描 1 张卡片 · 关键词召回 1 条")).toBeVisible();
    const candidate = screen.getByRole("region", { name: "候选资料" });
    expect(within(candidate).getByText("待核对引用")).toBeVisible();
    act(() => pending.resolve({
      ...examples[0], id: "test-rag-result", normalizedQuestion: question,
      steps: [{ ...examples[0].steps[0], knowledgeIds: [testTextbookCard.id], citationPurpose: "explain" }],
      rag: { ...snapshot, usedKnowledgeIds: [testTextbookCard.id] },
    }));
    expect(await within(candidate).findByText("第 1 步引用")).toBeVisible();
  });

  it("opens a valid unlinked graph immediately and omits the successful result footer", async () => {
    const normalizedQuestion = "观察这条曲线在给定范围内的变化。";
    testState.callTutor.mockResolvedValueOnce({
      ...examples[0], id: "unlinked-graph-test", normalizedQuestion,
      steps: examples[0].steps.map((step) => ({ ...step, visualLayerIds: [] })),
      limitations: ["本次仅作方法背景。", "图像数据不完整，已保留文字解析。"],
    });
    render(<SolveWorkspace />);
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: normalizedQuestion } });
    fireEvent.click(screen.getByRole("button", { name: "开始解析" }));
    const figure = await screen.findByRole("figure", { name: "本题绘图工作台" });
    expect(within(figure).getByTestId("math-plot")).toBeVisible();
    expect(screen.getByRole("button", { name: "我理解了，继续" })).toBeVisible();
    expect(screen.queryByText(/本次仅作方法背景|图像数据不完整/)).not.toBeInTheDocument();
  });

  it("shows a locally supported spatial region even when the answer omitted its graph", async () => {
    const normalizedQuestion = "求球体 x²+y²+z²≤9 在 z≥0 的部分体积。";
    testState.callTutor.mockResolvedValueOnce({
      ...examples[0], id: "missing-hemisphere-graph", normalizedQuestion, visualization: undefined,
      steps: [{ ...examples[0].steps[0], title: "确定积分区域", visualLayerIds: [] }, ...examples[0].steps.slice(1)],
    });
    render(<SolveWorkspace />);
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: normalizedQuestion } });
    fireEvent.click(screen.getByRole("button", { name: "开始解析" }));
    const figure = await screen.findByRole("figure", { name: "本题共享三维图形" });
    expect(within(figure).getByTestId("math-plot")).toBeVisible();
    expect(within(figure).getByLabelText("图形对应步骤")).toHaveDisplayValue(/确定积分区域/);
  });

  it("ignores retired example links and submits an explicitly entered question to tutoring", async () => {
    const fixture = examples[3];
    useMathLabStore.setState({ currentSolution: null });
    testState.params = { example: retiredFixtures[3].id, mode: "visual" };
    testState.callTutor.mockResolvedValueOnce(fixture);
    render(<SolveWorkspace />);
    const input = screen.getByLabelText("数学题目");
    expect(input).toHaveValue("");
    expect(screen.queryByText(/内置示例|试用三重积分/)).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: fixture.normalizedQuestion } });
    fireEvent.click(screen.getByRole("button", { name: "开始解析" }));
    await screen.findByRole("figure", { name: "本题共享三维图形" });
    expect(testState.callTutor).toHaveBeenCalledWith(expect.objectContaining({ action: "solve", question: fixture.normalizedQuestion }), expect.anything());
  });

  it("shows that an unconfigured free service has stopped, while preserving a custom question", async () => {
    const question = "求平面 x+y+z=2 与坐标平面围成的体积。";
    testState.callTutor.mockRejectedValue(new TutorError("本站免费答疑尚未配置。", "missing_key"));
    render(<SolveWorkspace />);
    const input = screen.getByLabelText("数学题目");
    fireEvent.change(input, { target: { value: question } });
    fireEvent.click(screen.getByRole("button", { name: "开始解析" }));
    expect(await screen.findByText("本次解析未完成")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("本站免费答疑尚未配置。");
    expect(input).toHaveValue(question);
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
  });

  it("regenerates a solved question when the tutoring mode changes and restores that mode", async () => {
    const concise = { ...exampleExplanation(retiredFixtures[0], "concise"), id: examples[0].id };
    const detailed = { ...exampleExplanation(retiredFixtures[0], "detailed"), id: examples[0].id };
    useMathLabStore.setState({ currentSolution: concise });
    testState.params = { mode: "concise" };
    testState.callTutor.mockResolvedValueOnce(detailed);
    const page = render(<SolveWorkspace />);
    expect(screen.queryByText("为什么这样做")).not.toBeInTheDocument();
    act(() => { window.dispatchEvent(new CustomEvent(TUTOR_MODE_EVENT, { detail: { mode: "detailed" }, cancelable: true })); });
    expect(await screen.findByText("选择能直接读出目标信息的形式。")).toBeInTheDocument();
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(readSolveSession()?.mode).toBe("detailed"));
    page.unmount(); testState.params = {}; render(<SolveWorkspace />);
    expect(screen.getByText("选择能直接读出目标信息的形式。")).toBeInTheDocument();
  });
  it("blocks premature submit and ignores an older photo read after a new selection", async () => {
    let first!: (value: string) => void, second!: (value: string) => void;
    const read = vi.spyOn(photoInput, "readQuestionPhoto")
      .mockImplementationOnce(() => new Promise((resolve) => { first = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { second = resolve; }));
    try {
      render(<SolveWorkspace />);
      const input = screen.getByLabelText("相册 / 选择图片");
      fireEvent.change(input, { target: { files: [new File(["first"], "first.png", { type: "image/png" })] } });
      expect(screen.getByRole("button", { name: "正在读取图片…" })).toBeDisabled();
      fireEvent.change(input, { target: { files: [new File(["second"], "second.png", { type: "image/png" })] } });
      fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: "图片补充：请检查第二行" } });
      await act(async () => second("data:image/png;base64,c2Vjb25k"));
      expect(screen.getByAltText("待识别题目预览")).toHaveAttribute("src", "data:image/png;base64,c2Vjb25k");
      await act(async () => first("data:image/png;base64,Zmlyc3Q="));
      expect(screen.getByAltText("待识别题目预览")).toHaveAttribute("src", "data:image/png;base64,c2Vjb25k");
      expect(screen.getByText("second.png")).toBeInTheDocument();
      expect(screen.getByLabelText("数学题目")).toHaveValue("图片补充：请检查第二行");
      expect(testState.callTutor).not.toHaveBeenCalled();
    } finally { read.mockRestore(); }
  });
  it("shows one feedback panel at the bottom and restores the selected step's feedback after navigation", async () => {
    useMathLabStore.setState({ settings: { ...defaultSettings, learnerProfile: { ...defaultSettings.learnerProfile, tutoringStyle: "complete" } } });
    testState.callTutor.mockResolvedValue({ title: "只针对第二步", explanation: "补上4再减去4，数值保持不变。", formulas: [], analogy: "", checkQuestion: "" });
    const page = render(<SolveWorkspace />);
    const panel = screen.getByRole("region", { name: "专属讲解" });
    const collection = screen.getByRole("region", { name: "练习与收藏" });
    expect(collection.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(panel).getAllByRole("button", { name: "根据反馈生成专属讲解" })).toHaveLength(1);
    const pickStep = (index: number) => fireEvent.change(screen.getByLabelText("选择要追问的步骤"), { target: { value: String(index) } });
    const first = screen.getByLabelText(`关于“${examples[0].steps[0].title}”的困惑`);
    fireEvent.change(first, { target: { value: "第一步的问题" } });
    pickStep(1);
    const second = screen.getByLabelText(`关于“${examples[0].steps[1].title}”的困惑`);
    fireEvent.change(second, { target: { value: "第二步的问题" } });
    const article = screen.getByRole("article", { name: `第2步：${examples[0].steps[1].title}` });
    expect(within(article).queryByRole("button", { name: "换种讲法" })).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "换种讲法" }));
    await screen.findByText("只针对第二步");
    expect(within(screen.getByRole("article", { name: `第1步：${examples[0].steps[0].title}` })).queryByText("只针对第二步")).not.toBeInTheDocument();
    expect(testState.callTutor).toHaveBeenCalledWith(expect.objectContaining({ step: examples[0].steps[1], reason: "第二步的问题" }), expect.anything());
    page.unmount(); render(<SolveWorkspace />);
    expect(screen.getByLabelText(`关于“${examples[0].steps[1].title}”的困惑`)).toHaveValue("第二步的问题");
    expect(screen.getAllByText("只针对第二步")).toHaveLength(1);
    pickStep(0);
    expect(screen.getByLabelText(`关于“${examples[0].steps[0].title}”的困惑`)).toHaveValue("第一步的问题");
    expect(screen.queryByText("只针对第二步")).not.toBeInTheDocument();
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "简单例子" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "概念对比" })).not.toBeInTheDocument();
  });
  it("has one input flow, without a separate handwriting answering tab", () => {
    render(<SolveWorkspace />);
    expect(screen.queryByRole("tab", { name: "手写过程辅导" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tablist", { name: "回答方式" })).not.toBeInTheDocument();
    expect(screen.queryByText("检索教材依据")).not.toBeInTheDocument();
    expect(screen.getByLabelText("数学题目")).toBeInTheDocument();
    expect(testState.callTutor).not.toHaveBeenCalled();
    expect(screen.queryByText("离线演示题")).not.toBeInTheDocument();
    expect(screen.queryByText(/AI 自动区分题目和你的解题过程/)).not.toBeInTheDocument();
  });

  it("preserves the prose around a visually edited formula and submits the composed question", async () => {
    testState.callTutor.mockResolvedValue(examples[0]);
    render(<SolveWorkspace />);
    const question = screen.getByLabelText<HTMLTextAreaElement>("数学题目");
    fireEvent.change(question, { target: { value: "化简 x+1 后说明理由" } });
    question.setSelectionRange(3, 6);
    fireEvent.click(screen.getByRole("button", { name: "数学输入" }));
    const formula = await screen.findByLabelText<HTMLElement & { value: string }>("数学公式");
    expect(formula.value).toBe("x+1");
    fireEvent.click(screen.getByRole("button", { name: "代数" }));
    fireEvent.click(screen.getByRole("button", { name: "分式" }));
    expect(formula).toHaveAttribute("data-template", "\\frac{#0}{#?}");
    formula.value = "\\frac{x+1}{\\sqrt{2}}";
    fireEvent.input(formula);
    const entered = "化简 \\(\\frac{x+1}{\\sqrt{2}}\\) 后说明理由";
    fireEvent.click(screen.getByRole("button", { name: "自然语言" }));
    expect(question).toHaveValue(entered);
    const preview = screen.getByRole("region", { name: "题目公式预览" });
    expect(preview.querySelector(".katex")).toBeInTheDocument();
    expect(preview.querySelector("[data-formula-error]")).toBeNull();
    fireEvent.keyDown(question, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(testState.callTutor).toHaveBeenCalledWith(
      expect.objectContaining({ action: "solve", question: entered }), expect.anything(),
    ));
  });

  it("keeps unfinished formula slots in the draft and blocks button and shortcut submission", async () => {
    render(<SolveWorkspace />);
    const question = screen.getByLabelText<HTMLTextAreaElement>("数学题目");
    fireEvent.change(question, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "数学输入" }));
    const formula = await screen.findByLabelText<HTMLElement & { value: string }>("数学公式");
    fireEvent.click(screen.getByRole("button", { name: "微积分" }));
    fireEvent.click(screen.getByRole("button", { name: "定积分" }));
    expect(formula).toHaveAttribute("data-template", "\\int_{#0}^{#?} #?\\,\\mathrm{d}#?");
    formula.value = "\\int_{0}^{\\placeholder{}}x\\,\\mathrm{d}x";
    fireEvent.input(formula);
    expect(screen.getByRole("button", { name: "开始解析" })).toBeDisabled();
    fireEvent.keyDown(formula, { key: "Enter", ctrlKey: true });
    expect(testState.callTutor).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "自然语言" }));
    expect(question).toHaveValue("\\(\\int_{0}^{\\placeholder{}}x\\,\\mathrm{d}x\\)");
  });

  it("provides editable bounds, domains and coefficient slots for advanced integrals", async () => {
    render(<SolveWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "数学输入" }));
    const formula = await screen.findByLabelText("数学公式");
    fireEvent.click(screen.getByRole("button", { name: "微积分" }));
    const templates = [
      ["二重积分", "\\iint_{#0} #?\\,\\mathrm{d}x\\,\\mathrm{d}y"],
      ["三重积分", "\\iiint_{#0} #?\\,\\mathrm{d}x\\,\\mathrm{d}y\\,\\mathrm{d}z"],
      ["二重积分（累次）", "\\int_{#0}^{#?}\\int_{#?}^{#?} #?\\,\\mathrm{d}#?\\,\\mathrm{d}#?"],
      ["三重积分（累次）", "\\int_{#0}^{#?}\\int_{#?}^{#?}\\int_{#?}^{#?} #?\\,\\mathrm{d}#?\\,\\mathrm{d}#?\\,\\mathrm{d}#?"],
      ["第二型曲线积分（平面）", "\\int_{#0} \\left(#?\\,\\mathrm{d}x + #?\\,\\mathrm{d}y\\right)"],
      ["第二型曲线积分（空间）", "\\int_{#0} \\left(#?\\,\\mathrm{d}x + #?\\,\\mathrm{d}y + #?\\,\\mathrm{d}z\\right)"],
      ["第二型曲面积分", "\\iint_{#0} \\left(#?\\,\\mathrm{d}y\\,\\mathrm{d}z + #?\\,\\mathrm{d}z\\,\\mathrm{d}x + #?\\,\\mathrm{d}x\\,\\mathrm{d}y\\right)"],
    ];
    for (const [name, template] of templates) {
      const key = screen.getByRole("button", { name });
      expect(key.querySelector(".katex")).toBeInTheDocument();
      fireEvent.click(key);
      expect(formula).toHaveAttribute("data-template", template);
    }
  });

  const photoWork = { kind: "student_work" as const, reason: "题目下方有学生计算步骤", recognition: recognition as HandwritingRecognition };
  async function uploadPhoto() {
    fireEvent.change(screen.getByLabelText("相册 / 选择图片"), { target: { files: [new File(["photo"], "回归测试.png", { type: "image/png" })] } });
    await screen.findByAltText("待识别题目预览");
    fireEvent.click(screen.getByRole("button", { name: "识别并解析" }));
  }

  it("opens separate album and camera inputs and sends only the applied crop", async () => {
    const cropped = { dataUrl: "data:image/jpeg;base64,Y3JvcA==", size: 4 };
    const crop = vi.spyOn(photoInput, "cropQuestionPhoto").mockResolvedValue(cropped);
    testState.callTutor.mockResolvedValue({ kind: "solution", solution: examples[0] });
    try {
      render(<SolveWorkspace />);
      const album = screen.getByLabelText("相册 / 选择图片");
      const camera = screen.getByLabelText("拍照");
      expect(album).toHaveAttribute("type", "file");
      expect(camera).toHaveAttribute("type", "file");
      expect(album).not.toHaveAttribute("capture");
      expect(camera).toHaveAttribute("capture", "environment");
      fireEvent.change(album, { target: { files: [new File(["original"], "sample.png", { type: "image/png" })] } });
      const preview = await screen.findByAltText("待识别题目预览");
      fireEvent.click(screen.getByRole("button", { name: "框选题目" }));
      const dialog = screen.getByRole("dialog", { name: "框选题目范围" });
      fireEvent.click(within(dialog).getByText("精确调整边界"));
      fireEvent.change(within(dialog).getByRole("slider", { name: "左边界" }), { target: { value: "25" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "应用框选" }));
      await waitFor(() => expect(preview).toHaveAttribute("src", cropped.dataUrl));
      expect(crop).toHaveBeenCalledWith(expect.stringMatching(/^data:image\/png/), { left: 0.25, top: 0, right: 1, bottom: 1 });
      expect(testState.callTutor).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "识别并解析" }));
      await waitFor(() => expect(testState.callTutor).toHaveBeenCalledWith(expect.objectContaining({ action: "photo-tutor", imageDataUrl: cropped.dataUrl }), expect.anything()));
    } finally { crop.mockRestore(); }
  });

  it("automatically enters process review after photo submission, preserving wrong work without revealing an answer", async () => {
    testState.callTutor.mockResolvedValue(photoWork);
    render(<SolveWorkspace />); await uploadPhoto();
    await screen.findByLabelText("手写题目");
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
    expect(testState.callTutor).toHaveBeenCalledWith(expect.objectContaining({ action: "photo-tutor", question: "" }), expect.objectContaining({ onNotice: expect.any(Function) }));
    expect(screen.getByLabelText("第1步公式")).toHaveValue("2x=6");
    expect(screen.getByRole("button", { name: "确认并检查过程 / 检查我新写的一步" })).toBeDisabled();
    expect(screen.queryByText("最终答案")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "上传手写过程" })).not.toBeInTheDocument();
    expect(readHandwritingSession()?.savedMistakeId).toBeNull();
    cleanup(); render(<SolveWorkspace />);
    expect(await screen.findByLabelText("手写题目")).toHaveValue(recognition.question);
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "重新输入或上传题目" }));
    expect(screen.getByLabelText("数学题目")).toBeInTheDocument();
  });

  it("continues ordinary photo answers with the returned automatic lesson and no second request", async () => {
    testState.callTutor.mockResolvedValue({ kind: "solution", solution: examples[1] });
    render(<SolveWorkspace />); await uploadPhoto();
    await waitFor(() => expect(useMathLabStore.getState().currentSolution?.id).toBe(examples[1].id));
    expect(readPracticeHistory()[0]).toEqual({ subject: examples[1].subject, questionType: examples[1].questionType, topics: examples[1].topics, question: examples[1].normalizedQuestion });
    expect(screen.queryByLabelText("手写题目")).not.toBeInTheDocument();
    expect(screen.queryByAltText("待识别题目预览")).not.toBeInTheDocument();
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
  });

  it("requires a choice for ambiguous photos, restores that choice screen, then evaluates only confirmed work", async () => {
    testState.callTutor.mockResolvedValue({ ...photoWork, kind: "uncertain", reason: "无法区分题干示例与学生作答" });
    render(<SolveWorkspace />); await uploadPhoto();
    await screen.findByRole("region", { name: "核对图片内容" });
    expect(screen.queryByText("最终答案")).not.toBeInTheDocument();
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
    cleanup(); render(<SolveWorkspace />);
    expect(await screen.findByRole("region", { name: "核对图片内容" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "包含我的解题过程，先帮我点拨" }));
    await screen.findByLabelText("手写题目");
    testState.callTutor.mockResolvedValue(evaluation);
    fireEvent.click(screen.getByRole("checkbox", { name: /我已核对原题/ }));
    fireEvent.click(screen.getByRole("button", { name: "确认并检查过程 / 检查我新写的一步" }));
    await screen.findByText("首次影响结论的错误：第1步");
    expect(testState.callTutor).toHaveBeenLastCalledWith(expect.objectContaining({ action: "evaluate-work", confirmed: true }), expect.anything());
    expect(screen.queryByText("最终答案")).not.toBeInTheDocument();
  });

  it("uses the reviewed question when an ambiguous photo is confirmed as question-only", async () => {
    testState.callTutor.mockResolvedValueOnce({ ...photoWork, kind: "uncertain" }).mockResolvedValueOnce(examples[1]);
    render(<SolveWorkspace />); await uploadPhoto();
    await screen.findByRole("region", { name: "核对图片内容" });
    fireEvent.change(screen.getByLabelText("图片核对题目"), { target: { value: "解方程 2x+1=5。" } });
    fireEvent.click(screen.getByRole("button", { name: "只有题目，开始普通答疑" }));
    await waitFor(() => expect(testState.callTutor).toHaveBeenCalledTimes(2));
    expect(testState.callTutor).toHaveBeenLastCalledWith(expect.objectContaining({ action: "solve", question: "解方程 2x+1=5。", imageDataUrl: undefined }), expect.objectContaining({ onNotice: expect.any(Function) }));
  });

  it("receives homepage handwriting handoff without retransmitting its image or automatically evaluating it", async () => {
    testState.params = { handoff: savePhotoHandoff(photoWork) };
    render(<SolveWorkspace />);
    await screen.findByLabelText("手写题目");
    expect(screen.getByLabelText("第1步公式")).toHaveValue("2x=6");
    expect(testState.callTutor).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("mathlab.solve-handoff.v1")).toBeNull();
  });

  it("keeps the input and original photo when automatic routing fails", async () => {
    testState.callTutor.mockRejectedValue(new Error("network"));
    render(<SolveWorkspace />);
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: "补充：解方程 2x+1=5" } });
    await uploadPhoto();
    await screen.findByRole("alert");
    expect(screen.getByLabelText("数学题目")).toHaveValue("补充：解方程 2x+1=5");
    expect(screen.getByAltText("待识别题目预览")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "识别并解析" })).toBeEnabled();
    expect(screen.queryByText("最终答案")).not.toBeInTheDocument();
  });

  it("does not reload the old example instead of the newly recognized work on refresh", async () => {
    testState.params = { example: retiredFixtures[0].id };
    useMathLabStore.setState({ currentSolution: null });
    testState.callTutor.mockResolvedValue(photoWork);
    render(<SolveWorkspace />); await uploadPhoto();
    await screen.findByLabelText("手写题目");
    expect(window.location.pathname + window.location.search).toBe("/solve");
    expect(readSolveSession()?.entryKey).toBe("");
    testState.params = {}; cleanup(); render(<SolveWorkspace />);
    expect(await screen.findByLabelText("手写题目")).toHaveValue(recognition.question);
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
  });

  it("lets the student correct a wrong routing decision using the edited question and no image", async () => {
    testState.callTutor.mockResolvedValueOnce(photoWork).mockResolvedValueOnce(examples[1]);
    render(<SolveWorkspace />); await uploadPhoto();
    await screen.findByLabelText("手写题目");
    fireEvent.change(screen.getByLabelText("手写题目"), { target: { value: "求导数 f(x)=x^3-3x。" } });
    fireEvent.click(screen.getByRole("button", { name: "识别有误？这张图片只有题目，改为普通答疑" }));
    await waitFor(() => expect(testState.callTutor).toHaveBeenCalledTimes(2));
    expect(testState.callTutor).toHaveBeenLastCalledWith(expect.objectContaining({ action: "solve", question: "求导数 f(x)=x^3-3x。", imageDataUrl: undefined }), expect.objectContaining({ onNotice: expect.any(Function) }));
    expect(screen.queryByLabelText("手写题目")).not.toBeInTheDocument();
  });
  afterEach(() => cleanup());

  beforeEach(() => {
    window.history.replaceState(null, "", "/solve");
    localStorage.clear();
    sessionStorage.clear();
    testState.params = {};
    testState.callTutor.mockReset();
    useMathLabStore.setState({
      mistakes: [],
      settings: defaultSettings,
      hydrated: true,
      currentSolution: examples[0],
      understandingAttempts: [],
    });
  });

  it("shows a single composer until submission and returns to it when editing the next question", async () => {
    useMathLabStore.setState({ currentSolution: null });
    const pending = Promise.withResolvers<unknown>();
    testState.callTutor.mockReturnValueOnce(pending.promise);
    render(<SolveWorkspace />);
    const input = screen.getByLabelText("数学题目");
    expect(screen.queryByLabelText("答疑区域切换")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("最近答疑")).not.toBeInTheDocument();
    expect(document.getElementById("solve-pane-steps")).toBeNull();
    expect(screen.getByRole("combobox", { name: "辅导方式" })).toHaveTextContent("分步引导");
    fireEvent.change(input, { target: { value: "解一元二次方程。" } });
    fireEvent.click(screen.getByLabelText("使用课程知识库辅助解题"));
    fireEvent.click(screen.getByRole("button", { name: "开始解析" }));
    expect(testState.callTutor).toHaveBeenCalledWith(expect.objectContaining({ ragEnabled: false }), expect.anything());
    expect(screen.getByRole("heading", { name: "正在生成解析…" })).toBeInTheDocument();
    expect(screen.getByLabelText("答疑区域切换")).toBeInTheDocument();
    await act(async () => pending.resolve(examples[0]));
    expect(screen.getByRole("heading", { name: "解析完成" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "题目" }));
    fireEvent.change(input, { target: { value: "另一道题" } });
    expect(screen.getByLabelText("数学题目")).toBe(input);
    expect(input).toHaveValue("另一道题");
    expect(document.getElementById("solve-pane-steps")).toBeNull();
    expect(screen.getByLabelText("最近答疑")).toHaveTextContent("解一元二次方程。");
  });

  it("opens one of the three most recent questions directly and returns focus without changing the draft", async () => {
    useMathLabStore.setState({ currentSolution: null });
    for (let i = 1; i <= 4; i++) recordSolveHistory("求函数的极限，第" + i + "题", examples[0], "detailed");
    render(<SolveWorkspace />);
    const draft = screen.getByLabelText("数学题目");
    fireEvent.change(draft, { target: { value: "待提交的新问题" } });
    const recent = within(screen.getByRole("region", { name: "最近答疑" }));
    expect(recent.getAllByRole("button")).toHaveLength(3);
    expect(recent.queryByText(/第1题/)).not.toBeInTheDocument();
    const selected = recent.getByRole("button", { name: /第3题/ });
    fireEvent.click(selected);
    const history = within(await screen.findByRole("dialog", { name: "答疑历史" }));
    expect(history.getByText(/第3题/)).toBeVisible();
    expect(history.getByRole("heading", { name: "最终答案" })).toBeVisible();
    fireEvent.click(history.getByRole("button", { name: "返回列表" }));
    expect(history.getAllByRole("listitem")).toHaveLength(4);
    fireEvent.click(history.getByRole("button", { name: "关闭答疑历史" }));
    await waitFor(() => expect(selected).toHaveFocus());
    expect(draft).toHaveValue("待提交的新问题");
    expect(testState.callTutor).not.toHaveBeenCalled();
  });

  it("reopens saved explanations after a reload without replacing the current draft or calling the tutor", async () => {
    const original = "求 x² − 4x + 3 的零点。";
    const draft = "当前草稿：研究分段函数的连续性。";
    const result = { ...examples[0], explanationMode: "concise" as const };
    testState.callTutor.mockResolvedValueOnce(result);
    const page = render(<SolveWorkspace />);
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: original } });
    fireEvent.click(screen.getByRole("button", { name: "开始解析" }));
    await waitFor(() => expect(screen.getByLabelText("数学题目")).toHaveValue(result.normalizedQuestion));
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: draft } });
    page.unmount();
    useMathLabStore.setState({ currentSolution: null });
    render(<SolveWorkspace />);

    const trigger = screen.getByRole("button", { name: "答疑历史" });
    fireEvent.click(trigger);
    const history = within(await screen.findByRole("dialog", { name: "答疑历史" }));
    expect(history.getAllByRole("listitem")).toHaveLength(1);
    fireEvent.click(history.getByRole("button", { name: /零点/ }));
    expect(history.getByRole("heading", { name: "原题" })).toHaveFocus();
    expect(history.getByText(original)).toBeVisible();
    expect(history.getByText("简洁答疑")).toBeVisible();
    expect(history.getByRole("heading", { name: "最终答案" })).toBeVisible();
    fireEvent.click(history.getByRole("button", { name: "返回列表" }));
    expect(history.getByRole("button", { name: /零点/ })).toHaveFocus();
    fireEvent.click(history.getByRole("button", { name: "关闭答疑历史" }));
    expect(screen.getByLabelText("数学题目")).toHaveValue(draft);
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
  });

  it("shows an empty history and can open older practice-backed questions without a saved answer", async () => {
    const original = "请给出格拉姆—施密特正交化的计算步骤。";
    render(<SolveWorkspace />);
    const trigger = screen.getByRole("button", { name: "答疑历史" });
    fireEvent.click(trigger);
    expect(await screen.findByText(/暂无答疑记录/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "关闭答疑历史" }));
    recordPracticeBasis({ ...examples[0], normalizedQuestion: original, subject: "线性代数" });
    fireEvent.click(trigger);
    const history = within(await screen.findByRole("dialog", { name: "答疑历史" }));
    fireEvent.click(history.getByRole("button", { name: /格拉姆/ }));
    expect(history.getByText(original)).toBeVisible();
    expect(history.getByText(/当时的解析未保存/)).toBeVisible();
    expect(history.queryByRole("heading", { name: "最终答案" })).not.toBeInTheDocument();
    expect(testState.callTutor).not.toHaveBeenCalled();
  });

  it("reveals only the first step in guided mode and withholds the final answer", () => {
    render(<SolveWorkspace />);
    expect(screen.getByText(`已展开 1/${examples[0].steps.length} 步`)).toBeInTheDocument();
    expect(screen.queryByText("最终答案")).not.toBeInTheDocument();
    expect(screen.getByText("我理解了，继续")).toBeInTheDocument();
    expect(screen.queryByText("本次辅导策略")).not.toBeInTheDocument();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    expect(screen.queryByText("播放动画")).not.toBeInTheDocument();
    expect(screen.getByTestId("math-plot")).toBeInTheDocument();
  });

  it("loads the complete linked question without auto-submitting, and follows a second fragment", () => {
    const question = "计算 $\\int_0^1 x\\,dx$。\nA. $\\tfrac12$\nB. $1$";
    testState.params = { draft: "1" };
    window.history.replaceState(null, "", questionSolveHref(question));
    render(<SolveWorkspace />);
    expect(screen.getByLabelText("数学题目")).toHaveValue(question);
    expect(testState.callTutor).not.toHaveBeenCalled();
    act(() => {
      window.history.replaceState(null, "", questionSolveHref("求另一个定积分"));
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(screen.getByLabelText("数学题目")).toHaveValue("求另一个定积分");
  });

  it("opens an existing mistake and its saved answer without counting a practice", async () => {
    const mistake = mistakeFixture("test-linked-mistake");
    useMathLabStore.setState({ mistakes: [mistake] });
    testState.params = { mistake: mistake.id, view: "1" };
    render(<SolveWorkspace />);
    expect(await screen.findByText("解析完成")).toBeInTheDocument();
    expect(useMathLabStore.getState().mistakes[0].attempts).toBe(mistake.attempts);
    expect(testState.callTutor).not.toHaveBeenCalled();
  });

  it("shows the answer before the graph and steps in complete mode", () => {
    useMathLabStore.setState({
      settings: { ...defaultSettings, learnerProfile: { ...defaultSettings.learnerProfile, tutoringStyle: "complete" } },
    });
    render(<SolveWorkspace />);
    const answer = screen.getByRole("region", { name: "最终答案" });
    const step = screen.getByRole("article", { name: "第1步：" + examples[0].steps[0].title });
    expect(answer.compareDocumentPosition(step) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(answer.compareDocumentPosition(screen.getByRole("figure", { name: "本题绘图工作台" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(answer).getByRole("link", { name: "查看推导" })).toHaveAttribute("href", "#solve-derivation");
    expect(screen.queryByText("理解检查")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成理解检查" })).not.toBeInTheDocument();
  });

  it("moves focus to the result on mobile after a submission and keeps the question when switching back", async () => {
    vi.stubGlobal("matchMedia", (media: string) => ({
      media, matches: media === "(max-width: 1023px)", addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    try {
      testState.callTutor.mockResolvedValueOnce(examples[0]);
      render(<SolveWorkspace />);
      const switcher = within(screen.getByRole("group", { name: "答疑区域切换" }));
      const input = switcher.getByRole("button", { name: "题目" });
      const result = switcher.getByRole("button", { name: "解析" });
      const question = screen.getByLabelText("数学题目");
      expect(input).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(screen.getByRole("button", { name: "开始解析" }));
      expect(await screen.findByRole("heading", { name: "解析完成" })).toHaveFocus();
      expect(result).toHaveAttribute("aria-pressed", "true");
      expect(document.getElementById(result.getAttribute("aria-controls")!)).toBeInTheDocument();
      fireEvent.click(input);
      expect(input).toHaveAttribute("aria-pressed", "true");
      expect(question).toHaveValue(examples[0].normalizedQuestion);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("switches between two independent worked solutions without mixing steps or feedback", async () => {
    useMathLabStore.setState({ settings: { ...defaultSettings, learnerProfile: { ...defaultSettings.learnerProfile, tutoringStyle: "complete" } } });
    const original = examples[0].steps[0];
    const methods = exampleMethods(retiredFixtures[0].id)!;
    const alternate = methods.methods[1];
    testState.callTutor.mockResolvedValueOnce(methods);
    render(<SolveWorkspace />);
    const first = screen.getByRole("tab", { name: "解法一" });
    const second = screen.getByRole("tab", { name: "解法二" });
    expect(first).toHaveAttribute("aria-selected", "true");
    fireEvent.change(screen.getByLabelText(`关于“${original.title}”的困惑`), { target: { value: "原解法的疑问" } });

    fireEvent.mouseDown(second, { button: 0 });
    expect(second).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("heading", { name: alternate.steps[0].title })).toBeVisible();
    expect(screen.queryByRole("heading", { name: original.title })).not.toBeInTheDocument();
    expect(screen.getAllByRole("region", { name: "专属讲解" })).toHaveLength(1);
    fireEvent.change(screen.getByLabelText(`关于“${alternate.steps[0].title}”的困惑`), { target: { value: "备用解法的疑问" } });
    fireEvent.mouseDown(first, { button: 0 });
    expect(screen.queryByRole("heading", { name: alternate.steps[0].title })).not.toBeInTheDocument();
    expect(screen.getByLabelText(`关于“${original.title}”的困惑`)).toHaveValue("原解法的疑问");
    fireEvent.mouseDown(second, { button: 0 });
    expect(screen.getByLabelText(`关于“${alternate.steps[0].title}”的困惑`)).toHaveValue("备用解法的疑问");
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
  });

  it("loads the alternate method for a custom solution on demand and can retry a failed request", async () => {
    useMathLabStore.setState({ settings: { ...defaultSettings, learnerProfile: { ...defaultSettings.learnerProfile, tutoringStyle: "complete" } } });
    const original = { ...examples[0], id: "custom-method" };
    const methods = exampleMethods(retiredFixtures[0].id)!;
    testState.params = { handoff: saveSolveHandoff(original) };
    testState.callTutor.mockRejectedValueOnce(new Error("连接中断")).mockResolvedValueOnce(methods);
    render(<SolveWorkspace />);
    const second = await screen.findByRole("tab", { name: "解法二" });
    expect(testState.callTutor).not.toHaveBeenCalled();
    fireEvent.mouseDown(second, { button: 0 });
    expect(await screen.findByRole("alert")).toHaveTextContent("连接中断");
    expect(screen.queryByRole("heading", { name: original.steps[0].title })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByRole("heading", { name: methods.methods[1].steps[0].title })).toBeVisible();
    expect(testState.callTutor).toHaveBeenLastCalledWith(expect.objectContaining({
      action: "multi-method", sourceQuestion: original.normalizedQuestion, originalApproach: expect.stringContaining(original.steps[0].title),
    }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("keeps formulas visible in every revealed step, not just the active step", () => {
    useMathLabStore.setState({ settings: { ...defaultSettings, learnerProfile: { ...defaultSettings.learnerProfile, tutoringStyle: "complete" } } });
    const { container } = render(<SolveWorkspace />);
    const articles = container.querySelectorAll("article");
    expect(articles).toHaveLength(examples[0].steps.length);
    articles.forEach((article, index) => expect(article.querySelectorAll(".katex")).toHaveLength(examples[0].steps[index].formulas.length));
  });

  it("automatically starts a question submitted from the homepage", async () => {
    testState.params = { question: "求 x+1=0", auto: "1" };
    testState.callTutor.mockResolvedValue(examples[0]);
    render(<SolveWorkspace />);

    await waitFor(() => expect(testState.callTutor).toHaveBeenCalledWith(expect.objectContaining({
      action: "solve",
      question: "求 x+1=0",
    }), expect.objectContaining({ onNotice: expect.any(Function) })));
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
  });

  it("opens the homepage photo result without solving or charging again", async () => {
    testState.params = { handoff: saveSolveHandoff(examples[1]) };
    render(<SolveWorkspace />);
    await waitFor(() => expect(useMathLabStore.getState().currentSolution).toEqual(examples[1]));
    expect(testState.callTutor).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("mathlab.solve-handoff.v1")).toBeNull();
    expect(sessionStorage.getItem(SOLVE_SESSION_KEY)).not.toBeNull();
  });

  it("uses automatic mode then shows the recommended text lesson without a chart", async () => {
    testState.params = { question: "解方程 x+1=0", auto: "1" };
    testState.callTutor.mockResolvedValue({ ...examples[0], id: "generated", normalizedQuestion: "解方程 x+1=0",
      recommendedMode: "concise", explanationMode: "concise", modeReason: "只需移项。", visualization: undefined });
    render(<SolveWorkspace />);
    await screen.findByText("推荐讲解：简洁 · 只需移项。");
    expect(testState.callTutor).toHaveBeenCalledWith(expect.objectContaining({ mode: "auto" }), expect.objectContaining({ onNotice: expect.any(Function) }));
    expect(screen.getByLabelText("当前答疑方式")).toHaveTextContent("自动匹配");
    expect(screen.queryByText("讲解方式")).not.toBeInTheDocument();
    expect(screen.queryByTestId("math-plot")).not.toBeInTheDocument();
    expect(screen.queryByText("实时可视化")).not.toBeInTheDocument();
  });

  it("regenerates an AI lesson when the user selects a different mode", async () => {
    testState.params = { question: "解方程 x+1=0", auto: "1" };
    const result = { ...examples[0], id: "generated", normalizedQuestion: "解方程 x+1=0",
      recommendedMode: "concise", explanationMode: "concise", modeReason: "只需移项。", visualization: undefined };
    testState.callTutor.mockResolvedValueOnce(result).mockResolvedValueOnce({ ...result, explanationMode: "detailed" });
    render(<SolveWorkspace />);
    await screen.findByText("推荐讲解：简洁 · 只需移项。");
    act(() => { window.dispatchEvent(new CustomEvent(TUTOR_MODE_EVENT, { detail: { mode: "detailed" }, cancelable: true })); });
    await waitFor(() => expect(testState.callTutor).toHaveBeenCalledTimes(2));
    expect(testState.callTutor).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "detailed", question: result.normalizedQuestion }), expect.objectContaining({ onNotice: expect.any(Function) }));
    await screen.findByText("当前采用：详细");
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: "解方程 x+2=0" } });
    expect(screen.getByLabelText("当前答疑方式")).toHaveTextContent("详细答疑");
    expect(readSolveSession()?.modeSelection).toBe("detailed");
    expect(screen.queryByText("当前采用：详细")).not.toBeInTheDocument();
  });

  it.each(["concise", "detailed", "visual"])("uses the %s navigation entry for a newly typed question", async (selection) => {
    testState.params = { mode: selection };
    testState.callTutor.mockResolvedValue({ ...examples[0], id: "generated", normalizedQuestion: "解方程 x+2=0" });
    render(<SolveWorkspace />);
    expect(screen.queryByText("讲解方式")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: "解方程 x+2=0" } });
    fireEvent.click(screen.getByRole("button", { name: "开始解析" }));
    await waitFor(() => expect(testState.callTutor).toHaveBeenCalledTimes(1));
    expect(testState.callTutor).toHaveBeenCalledWith(expect.objectContaining({ action: "solve", mode: selection, question: "解方程 x+2=0" }), expect.anything());
  });

  it("keeps an unsent question when entering a mode from another page", () => {
    const first = render(<SolveWorkspace />);
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: "未提交的问题：证明调和级数发散。" } });
    first.unmount();
    testState.params = { mode: "concise" };
    render(<SolveWorkspace />);
    expect(screen.getByLabelText("数学题目")).toHaveValue("未提交的问题：证明调和级数发散。");
    expect(screen.getByLabelText("当前答疑方式")).toHaveTextContent("简洁答疑");
    expect(testState.callTutor).not.toHaveBeenCalled();
  });

  it("regenerates a restored AI lesson for a new navigation mode, but not again on refresh", async () => {
    const result = { ...examples[0], id: "generated", normalizedQuestion: "解方程 x+1=0", recommendedMode: "concise", explanationMode: "concise", visualization: undefined };
    testState.params = { question: result.normalizedQuestion, auto: "1" };
    testState.callTutor.mockResolvedValueOnce(result).mockResolvedValueOnce({ ...result, explanationMode: "detailed" });
    const first = render(<SolveWorkspace />);
    await waitFor(() => expect(readSolveSession()?.solution?.id).toBe("generated"));
    first.unmount();
    testState.params = { mode: "detailed" };
    const second = render(<SolveWorkspace />);
    await waitFor(() => expect(testState.callTutor).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(readSolveSession()?.solution?.explanationMode).toBe("detailed"));
    expect(testState.callTutor).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "detailed", question: result.normalizedQuestion }), expect.anything());
    second.unmount();
    render(<SolveWorkspace />);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(testState.callTutor).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("当前答疑方式")).toHaveTextContent("详细答疑");
  });

  it("keeps the uploaded image and caption when switching modes without reloading", async () => {
    render(<SolveWorkspace />);
    fireEvent.change(screen.getByLabelText("相册 / 选择图片"), { target: { files: [new File(["test"], "test.png", { type: "image/png" })] } });
    const image = await screen.findByAltText("待识别题目预览");
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: "请检查图片中的第二步。" } });
    act(() => { window.dispatchEvent(new CustomEvent(TUTOR_MODE_EVENT, { detail: { mode: "detailed" }, cancelable: true })); });
    expect(screen.getByAltText("待识别题目预览")).toBe(image);
    expect(screen.getByLabelText("数学题目")).toHaveValue("请检查图片中的第二步。");
    expect(readSolveSession()?.modeSelection).toBe("detailed");
    expect(testState.callTutor).not.toHaveBeenCalled();
  });

  it("ignores invalid navigation modes instead of sending them to the model", async () => {
    testState.params = { mode: "invalid" };
    render(<SolveWorkspace />);
    act(() => { window.dispatchEvent(new CustomEvent(TUTOR_MODE_EVENT, { detail: { mode: "invalid" }, cancelable: true })); });
    expect(readSolveSession()?.modeSelection).toBe("auto");
    expect(testState.callTutor).not.toHaveBeenCalled();
  });

  it("shows a clarification without an answer or graph", async () => {
    testState.params = { question: "帮我计算这个积分", auto: "1" };
    testState.callTutor.mockResolvedValue({ ...examples[0], normalizedQuestion: testState.params.question,
      status: "needs_more_info", steps: [], finalAnswerLatex: "", visualization: undefined, limitations: ["请提供被积函数和积分上下限。"] });
    render(<SolveWorkspace />);
    await screen.findByLabelText("补充：请提供被积函数和积分上下限。");
    expect(screen.queryByText("最终答案")).not.toBeInTheDocument();
    expect(screen.queryByText("收藏错题")).not.toBeInTheDocument();
  });

  it("preserves a failed question without presenting the unrelated offline answer", async () => {
    testState.params = { question: "求 x+1=0", auto: "1" };
    testState.callTutor.mockRejectedValue(new Error("模型返回空内容"));
    render(<SolveWorkspace />);
    await screen.findByText("本次未获得有效解析。输入已保留，可修改或重试。");
    expect(screen.getByLabelText("数学题目")).toHaveValue("求 x+1=0");
    expect(screen.queryByRole("button", { name: "识别函数结构" })).not.toBeInTheDocument();
    expect(screen.queryByText("解析完成")).not.toBeInTheDocument();
  });

  it("lets the user confirm a candidate before resubmitting the supplemented question", async () => {
    testState.params = { question: clarificationResult.normalizedQuestion, auto: "1" };
    testState.callTutor.mockResolvedValueOnce(clarificationResult).mockImplementationOnce(async (request) => ({ ...examples[0], normalizedQuestion: request.question }));
    render(<SolveWorkspace />);
    const choice = await screen.findByRole("radio", { name: "求零点" });
    expect(choice).not.toBeChecked();
    fireEvent.click(choice);
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "确认补充并继续解析" }));
    await screen.findByText("解析完成");
    expect(testState.callTutor).toHaveBeenCalledTimes(2);
    expect(testState.callTutor).toHaveBeenLastCalledWith(expect.objectContaining({
      action: "solve", mode: "auto", question: expect.stringContaining("你希望求什么？：求函数零点"), imageDataUrl: undefined,
    }), expect.objectContaining({ onNotice: expect.any(Function) }));
    expect((screen.getByLabelText("数学题目") as HTMLTextAreaElement).value).toContain("用户确认的补充条件");
  });

  it("restores an unsubmitted clarification choice and custom answer without a new AI call", async () => {
    testState.params = { question: clarificationResult.normalizedQuestion, auto: "1" };
    testState.callTutor.mockResolvedValue(clarificationResult);
    const page = render(<SolveWorkspace />);
    fireEvent.click(await screen.findByRole("radio", { name: "自己填写" }));
    fireEvent.change(screen.getByLabelText("补充：你希望求什么？"), { target: { value: "分析单调性" } });
    page.unmount();
    testState.params = {};
    useMathLabStore.setState({ currentSolution: null });
    render(<SolveWorkspace />);
    expect(screen.getByRole("radio", { name: "自己填写" })).toBeChecked();
    expect(screen.getByLabelText("补充：你希望求什么？")).toHaveValue("分析单调性");
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
  });

  it("continues asking when confirmed text still lacks necessary conditions", async () => {
    testState.params = { question: clarificationResult.normalizedQuestion, auto: "1" };
    testState.callTutor.mockResolvedValueOnce(clarificationResult).mockImplementationOnce(async (request) => ({
      ...clarificationResult, normalizedQuestion: request.question, inputAssessment: undefined, limitations: ["请补充定义域。"],
    }));
    render(<SolveWorkspace />);
    fireEvent.click(await screen.findByRole("radio", { name: "求极值" }));
    fireEvent.click(screen.getByRole("button", { name: "确认补充并继续解析" }));
    await screen.findByLabelText("补充：请补充定义域。");
    expect(screen.queryByText("最终答案")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认补充并继续解析" })).toBeDisabled();
  });

  it("restores unsolved text after native navigation discards the in-memory store", () => {
    const page = render(<SolveWorkspace />);
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: "请证明这个极限存在，我还没有提交" } });
    page.unmount();
    useMathLabStore.setState({ currentSolution: null });
    render(<SolveWorkspace />);
    expect(screen.getByLabelText("数学题目")).toHaveValue("请证明这个极限存在，我还没有提交");
    expect(screen.queryByText("解析完成")).not.toBeInTheDocument();
    expect(testState.callTutor).not.toHaveBeenCalled();
  });

  it("restores the exact harmonic-series source with a rendered preview after navigation", () => {
    const value = String.raw`证明调和级数 \sum_{n=1}^{\infty} \frac{1}{n} 发散。`;
    const page = render(<SolveWorkspace />);
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value } });
    page.unmount();
    useMathLabStore.setState({ currentSolution: null });
    render(<SolveWorkspace />);
    expect(screen.getByLabelText("数学题目")).toHaveValue(value);
    expect(screen.getByRole("region", { name: "题目公式预览" }).querySelector(".mfrac")).toBeInTheDocument();
    expect(testState.callTutor).not.toHaveBeenCalled();
  });

  it("restores revealed steps, active step, notes and visualization parameters", () => {
    seedAnswer(1);
    const page = render(<SolveWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "我理解了，继续" }));
    fireEvent.click(screen.getByRole("button", { name: "我理解了，继续" }));
    fireEvent.click(screen.getByRole("button", { name: "我理解了，继续" }));
    fireEvent.change(screen.getByPlaceholderText("写下当时的错误思路或复习提醒（可选）"), { target: { value: "不能弄错零点" } });
    const parameter = examples[1].visualization!.parameters[0];
    fireEvent.change(screen.getByRole("spinbutton", { name: parameter.label + "数值" }), { target: { value: "2" } });
    const saved = readSolveSession()!;
    expect(saved.progressCount).toBe(4);
    page.unmount();
    useMathLabStore.setState({ currentSolution: null });
    render(<SolveWorkspace />);
    const lastStep = screen.getByRole("article", { name: "第4步：" + examples[1].steps[3].title });
    const answer = screen.getByRole("region", { name: "最终答案" });
    expect(lastStep.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByPlaceholderText("写下当时的错误思路或复习提醒（可选）")).toHaveValue("不能弄错零点");
    expect(screen.getByRole("spinbutton", { name: parameter.label + "数值" })).toHaveValue(2);
    expect(readSolveSession()?.activeStep).toBe(saved.activeStep);
  });

  it("restores an AI result on browser back without automatically charging again", async () => {
    testState.params = { question: "解方程 x+1=0", auto: "1" };
    const result = { ...examples[0], id: "ai-saved", normalizedQuestion: testState.params.question, visualization: undefined, explanationMode: "concise" };
    testState.callTutor.mockResolvedValue(result);
    const page = render(<SolveWorkspace />);
    await screen.findByText("解析完成");
    page.unmount();
    useMathLabStore.setState({ currentSolution: null });
    render(<SolveWorkspace />);
    await screen.findByText("解析完成");
    expect(screen.getByLabelText("数学题目")).toHaveValue(result.normalizedQuestion);
    expect(testState.callTutor).toHaveBeenCalledTimes(1);
  });

  it("opens a different explicit question rather than overwriting it with the last draft", () => {
    const page = render(<SolveWorkspace />);
    fireEvent.change(screen.getByLabelText("数学题目"), { target: { value: "旧题目草稿" } });
    page.unmount();
    testState.params = { question: "另一道新题目" };
    useMathLabStore.setState({ currentSolution: null });
    render(<SolveWorkspace />);
    expect(screen.getByLabelText("数学题目")).toHaveValue("另一道新题目");
    expect(testState.callTutor).not.toHaveBeenCalled();
  });

  it("does not silently repeat a pending solve after leaving the page", async () => {
    testState.params = { question: "求一个尚未完成的题目", auto: "1" };
    let finish!: (value: unknown) => void;
    testState.callTutor.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const page = render(<SolveWorkspace />);
    await waitFor(() => expect(testState.callTutor).toHaveBeenCalledTimes(1));
    page.unmount();
    testState.params = {};
    useMathLabStore.setState({ currentSolution: null });
    render(<SolveWorkspace />);
    expect(screen.getByText("上次请求在离开页面时中断，题目和进度已保留，请手动重试。")).toBeInTheDocument();
    expect(screen.getByLabelText("数学题目")).toHaveValue("求一个尚未完成的题目");
    finish(examples[0]);
    await waitFor(() => expect(testState.callTutor).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("解析完成")).not.toBeInTheDocument();
  });
});
