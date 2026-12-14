import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PracticePage from "@/app/practice/page";
import { emptyLearning, useLearningStore } from "@/lib/learning-store";
import { localDay } from "@/lib/learning";
import { useMathLabStore } from "@/lib/store";
import { matchSelectedTopics, practiceTopicCatalog } from "@/lib/simulation-matching";
import { preparePractice } from "@/lib/practice-session-client";
import { reviewPlan, studyWeek } from "@/lib/study-report";
import { mistakeFixture } from "@/testdata/mistake-view";
import { ReportView } from "./report-view";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("@/lib/practice-session-client", () => ({ preparePractice: vi.fn(async () => ({ questions: [], notice: "" })) }));

const report = <ReportView topicCatalog={practiceTopicCatalog} />;
beforeEach(() => {
  useMathLabStore.setState({ hydrated: true, mistakes: [] });
  useLearningStore.setState({ hydrated: true, data: emptyLearning });
});
afterEach(() => {
  cleanup();
  history.replaceState(null, "", "/");
  vi.clearAllMocks();
});

describe("report recommendations", () => {
  it("opens scored submissions separately from mastery and restores their review", () => {
    const questions = matchSelectedTopics(["chapter:multivariable"], 5);
    const session = { id: "test-result", createdAt: "2026-12-11", submittedAt: "2026-12-12", origin: "imported" as const,
      answers: { q1: questions[0].choices!.correct }, feedback: {}, paper: { title: "测试测验", rationale: "测试", questions } };
    useLearningStore.setState({ data: { ...emptyLearning, sessions: [session, { ...session, id: "pending", submittedAt: null }] } });
    const page = render(report);
    expect(screen.getByRole("link", { name: /正确率 20%/ })).toHaveAttribute("href", "/practice?session=test-result");
    page.unmount();
    history.replaceState(null, "", "/practice?session=test-result");
    render(<PracticePage />);
    expect(screen.getByText("答对 1/5 题")).toBeVisible();
    fireEvent.click(screen.getByText("返回出题"));
    expect(window.location.search).toBe("");
    expect(screen.getByRole("radio", { name: "按知识点" })).toBeChecked();
  });

  it("waits for hydration and shows a useful empty state without sample statistics", () => {
    useLearningStore.setState({ hydrated: false });
    const view = render(report);
    expect(screen.getByRole("status")).toHaveTextContent("正在读取");
    view.unmount();
    useLearningStore.setState({ hydrated: true });
    render(report);
    expect(screen.getByRole("link", { name: "开始答疑" })).toHaveAttribute("href", "/solve");
    expect(screen.getByRole("link", { name: "学习回顾" })).toHaveAttribute("href", "/report?recap=mine");
    expect(screen.queryByText("掌握情况")).not.toBeInTheDocument();
    expect(screen.queryByText("薄弱知识点")).not.toBeInTheDocument();
  });

  it("deduplicates tags, prioritizes unpracticed older questions and does not mutate records", () => {
    const records = [
      mistakeFixture("reviewed", { topics: ["旋度", " 旋度 ", ""], attempts: 2 }),
      mistakeFixture("recent", { topics: ["旋度"], createdAt: "2026-12-03" }),
      mistakeFixture("old", { topics: ["旋度"], createdAt: "2026-11-30" }),
      mistakeFixture("done", { topics: ["旋度"], mastery: "mastered", attempts: 4 }),
    ];
    const plan = reviewPlan(records, practiceTopicCatalog);
    expect(plan.topics).toHaveLength(1);
    expect(plan.topics[0].count).toBe(3);
    expect(plan.next?.id).toBe("old");
    expect(plan.attempts).toBe(6);
    expect(plan.masteredRate).toBe(25);
    expect(records[0].id).toBe("reviewed");
  });

  it("keeps viewing separate from redoing, and hands the exact bank topic to practice without auto-submitting", async () => {
    const item = mistakeFixture("a/b", { topics: ["旋度"], question: "计算向量场 \\(F(x,y,z)\\) 的旋度" });
    useMathLabStore.setState({ mistakes: [item] });
    const page = render(report);
    expect(page.container.querySelector(".katex")).toBeTruthy();
    expect(screen.getByRole("link", { name: /^查看原题和解析/ })).toHaveAttribute("href", "/solve?mistake=a%2Fb&view=1");
    expect(screen.getByRole("link", { name: "重练这道题" })).toHaveAttribute("href", "/solve?mistake=a%2Fb");
    const url = screen.getByRole("link", { name: "同类练习" }).getAttribute("href")!;
    expect(url).toBe("/practice?topic=" + encodeURIComponent("旋度"));
    expect(item.attempts).toBe(0);
    page.unmount();
    history.replaceState(null, "", url);
    render(<PracticePage />);
    expect(screen.getByRole("radio", { name: "按知识点" })).toBeChecked();
    expect(within(screen.getByRole("group", { name: "可选知识点" })).getAllByRole("checkbox")[0]).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "旋度" })).toBeChecked();
    expect(preparePractice).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "开始专项模拟" }));
    expect(preparePractice).toHaveBeenCalledWith({ mode: "topics", limit: 5, topics: ["旋度"] }, expect.anything());
    expect(await screen.findByText(/题库暂未找到/)).toBeVisible();
  });

  it("falls back to a real original question for unmatched topics and ignores invalid practice ids", () => {
    useMathLabStore.setState({ mistakes: [mistakeFixture("x", { topics: ["测试未收录知识点"] })] });
    const page = render(report);
    expect(screen.queryByText("同类练习")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /重练原题/ })).toHaveAttribute("href", "/solve?mistake=x");
    page.unmount();
    history.replaceState(null, "", "/practice?topic=unknown");
    render(<PracticePage />);
    expect(screen.getByRole("radio", { name: "按知识点" })).toBeChecked();
  });

  it("does not recommend mastered items and still reports activity without mistakes", () => {
    useMathLabStore.setState({ mistakes: [mistakeFixture("done", { mastery: "mastered" })] });
    const page = render(report);
    expect(screen.getByText("100%")).toBeVisible();
    expect(screen.queryByText("薄弱知识点")).not.toBeInTheDocument();
    page.unmount();
    useMathLabStore.setState({ mistakes: [] });
    useLearningStore.setState({ data: { ...emptyLearning, activityDays: [localDay()] } });
    render(report);
    expect(screen.getByText("比前 7 天多 1 天")).toBeVisible();
  });

  it("uses available practice only to break ties and never promotes a less frequent topic", () => {
    const catalog = [{ label: "重积分", id: "chapter:multiple-integrals", count: 5, chapter: true as const }];
    const item = mistakeFixture("a", { topics: ["不在题库", "重积分"] });
    expect(reviewPlan([item], catalog).topics[0]).toMatchObject({ topic: "重积分", practice: "/practice?topic=chapter%3Amultiple-integrals" });
    const other = mistakeFixture("b", { topics: ["不在题库"] });
    expect(reviewPlan([item, other], catalog).topics[0]).toMatchObject({ topic: "不在题库", practice: null });
  });

  it("resumes the first unanswered question from the current session URL", () => {
    const questions = matchSelectedTopics(["chapter:multivariable"], 5);
    useLearningStore.setState({ data: { ...emptyLearning, sessions: [{
      id: "test-resume", createdAt: "2026-12-11", submittedAt: null, origin: "imported",
      answers: { q1: "A" }, feedback: {}, paper: { title: "测试测验", rationale: "测试", questions },
    }] } });
    history.replaceState(null, "", "/practice?session=test-resume");
    render(<PracticePage />);
    expect(screen.getByRole("group", { name: "第 2 题选项" })).toBeVisible();
    fireEvent.click(screen.getByText("上一题"));
    expect(screen.getByRole("button", { name: /^A\./ })).toHaveAttribute("aria-pressed", "true");
  });

  it("compares adjacent local calendar weeks, deduplicating saves, practice and check-ins", () => {
    const week = studyWeek({
      mistakes: [mistakeFixture("m", { createdAt: "2025-12-30", lastPracticedAt: new Date(2026, 0, 1, 0, 5).toISOString() })],
      sessions: [{ submittedAt: "2026-01-01" }, { submittedAt: null }],
      activityDays: ["2025-12-21", "2025-12-20", "2026-01-01", "2026-01-03", "2026-01-04", "invalid"],
    }, "2026-01-03");
    expect(week).toMatchObject({ days: 3, previous: 1 });
    expect(week.week.filter(i => i.active).map(i => i.date)).toEqual(["2025-12-30", "2026-01-01", "2026-01-03"]);
  });
});
