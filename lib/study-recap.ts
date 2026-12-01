import { localDay } from "./learning";
import { mistakeTimestamp } from "./mistake-view";
import type { MistakeRecord } from "./math-schema";
import type { PaperSession } from "./learning-schema";

export type RecapMistake = Pick<MistakeRecord, "id" | "subject" | "question" | "createdAt" | "lastPracticedAt" | "topics" | "mastery" | "errorReason">;
export type RecapRecords = { mistakes: readonly RecapMistake[]; activityDays: readonly string[]; sessions: readonly Pick<PaperSession, "submittedAt">[] };
export type RecapRange = { start: string; end: string };

function savedDay(value: string | null) {
  if (!value || mistakeTimestamp(value) === null) return null;
  return /^\d{4}-\d\d-\d\d$/.test(value) ? value : localDay(new Date(value));
}

function dailyActivity(records: RecapRecords, range: RecapRange) {
  const counts = new Map<string, number>();
  function record(day: string | null, fallback = false) {
    if (!day || day < range.start || day > range.end) return;
    const current = counts.get(day) ?? 0;
    counts.set(day, fallback ? Math.max(1, current) : current + 1);
  }
  for (const { createdAt, lastPracticedAt } of records.mistakes) {
    const saved = savedDay(createdAt);
    const viewed = savedDay(lastPracticedAt);
    record(saved);
    if (viewed !== saved) record(viewed);
  }
  for (const { submittedAt } of records.sessions) record(savedDay(submittedAt));
  // Day-only activity can overlap the itemized entries. It fills a gap, without increasing a known count.
  for (const day of records.activityDays) record(savedDay(day), true);
  return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count }));
}

export function recentRecapRange(end: string, days: number): RecapRange {
  // Date-only arithmetic keeps an inclusive calendar window across DST changes.
  const date = new Date(`${end}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days + 1);
  return { start: date.toISOString().slice(0, 10), end };
}

export function validRecapRange({ start, end }: RecapRange, today: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) &&
    savedDay(start) === start && savedDay(end) === end && start <= end && end <= today;
}

export function buildStudyRecap(records: RecapRecords, range: RecapRange) {
  const includes = (day: string | null): day is string => !!day && range.start <= day && day <= range.end;
  const activity = dailyActivity(records, range);
  const days = activity.map(({ day }) => day);
  const related = records.mistakes.flatMap((mistake) => {
    const savedOn = savedDay(mistake.createdAt);
    const reviewedOn = savedDay(mistake.lastPracticedAt);
    const fresh = includes(savedOn);
    const day = fresh ? savedOn : reviewedOn;
    return includes(day) ? [{ ...mistake, day, kind: fresh ? "saved" as const : "reviewed" as const }] : [];
  }).sort((a, b) => a.day.localeCompare(b.day) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const topicCounts = new Map<string, number>();
  for (const record of related) {
    for (const topic of new Set(record.topics.map((value) => value.trim()).filter(Boolean))) {
      topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
    }
  }
  const saved = related.filter((item) => item.kind === "saved");
  const mastered = related.filter((item) => item.mastery === "mastered");
  const memory = mastered.find((item) => item.errorReason.trim()) ?? mastered[0] ?? related[0];
  return {
    range, days, activity,
    saved: saved.length, revisited: related.length - saved.length, related: related.length, mastered: mastered.length,
    submitted: records.sessions.filter(({ submittedAt }) => includes(savedDay(submittedAt))).length,
    topics: [...topicCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN")).slice(0, 3),
    memory, first: saved[0],
  };
}

export type StudyRecap = ReturnType<typeof buildStudyRecap>;

const demoTopics = ["二重积分", "导数与极值", "矩阵的秩", "条件概率"];
export const recapDemoDate = "2026-11-30";
export const recapDemo: RecapRecords = {
  activityDays: Array.from({ length: 39 }, (_, index) => recentRecapRange(recapDemoDate, 1 + index * 2).start),
  sessions: ["09-14", "10-22", "11-12", "11-18", "11-27"].map((date) => ({ submittedAt: `2026-${date}` })),
  mistakes: Array.from({ length: 24 }, (_, index): RecapMistake => ({
    id: `demo-${index}`, subject: index < 18 ? "高等数学" : index < 22 ? "线性代数" : "概率统计",
    question: index === 0 ? "用极坐标计算在第一象限单位圆域上的二重积分 $\\iint_D (x^2+y^2)\\,dx\\,dy$。" : "示例错题",
    createdAt: index < 3 ? "2026-11-12" : recentRecapRange(recapDemoDate, 2 + index * 3).start,
    lastPracticedAt: index === 0 ? "2026-11-22" : index === 14 ? "2026-11-24" : null,
    topics: [demoTopics[index % demoTopics.length]],
    mastery: index < 16 ? "mastered" : "reviewing", errorReason: index === 0 ? "换成极坐标后，我漏掉了面积元里的 r。" : "",
  })),
};
