import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PracticePage from "@/app/practice/page";
import { POST as matchRequest } from "@/app/api/practice/match/route";
import papers from "@/data/practice/papers.json";
import { examples } from "@/lib/examples";
import { importedMultipleChoicePracticeSchema, importedPracticeSchema, matchPractice } from "@/lib/imported-practice";
import { generateReviewPlan } from "@/lib/learning";
import { emptyLearning, LEARNING_KEY, readLearning, useLearningStore } from "@/lib/learning-store";
import { readPracticeHistory, recordPracticeBasis } from "@/lib/practice-basis";
import { practiceOptionIds } from "@/lib/practice-schema";
import { simulationPracticeBank } from "@/lib/simulation-practice";
import { defaultSettings } from "@/lib/storage";
import { useMathLabStore } from "@/lib/store";

vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useMathLabStore.setState({ mistakes: [], settings: defaultSettings, understandingAttempts: [], hydrated: true });
  useLearningStore.setState({ data: emptyLearning, hydrated: true, activeExampleId: null });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/practice/match") return matchRequest(new Request("http://localhost/api/practice/match", init));
    if (url === "/api/tutor") return Response.json({ code: "missing_key", message: "请配置模型。" }, { status: 401 });
    return new Response(null, { status: 204 });
  }));
});

const derivative = examples[1];

function pickTopic(label: string) {
  fireEvent.change(screen.getByRole("searchbox", { name: "搜索知识点" }), { target: { value: label } });
  fireEvent.click(screen.getByRole("checkbox", { name: label }));
}

