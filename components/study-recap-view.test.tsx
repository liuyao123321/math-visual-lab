import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useMathLabStore } from "@/lib/store";
import { emptyLearning, useLearningStore } from "@/lib/learning-store";
import { downloadStudyRecapImage } from "@/lib/study-recap-image";
import { recapDemo, recapDemoDate } from "@/testdata/study-recap";
import { mistakeFixture } from "@/testdata/mistake-view";
import samplePaper from "@/testdata/practice-demo.json";
import { importedPracticeSchema } from "@/lib/imported-practice";
import { StudyRecapView } from "./study-recap-view";

vi.mock("gsap", () => ({ gsap: { matchMedia: () => ({ add: vi.fn(), revert: vi.fn() }) } }));
vi.mock("@/lib/study-recap-image", () => ({ downloadStudyRecapImage: vi.fn(async () => undefined) }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); vi.useRealTimers(); });

function renderStoredRecap() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(recapDemoDate + "T12:00:00"));
  useMathLabStore.setState({ hydrated: true, mistakes: recapDemo.mistakes.map((item) => ({ ...mistakeFixture(item.id), ...item })) });
  const [{ paper }] = importedPracticeSchema.parse([samplePaper]);
  useLearningStore.setState({ hydrated: true, data: { ...emptyLearning, activityDays: [...recapDemo.activityDays],
    sessions: recapDemo.sessions.map(({ submittedAt }, index) => ({ id: String(index), createdAt: "2026-09-01", origin: "imported",
      paper, submittedAt, answers: {}, feedback: {} })) } });
  render(<StudyRecapView />);
}

describe("learning recap", () => {
  it("opens saved recap records, navigates to their chapters and exports a card", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    renderStoredRecap();
    expect(screen.queryByText("示例数据")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "开始回顾" }));
    expect(screen.getByRole("heading", { name: "学习日历" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("heading", { name: "学习日历" }), { key: "ArrowRight" });
    expect(screen.getByRole("heading", { name: "藏在错题里的知识点" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "一道题的回顾" }));
    expect(screen.getByText("换成极坐标后，我漏掉了面积元里的 r。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "回顾卡片" }));
    fireEvent.click(screen.getByRole("button", { name: "保存回顾卡片" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("已生成学习回顾图片"));
    expect(downloadStudyRecapImage).toHaveBeenCalledWith(expect.objectContaining({ range: { start: "2026-11-01", end: "2026-11-30" }, related: 11, mastered: 11 }));
  });

  it("recalculates each section after switching presets or applying a valid custom range", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    renderStoredRecap();
    fireEvent.click(screen.getByRole("button", { name: "近 90 天" }));
    fireEvent.click(screen.getByRole("button", { name: "回顾卡片" }));
    expect(screen.getByText("24", { selector: "dd" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "自选日期" }));
    fireEvent.change(screen.getByLabelText("开始日期"), { target: { value: "2026-11-20" } });
    fireEvent.change(screen.getByLabelText("结束日期"), { target: { value: "2026-11-19" } });
    fireEvent.click(screen.getByRole("button", { name: "应用日期" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("24", { selector: "dd" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("结束日期"), { target: { value: "2026-11-24" } });
    fireEvent.click(screen.getByRole("button", { name: "应用日期" }));
    fireEvent.click(screen.getByRole("button", { name: "回顾卡片" }));
    expect(screen.getAllByText("2026.11.20 – 2026.11.24")).toHaveLength(2);
  });

  it("shows a chronological heatmap with accessible dates, weekly counts and a cumulative view", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    renderStoredRecap();
    fireEvent.click(screen.getByRole("button", { name: "开始回顾" }));
    expect(screen.queryByText("查看数据口径")).toBeNull();
    expect(screen.getByRole("group", { name: "每日活动热力图" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "2026 年 11 月 12 日，4 条学习记录" }));
    expect(screen.getByRole("status")).toHaveTextContent("4 条学习记录");
    fireEvent.click(screen.getByRole("button", { name: "每周" }));
    expect(screen.getByRole("group", { name: "每周活动柱状图" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "累计" }));
    expect(screen.getByRole("status")).toHaveTextContent("条累计记录");
  });

  it("shows a clean empty state with a real tutoring entry", () => {
    useMathLabStore.setState({ hydrated: true, mistakes: [] });
    useLearningStore.setState({ hydrated: true, data: emptyLearning });
    render(<StudyRecapView />);
    expect(screen.getByText("这段时间还没有学习记录。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "开始答疑" })).toHaveAttribute("href", "/solve");
    expect(screen.queryByRole("link", { name: /示例/ })).not.toBeInTheDocument();
    expect(screen.queryByText("示例数据")).toBeNull();
  });
});
