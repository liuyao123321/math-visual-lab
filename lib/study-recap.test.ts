import { describe, expect, it } from "vitest";
import { buildStudyRecap, recentRecapRange, validRecapRange, type RecapMistake } from "./study-recap";
import { recapDemo, recapDemoDate } from "@/testdata/study-recap";
import { activityTimeline } from "./study-recap-activity";

const first: RecapMistake = { id: "first", subject: "高等数学", question: "题目", createdAt: "2026-01-02", lastPracticedAt: "2026-01-04",
  topics: ["极限", " 极限 "], mastery: "mastered", errorReason: "条件没有看全" };

describe("learning period recap", () => {
  it("includes old mistakes revisited in the window, deduplicates days and counts only in-window submissions", () => {
    const records = { mistakes: [first, { ...first, id: "old", createdAt: "2025-12-31", mastery: "reviewing" as const }],
      sessions: [{ submittedAt: "2026-01-04" }, { submittedAt: null }, { submittedAt: "2026-01-25" }],
      activityDays: ["2026-01-01", "2026-01-02", "2026-01-04", "2026-02-30"] };
    const data = buildStudyRecap(records, { start: "2026-01-01", end: "2026-01-15" });
    expect(data.days).toEqual(["2026-01-01", "2026-01-02", "2026-01-04"]);
    expect(data.activity).toEqual([{ day: "2026-01-01", count: 1 }, { day: "2026-01-02", count: 1 }, { day: "2026-01-04", count: 3 }]);
    expect(data).toMatchObject({ saved: 1, revisited: 1, related: 2, mastered: 1, submitted: 1, topics: [{ name: "极限", count: 2 }], memory: { id: "first" } });
  });

  it("keeps sparse real records separate from the example and retains their current mastery status", () => {
    const data = buildStudyRecap({ mistakes: [], sessions: [], activityDays: ["2026-11-30"] }, recentRecapRange("2026-11-30", 30));
    expect(data).toMatchObject({ days: ["2026-11-30"], saved: 0, mastered: 0, topics: [] });
    expect(data.memory).toBeUndefined();
    expect(buildStudyRecap(recapDemo, recentRecapRange(recapDemoDate, 90))).toMatchObject({ saved: 24, mastered: 16, submitted: 5, memory: { id: "demo-0" } });
  });

  it("accepts inclusive cross-year and leap-day periods and rejects reversed, invalid and future dates", () => {
    expect(recentRecapRange("2026-01-10", 30)).toEqual({ start: "2025-12-12", end: "2026-01-10" });
    expect(validRecapRange({ start: "2024-02-29", end: "2024-02-29" }, "2026-11-30")).toBe(true);
    expect(validRecapRange({ start: "2026-02-29", end: "2026-03-02" }, "2026-11-30")).toBe(false);
    expect(validRecapRange({ start: "2026-11-10", end: "2026-11-05" }, "2026-11-30")).toBe(false);
    expect(validRecapRange({ start: "2026-11-10", end: "2026-12-01" }, "2026-11-30")).toBe(false);
    const crossYear = buildStudyRecap({ mistakes: [], sessions: [], activityDays: ["2025-12-31", "2026-01-01"] }, { start: "2025-12-31", end: "2026-01-01" });
    expect(activityTimeline(crossYear).weeks[0].days).toEqual([null, null, { day: "2025-12-31", count: 1 }, { day: "2026-01-01", count: 1 }, null, null, null]);
    const leap = buildStudyRecap({ mistakes: [], sessions: [], activityDays: ["2024-02-29"] }, { start: "2024-02-29", end: "2024-02-29" });
    expect(activityTimeline(leap).weeks[0].days[3]).toEqual({ day: "2024-02-29", count: 1 });
  });

  it("keeps weekly totals and the cumulative count consistent across heatmap pages", () => {
    const data = buildStudyRecap({ mistakes: [], activityDays: ["2025-01-01", "2026-03-13", "2026-03-14"],
      sessions: [{ submittedAt: "2026-03-14" }, { submittedAt: "2026-03-14" }] }, { start: "2025-01-01", end: "2026-03-14" });
    const latest = activityTimeline(data);
    expect(latest.pages).toBe(2);
    expect(latest.weeks.at(-1)).toMatchObject({ from: "2026-03-09", to: "2026-03-14", total: 3, cumulative: 4 });
    expect(activityTimeline(data, 1).weeks.at(-1)?.cumulative).toBe(1);
  });
});