describe("practice matched from tutoring", () => {
  it("prepares all bank questions for single-choice practice without changing the source papers", () => {
    expect(importedMultipleChoicePracticeSchema.safeParse(simulationPracticeBank).success).toBe(true);
    const questionKeys = (entries: typeof simulationPracticeBank | typeof papers) =>
      entries.flatMap(({ id, paper }) => paper.questions.map((question) => [id, question.id]));
    expect(questionKeys(simulationPracticeBank)).toEqual(questionKeys(papers));
    expect(papers.find(({ id }) => id === "bupt-analysis-2025-spring-final-b")?.paper.questions
      .find(({ id }) => id === "i-10")?.choices).toBeUndefined();
  });

  it("matches and grades a former fill-in question from the bank", async () => {
    render(<PracticePage />);
    fireEvent.click(screen.getByRole("radio", { name: "按知识点" }));
    pickTopic("旋度");
    fireEvent.click(screen.getByRole("button", { name: "开始专项模拟" }));
    const groups = await screen.findAllByRole("group", { name: /^第 \d+ 题选项$/ });
    const { questions } = useLearningStore.getState().data.sessions[0].paper;
    const index = questions.findIndex((question) => /^求向量场 .*\(y,z,x\)/.test(question.question));
    expect(index).toBeGreaterThanOrEqual(0);
    const choices = questions[index].choices!;
    const correctIndex = practiceOptionIds.indexOf(choices.correct);
    expect(choices.options[correctIndex]).toBe("$(-1,-1,-1)$");
    const buttons = within(groups[index]).getAllByRole("button");
    expect(buttons).toHaveLength(4);
    fireEvent.click(buttons[correctIndex]);
    expect(screen.getByText("回答正确")).toBeInTheDocument();
  });

  it("prioritizes the same type, includes topic matches, and excludes other subjects", () => {
    const bank = importedPracticeSchema.parse([papers[0]]);
    bank[0].paper.questions.push({
      ...bank[0].paper.questions[2], id: "unrelated", subject: "线性代数", question: "求这个矩阵的秩。",
    });
    const matches = matchPractice(derivative, bank);
    expect(matches.map((question) => question.question)).toEqual(
      [2, 0, 1].map((index) => papers[0].paper.questions[index].question),
    );
  });

  it("opens, saves and submits a matched practice without a manual paper picker", async () => {
    const page = render(<PracticePage />);
    expect(screen.queryByLabelText("导入试卷")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "按知识点" }));
    pickTopic("多元函数微分");
    pickTopic("旋度");
    expect(screen.getByText("已选 2 项")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "开始专项模拟" }));
    const groups = await screen.findAllByRole("group", { name: /^第 \d+ 题选项$/ });
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)).toEqual({
      mode: "topics", topics: ["chapter:multivariable", "旋度"],
    });
    expect(screen.queryByText("查看参考答案")).not.toBeInTheDocument();

    const { questions } = useLearningStore.getState().data.sessions[0].paper;
    expect(questions[0].topics.some((topic) => /多元|偏导|切平面|全微分/.test(topic))).toBe(true);
    expect(questions.some((question) => question.topics.includes("旋度"))).toBe(true);
    expect(groups).toHaveLength(questions.length);
    const questionLink = screen.getAllByRole("heading", { level: 3 }).flatMap((heading) => within(heading).queryAllByRole("link"))[0];
    const questionUrl = new URL(questionLink.getAttribute("href")!, "http://localhost");
    expect(questionUrl.searchParams.get("auto")).toBeNull();
    expect(new URLSearchParams(questionUrl.hash.slice(1)).get("question")).toContain(questions[0].choices!.options[0]);
    fireEvent.click(screen.getByText("交卷并查看反馈"));
    expect(await screen.findByText("请先完成所有题目的回答，空白题目不会被自动判错。")).toBeInTheDocument();
    const answers: Record<string, string> = {};
    for (const [index, question] of questions.entries()) {
      const choices = within(groups[index]).getAllByRole("button");
      const correct = practiceOptionIds.indexOf(question.choices!.correct);
      const selected = index === 0 ? (correct + 1) % 4 : correct;
      expect(choices).toHaveLength(4);
      expect(choices[correct].firstElementChild).not.toHaveClass("bg-emerald-700");
      fireEvent.click(choices[selected]);
      expect(choices[correct].firstElementChild).toHaveClass("bg-emerald-700");
      expect(choices[selected]).toHaveAttribute("aria-pressed", "true");
      if (selected !== correct) {
        expect(choices[selected].firstElementChild).toHaveClass("bg-red-700");
        fireEvent.click(choices[correct]);
        expect(choices[selected]).toHaveAttribute("aria-pressed", "true");
      } else {
        expect(groups[index].querySelector(".bg-red-700")).toBeNull();
      }
      answers[question.id] = practiceOptionIds[selected];
    }
    expect(screen.getByText(/回答错误，正确选项为/)).toBeInTheDocument();
    const saved = readLearning();
    expect(saved.sessions[0].answers).toEqual(answers);
    page.unmount();
    useLearningStore.setState({ data: saved });
    render(<PracticePage />);
    expect(screen.getByText(/回答错误，正确选项为/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("交卷并查看反馈"));
    expect(screen.getAllByText("查看参考答案")).toHaveLength(questions.length);
    expect(screen.getByText(`答对 ${questions.length - 1}/${questions.length} 题`)).toBeInTheDocument();
    const solutionLink = screen.getAllByRole("link", { name: "分步解析与错题收藏" })[0];
    const solutionUrl = new URL(solutionLink.getAttribute("href")!, "http://localhost");
    expect(solutionUrl.searchParams.get("auto")).toBe("1");
    expect(new URLSearchParams(solutionUrl.hash.slice(1)).get("question")).toContain(questions[0].choices!.options[0]);
    const restored = readLearning();
    expect(restored.sessions[0]).toMatchObject({
      origin: "imported", feedback: {}, answers,
    });
    expect(restored.activityDays).toHaveLength(1);
    expect(screen.queryByText(/题目来源 ·/)).not.toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.every(([url]) => url !== "/api/tutor")).toBe(true);
  });

  it("guides users without tutoring history and handles unavailable AI when variants cannot be calculated", async () => {
    const rendered = render(<PracticePage />);
    expect(screen.getByRole("link", { name: "先完成一道智能答疑" })).toHaveAttribute("href", "/solve");
    recordPracticeBasis({ ...derivative, subject: "线性代数", questionType: "矩阵秩", topics: ["矩阵秩"], normalizedQuestion: "求给定矩阵的秩。" });
    rendered.rerender(<PracticePage />);
    fireEvent.click(screen.getByRole("button", { name: "开始专项模拟" }));
    expect(await screen.findByText(/请配置模型/)).toBeInTheDocument();
    expect(readLearning().sessions).toHaveLength(0);
  });

  it("starts with fewer than three matching questions and preserves legacy study data", async () => {
    const store = useLearningStore.getState();
    useMathLabStore.getState().addMistake({ solution: examples[0], errorReason: "配方错误", note: "" });
    store.savePlan(generateReviewPlan(useMathLabStore.getState().mistakes, "2026-12-01", 30));
    store.saveMaterial({ title: "旧资料", summary: "保留内容", topics: ["配方法"], questions: ["求函数零点"], warnings: [] }, "旧资料");
    store.activity();
    const before = structuredClone(useLearningStore.getState().data);
    render(<PracticePage />);
    fireEvent.click(screen.getByRole("radio", { name: "按知识点" }));
    pickTopic("切线方程");
    fireEvent.click(screen.getByRole("button", { name: "开始专项模拟" }));
    await screen.findByRole("group", { name: "第 1 题选项" });
    const persisted = JSON.parse(localStorage.getItem(LEARNING_KEY)!);
    expect(persisted.plan).toEqual(before.plan);
    expect(persisted.materials).toEqual(before.materials);
    expect(persisted.activityDays).toEqual(before.activityDays);
    expect(readLearning().sessions[0].paper.questions).toHaveLength(2);
  });

  it("adapts multiple past tutoring questions first and adds recalculated exam variants", async () => {
    recordPracticeBasis({ ...derivative, normalizedQuestion: "求向量场 A=(y,z,x) 的旋度。", questionType: "旋度", topics: ["旋度"] });
    recordPracticeBasis(examples[0]);
    recordPracticeBasis(derivative);
    expect(readPracticeHistory().map(({ questionType }) => questionType)).toEqual(["导数与极值", "二次函数", "旋度"]);
    render(<PracticePage />);
    fireEvent.click(screen.getByRole("button", { name: "开始专项模拟" }));
    await screen.findAllByRole("group", { name: /^第 \d+ 题选项$/ });
    const { questions } = readLearning().sessions[0].paper;
    expect(questions.slice(0, 3).map(({ variantOf }) => variantOf)).toEqual(["history", "history", "history"]);
    expect(questions[0].question).not.toBe(derivative.normalizedQuestion);
    expect(questions.some(({ variantOf }) => variantOf === "bank")).toBe(true);
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)).toEqual({
      mode: "smart", history: readPracticeHistory().map(({ subject, questionType, topics }) => ({ subject, questionType, topics })),
    });
    expect(questions.every(({ choices }) => choices?.options.length === 4)).toBe(true);
  });

  it("opens the old unanswered example as four-choice questions without matching a new paper", () => {
    const legacy = legacyExample();
    localStorage.setItem(LEARNING_KEY, JSON.stringify({ ...emptyLearning, sessions: [legacy] }));
    useLearningStore.setState({ hydrated: false });
    useLearningStore.getState().hydrate();
    render(<PracticePage />);

    const groups = screen.getAllByRole("group", { name: /^第 \d+ 题选项$/ });
    expect(groups).toHaveLength(3);
    expect(screen.queryByText("原作答记录")).not.toBeInTheDocument();
    for (const group of groups) expect(within(group).getAllByRole("button")).toHaveLength(4);
    const [wrong, correct] = within(groups[0]).getAllByRole("button");
    fireEvent.click(wrong);
    expect(wrong.firstElementChild).toHaveClass("bg-red-700");
    expect(correct.firstElementChild).toHaveClass("bg-emerald-700");
    expect(readLearning().sessions[0]).toMatchObject({
      id: legacy.id, source: legacy.source, createdAt: legacy.createdAt, answers: { q1: "A" },
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("resumes the selected example with its answers after a site navigation", () => {
    const legacy = legacyExample();
    const ordinary = { ...legacy, id: "ordinary", paper: { ...legacy.paper, title: "我的题库测验" } };
    localStorage.setItem(LEARNING_KEY, JSON.stringify({ ...emptyLearning, sessions: [ordinary, legacy] }));
    openDocument("navigate");
    const page = render(<PracticePage />);
    fireEvent.change(screen.getByLabelText("历史测验"), { target: { value: legacy.id } });
    const groups = screen.getAllByRole("group", { name: /^第 \d+ 题选项$/ });
    for (const group of groups) fireEvent.click(within(group).getAllByRole("button")[0]);
    fireEvent.click(screen.getByText("交卷并查看反馈"));

    page.unmount();
    openDocument("navigate", `${window.location.origin}/report`);
    const resumed = render(<PracticePage />);
    expect(screen.getByLabelText("历史测验")).toHaveValue(legacy.id);
    expect(screen.getByText(/已答 3\/3 题/)).toBeInTheDocument();
    expect(screen.getAllByText("查看参考答案")).toHaveLength(3);
    expect(screen.getAllByText(/回答错误，正确选项为/).length).toBeGreaterThan(0);

    resumed.unmount();
    openDocument("reload", `${window.location.origin}/report`);
    expect(readLearning().sessions.find((session) => session.id === legacy.id)).toMatchObject({
      answers: {}, feedback: {}, submittedAt: null,
    });
    expect(useLearningStore.getState().activeExampleId).toBeNull();
  });

  it.each(["navigate", "reload"] as const)("resets old example answers on fresh entry (%s) while keeping ordinary test history", (type) => {
    const legacy = { ...legacyExample(), answers: { q1: "先求导，再代入切点。" }, submittedAt: "2026-11-01T00:01:00Z" };
    const ordinary = { ...legacy, id: "ordinary", paper: { ...legacy.paper, title: "我的题库测验" } };
    localStorage.setItem(LEARNING_KEY, JSON.stringify({ ...emptyLearning, sessions: [legacy, ordinary] }));
    openDocument(type);
    expect(readLearning().sessions[1]).toMatchObject({ id: ordinary.id, answers: ordinary.answers, submittedAt: ordinary.submittedAt });
    expect(JSON.parse(localStorage.getItem(LEARNING_KEY)!).sessions[0]).toMatchObject({
      id: legacy.id, answers: {}, feedback: {}, submittedAt: null,
    });
    render(<PracticePage />);
    expect(screen.getByText(/已答 0\/3 题/)).toBeInTheDocument();
    expect(screen.getAllByRole("group", { name: /^第 \d+ 题选项$/ })).toHaveLength(3);
    expect(screen.queryByText("原作答记录")).not.toBeInTheDocument();
    expect(screen.queryByText("查看参考答案")).not.toBeInTheDocument();
  });
});

function openDocument(type: "navigate" | "reload", referrer = "") {
  vi.spyOn(document, "referrer", "get").mockReturnValue(referrer);
  vi.stubGlobal("performance", { now: () => 0, getEntriesByType: () => [{ type }] });
  useLearningStore.setState({ data: emptyLearning, hydrated: false });
  useLearningStore.getState().hydrate();
}

function legacyExample() {
  const { source, paper } = papers[0];
  return {
    id: "legacy", origin: "imported", source, createdAt: "2026-11-01T00:00:00Z", submittedAt: null,
    paper: {
      ...paper,
      questions: paper.questions.map((question) => ({
        ...question,
        choices: undefined,
        question: question.id === "q3"
          ? "函数 $f(x)=x^3$ 在 $x=0$ 处的导数为零。判断该点是否为局部极值点，并说明理由。"
          : question.question,
      })),
    },
    answers: {}, feedback: {},
  };
}
