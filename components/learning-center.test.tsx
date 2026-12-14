import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PracticePage from "@/app/practice/page";
import { POST as matchRequest } from "@/app/api/practice/match/route";
import papers from "@/data/practice/papers.json";
import demoPaper from "@/testdata/practice-demo.json";
import { examples } from "@/lib/examples";
import { importedMultipleChoicePracticeSchema, importedPracticeSchema, matchPractice } from "@/lib/imported-practice";
import { generateReviewPlan, localDay } from "@/lib/learning";
import { emptyLearning, LEARNING_KEY, readLearning, useLearningStore } from "@/lib/learning-store";
import { readPracticeHistory, recordPracticeBasis } from "@/lib/practice-basis";
import { practiceOptionIds } from "@/lib/practice-schema";
import { simulationPracticeBank } from "@/lib/simulation-practice";
import { defaultSettings } from "@/lib/storage";
import { useMathLabStore } from "@/lib/store";

vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useMathLabStore.setState({ mistakes: [], settings: defaultSettings, understandingAttempts: [], hydrated: true });
  useLearningStore.setState({ data: emptyLearning, hydrated: true });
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
    expect(questionKeys(simulationPracticeBank).slice(0, questionKeys(papers).length)).toEqual(questionKeys(papers));
    expect(simulationPracticeBank.some(({ paper }) => paper.questions.some(({ subject }) => subject === "线性代数"))).toBe(true);
    expect(simulationPracticeBank.some(({ paper }) => paper.questions.some(({ subject }) => subject === "概率统计"))).toBe(true);
    expect(papers.find(({ id }) => id === "bupt-analysis-2025-spring-final-b")?.paper.questions
      .find(({ id }) => id === "i-10")?.choices).toBeUndefined();
  });

  it("matches and grades a former fill-in question from the bank", async () => {
    render(<PracticePage />);
    fireEvent.click(screen.getByRole("radio", { name: "按知识点" }));
    pickTopic("旋度");
    fireEvent.click(screen.getByRole("button", { name: "开始专项模拟" }));
    await screen.findAllByRole("group", { name: /^第 \d+ 题选项$/ });
    const { questions } = useLearningStore.getState().data.sessions[0].paper;
    const index = questions.findIndex((question) => /^求向量场 .*\(y,z,x\)/.test(question.question));
    expect(index).toBeGreaterThanOrEqual(0);
    const choices = questions[index].choices!;
    const correctIndex = practiceOptionIds.indexOf(choices.correct);
    expect(choices.options[correctIndex]).toBe("$(-1,-1,-1)$");
    fireEvent.click(screen.getByRole("button", { name: "第 " + (index + 1) + " 题，未答" }));
    const buttons = within(screen.getByRole("group", { name: "第 " + (index + 1) + " 题选项" })).getAllByRole("button");
    expect(buttons).toHaveLength(4);
    fireEvent.click(buttons[correctIndex]);
    expect(screen.queryByText("正确答案")).not.toBeInTheDocument();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByText("交卷并查看反馈"));
    expect(screen.getByText("正确")).toBeVisible();
  });

  it("prioritizes the same type, includes topic matches, and excludes other subjects", () => {
    const bank = importedPracticeSchema.parse([demoPaper]);
    bank[0].paper.questions.push({
      ...bank[0].paper.questions[2], id: "unrelated", subject: "线性代数", question: "求这个矩阵的秩。",
    });
    const matches = matchPractice(derivative, bank);
    expect(matches.map((question) => question.question)).toEqual(
      [2, 0, 1].map((index) => demoPaper.paper.questions[index].question),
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
      mode: "topics", limit: 5, topics: ["chapter:multivariable", "旋度"],
    });
    expect(screen.queryByText("查看参考答案")).not.toBeInTheDocument();

    const { questions } = useLearningStore.getState().data.sessions[0].paper;
    expect(questions[0].topics.some((topic) => /多元|偏导|切平面|全微分/.test(topic))).toBe(true);
    expect(questions.some((question) => question.topics.includes("旋度"))).toBe(true);
    expect(groups).toHaveLength(1);
    expect(questions).toHaveLength(5);
    expect(screen.queryByRole("link", { name: /第 1 题/ })).not.toBeInTheDocument();
    expect(screen.queryByText("查看提示")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("交卷并查看反馈"));
    expect(screen.getByText("请先回答至少一道题。")).toBeVisible();
    const answers: Record<string, string> = {};
    for (const [index, question] of questions.entries()) {
      const group = screen.getByRole("group", { name: "第 " + (index + 1) + " 题选项" });
      const choices = within(group).getAllByRole("button");
      expect(choices).toHaveLength(4);
      const correct = practiceOptionIds.indexOf(question.choices!.correct);
      const selected = index === 0 ? (correct + 1) % 4 : correct;
      fireEvent.click(choices[(selected + 1) % 4]);
      fireEvent.keyDown(window, { key: practiceOptionIds[selected].toLowerCase() });
      expect(choices[selected]).toHaveAttribute("aria-pressed", "true");
      expect(screen.queryByText("正确答案")).not.toBeInTheDocument();
      answers[question.id] = practiceOptionIds[selected];
      if (index < questions.length - 1) fireEvent.click(screen.getByText("下一题"));
    }
    const saved = readLearning();
    expect(new URLSearchParams(window.location.search).get("session")).toBe(saved.sessions[0].id);
    expect(saved.sessions[0].answers).toEqual(answers);
    page.unmount();
    useLearningStore.setState({ data: saved });
    render(<PracticePage />);
    expect(screen.getByRole("button", { name: /第 1 题，已选/ })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "返回出题" }));
    fireEvent.click(screen.getByRole("button", { name: /继续作答/ }));
    expect(screen.getByRole("button", { name: /第 1 题，已选/ })).toBeVisible();
    expect(screen.queryByRole("list", { name: /答案对照/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("交卷并查看反馈"));
    expect(screen.getAllByText("查看参考答案")).toHaveLength(questions.length);
    expect(screen.getByText(`答对 ${questions.length - 1}/${questions.length} 题`)).toBeInTheDocument();
    const firstRows = within(screen.getByRole("list", { name: "第 1 题答案对照" })).getAllByRole("listitem");
    practiceOptionIds.forEach((id, index) => {
      const row = firstRows[index];
      if (id === questions[0].choices!.correct) {
        expect(row).toHaveAttribute("data-result", "correct");
        expect(row).toHaveTextContent("正确答案");
      } else if (id === answers[questions[0].id]) {
        expect(row).toHaveAttribute("data-result", "wrong");
        expect(row).toHaveTextContent("我的选择");
      } else {
        expect(row).not.toHaveAttribute("data-result");
      }
    });
    const second = screen.getByRole("list", { name: "第 2 题答案对照" });
    expect(second.querySelectorAll("[data-result]")).toHaveLength(1);
    expect(second.querySelector('[data-result="correct"]')).toHaveTextContent("选对了");
    const solutionLink = screen.getAllByRole("link", { name: "分步解析与错题收藏" })[0];
    const solutionUrl = new URL(solutionLink.getAttribute("href")!, "http://localhost");
    expect(solutionUrl.searchParams.get("auto")).toBe("1");
    expect(new URLSearchParams(solutionUrl.hash.slice(1)).get("question")).toContain(questions[0].choices!.options[0]);
    const questionLink = screen.getByRole("link", { name: /^第 1 题：/ });
    const questionUrl = new URL(questionLink.getAttribute("href")!, "http://localhost");
    expect(questionUrl.searchParams.get("auto")).toBeNull();
    expect(new URLSearchParams(questionUrl.hash.slice(1)).get("question")).toContain(questions[0].choices!.options[0]);
    fireEvent.click(screen.getByText("将错题加入错题集"));
    fireEvent.click(screen.getByText("将错题加入错题集"));
    expect(useMathLabStore.getState().mistakes).toHaveLength(1);
    expect(screen.getByText(/保留原有笔记/)).toBeVisible();
    const restored = readLearning();
    expect(restored.sessions[0]).toMatchObject({
      origin: "imported", feedback: {}, answers,
    });
    expect(restored.activityDays).toHaveLength(1);
    expect(screen.queryByText(/题目来源 ·/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("重练错题"));
    expect(readLearning().sessions[0].paper.questions).toEqual([questions[0]]);
    expect(readLearning().sessions[0].answers).toEqual({});
    expect(vi.mocked(fetch).mock.calls.every(([url]) => url !== "/api/tutor")).toBe(true);
  });

  it("persists fifteen questions and separates skipped items from errors", async () => {
    render(<PracticePage />);
    expect(screen.getByRole("radio", { name: "按知识点" })).toBeChecked();
    const start = screen.getByRole("button", { name: "开始专项模拟" });
    fireEvent.click(start);
    expect(screen.getByRole("alert")).toHaveTextContent("请先勾选至少一个章节或知识点");
    expect(start).toHaveAccessibleDescription(/请先勾选/);
    fireEvent.click(screen.getByText("线性代数"));
    expect(screen.getByText("行列式与矩阵")).toBeVisible();
    fireEvent.click(screen.getByText("概率统计"));
    expect(screen.getByText("中心极限定理与抽样分布")).toBeVisible();
    fireEvent.click(start);
    expect(screen.getByRole("alert")).toHaveTextContent("请先勾选至少一个章节或知识点");
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("高等数学"));
    pickTopic("多元函数微分");
    fireEvent.click(screen.getByText("15 题"));
    fireEvent.click(screen.getByText("开始专项模拟"));
    await screen.findByRole("group", { name: "第 1 题选项" });
    const paper = readLearning().sessions[0].paper;
    expect(paper.questions).toHaveLength(15);
    fireEvent.keyDown(window, { key: paper.questions[0].choices!.correct });
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(screen.getByText("交卷并查看反馈"));
    expect(readLearning().sessions[0].submittedAt).toBeNull();
    fireEvent.click(screen.getByText("交卷并查看反馈"));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(screen.getByText("答错 0 题 · 未答 14 题")).toBeVisible();
    const skipped = screen.getByRole("list", { name: "第 2 题答案对照" });
    expect(skipped.querySelectorAll("[data-result]")).toHaveLength(1);
    expect(skipped.querySelector('[data-result="correct"]')).toHaveTextContent("正确答案");
    expect(screen.queryByText("将错题加入错题集")).not.toBeInTheDocument();
    expect(useMathLabStore.getState().understandingAttempts).toHaveLength(1);
  });

  it("guides users without tutoring history and handles unavailable AI when variants cannot be calculated", async () => {
    const rendered = render(<PracticePage />);
    fireEvent.click(screen.getByRole("radio", { name: "智能出题" }));
    expect(screen.getByRole("link", { name: "先完成一道智能答疑" })).toHaveAttribute("href", "/solve");
    recordPracticeBasis({ ...derivative, subject: "线性代数", questionType: "矩阵秩", topics: ["矩阵秩"], normalizedQuestion: "求给定矩阵的秩。" });
    rendered.rerender(<PracticePage />);
    fireEvent.click(screen.getByRole("button", { name: "开始专项模拟" }));
    expect(await screen.findByText(/请配置模型/)).toBeInTheDocument();
    expect(readLearning().sessions).toHaveLength(0);
  });

  it("lets a mobile user retry after a stalled practice bank request", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(fetch).mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      }));
      render(<PracticePage />);
      pickTopic("旋度");
      fireEvent.click(screen.getByRole("button", { name: "开始专项模拟" }));
      expect(screen.getByRole("button", { name: "正在组卷…" })).toBeDisabled();
      await act(() => vi.advanceTimersByTimeAsync(12_000));
      expect(screen.getByRole("alert")).toHaveTextContent("组卷等待超时");
      expect(screen.getByRole("button", { name: "开始专项模拟" })).toBeEnabled();
      expect(readLearning().sessions).toHaveLength(0);
      expect(screen.getByText("已选 1 项")).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "开始专项模拟" }));
    } finally {
      vi.useRealTimers();
    }
    expect(await screen.findByRole("group", { name: "第 1 题选项" })).toBeVisible();
  });

  it("restores browser records and topic links when the practice page opens directly", () => {
    useMathLabStore.setState({ hydrated: false });
    useLearningStore.setState({ hydrated: false });
    window.history.replaceState(null, "", "/practice?topic=" + encodeURIComponent("旋度"));
    render(<PracticePage />);
    expect(screen.getByRole("checkbox", { name: "旋度" })).toBeChecked();
    expect(screen.queryByText("正在读取练习记录…")).not.toBeInTheDocument();
  });

  it("starts a real matched practice and preserves legacy study data", async () => {
    const store = useLearningStore.getState();
    useMathLabStore.getState().addMistake({ solution: examples[0], errorReason: "配方错误", note: "" });
    store.savePlan(generateReviewPlan(useMathLabStore.getState().mistakes, localDay(), 30));
    store.saveMaterial({ title: "旧资料", summary: "保留内容", topics: ["配方法"], questions: ["求函数零点"], warnings: [] }, "旧资料");
    store.activity();
    const before = structuredClone(useLearningStore.getState().data);
    render(<PracticePage />);
    fireEvent.click(screen.getByRole("radio", { name: "按知识点" }));
    pickTopic("曲面切平面");
    fireEvent.click(screen.getByRole("button", { name: "开始专项模拟" }));
    await screen.findByRole("group", { name: "第 1 题选项" });
    const persisted = JSON.parse(localStorage.getItem(LEARNING_KEY)!);
    expect(persisted.plan).toEqual(before.plan);
    expect(persisted.materials).toEqual(before.materials);
    expect(persisted.activityDays).toEqual(before.activityDays);
    expect(readLearning().sessions[0].paper.questions.length).toBeGreaterThan(0);
  });

  it("counts a topic only once per tutoring question and prioritizes unmastered topics", () => {
    const weak = derivative.topics[0];
    useMathLabStore.getState().addMistake({ solution: derivative, note: "", errorReason: "" });
    recordPracticeBasis({ ...derivative, normalizedQuestion: "【测试】第一道", topics: [weak, weak, "其他知识点"] });
    recordPracticeBasis({ ...derivative, normalizedQuestion: "【测试】第二道", topics: ["其他知识点"] });
    render(<PracticePage />);
    const rows = within(screen.getByRole("list", { name: "答疑涉及的知识点" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent(weak);
    expect(rows[0]).toHaveTextContent("待巩固");
    expect(rows[0]).toHaveTextContent("1 道");
    expect(rows[1]).toHaveTextContent("2 道");
    expect(screen.getByRole("radio", { name: "智能出题" })).toBeChecked();
  });

  it("adapts multiple past tutoring questions first and adds recalculated exam variants", async () => {
    recordPracticeBasis({ ...derivative, normalizedQuestion: "求二元复合函数在指定点的全微分。", questionType: "全微分", topics: ["全微分"] });
    recordPracticeBasis({ ...derivative, normalizedQuestion: "求向量场 A=(y,z,x) 的旋度。", questionType: "旋度", topics: ["旋度"] });
    recordPracticeBasis(examples[0]);
    recordPracticeBasis(derivative);
    expect(readPracticeHistory().map(({ questionType }) => questionType)).toEqual(["导数与极值", "二次函数", "旋度", "全微分"]);
    render(<PracticePage />);
    fireEvent.click(screen.getByRole("button", { name: "开始专项模拟" }));
    await screen.findAllByRole("group", { name: /^第 \d+ 题选项$/ });
    const { questions } = readLearning().sessions[0].paper;
    expect(questions.slice(0, 3).map(({ variantOf }) => variantOf)).toEqual(["history", "history", "history"]);
    expect(questions[0].question).not.toBe(derivative.normalizedQuestion);
    expect(questions.some(({ variantOf }) => variantOf === "bank")).toBe(true);
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)).toEqual({
      mode: "smart", limit: 5, history: readPracticeHistory().map(({ subject, questionType, topics }) => ({ subject, questionType, topics })),
    });
    expect(questions.every(({ choices }) => choices?.options.length === 4)).toBe(true);
  });

  it("hides retired demo attempts while retaining ordinary exam history and answers", () => {
    const legacy = { ...legacyExample(), answers: { q1: "示例作答" }, submittedAt: "2026-11-01T00:01:00Z" };
    const ordinary = { ...legacy, id: "ordinary", paper: { ...legacy.paper, title: "我的题库测验" }, answers: { q1: "正式作答" } };
    localStorage.setItem(LEARNING_KEY, JSON.stringify({ ...emptyLearning, sessions: [legacy, ordinary] }));
    useLearningStore.getState().restore();
    render(<PracticePage />);
    expect(screen.queryByText(/导入示例卷/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("历史测验"), { target: { value: ordinary.id } });
    expect(screen.getByText("正式作答")).toBeVisible();
    expect(screen.getByLabelText("历史测验")).toHaveValue(ordinary.id);
    expect(readLearning().sessions).toMatchObject([{ id: ordinary.id, answers: ordinary.answers, submittedAt: ordinary.submittedAt }]);
    expect(JSON.parse(localStorage.getItem(LEARNING_KEY)!).sessions).toHaveLength(2);
  });
});

function legacyExample() {
  const { source, paper } = demoPaper;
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
