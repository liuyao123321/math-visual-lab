import type { MistakeRecord } from "./math-schema";
import { mistakeTimestamp } from "./mistake-view";
import { practiceTextKey, type PracticeTopic } from "./practice-training";
import { dailyActivity, recentRecapRange, type RecapRecords } from "./study-recap";

type SummaryItem = Pick<MistakeRecord, "topics" | "createdAt" | "lastPracticedAt"> & { mastery: string };

export function reportSummary(mistakes: readonly SummaryItem[], hasPractice: (topic: string) => boolean = () => false) {
  const topicCounts = new Map<string, number>();
  let mastered = 0;
  for (const item of mistakes) {
    if (item.mastery === "mastered") {
      mastered++;
      continue;
    }
    for (const topic of new Set(item.topics.map(value => value.trim()).filter(Boolean))) {
      topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
    }
  }
  const weakTopics = Array.from(topicCounts, ([topic, count]) => ({ topic, count }))
    .sort((a, b) => b.count - a.count || Number(hasPractice(b.topic)) - Number(hasPractice(a.topic))
      || a.topic.localeCompare(b.topic, "zh-CN")).slice(0, 6);
  return { total: mistakes.length, mastered, masteredRate: mistakes.length ? Math.round(mastered / mistakes.length * 100) : 0, weakTopics };
}

export function studyWeek(records: RecapRecords, today: string) {
  const active = new Set(dailyActivity(records, recentRecapRange(today, 14)).map(item => item.day));
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = recentRecapRange(today, 7 - index).start;
    return { date, active: active.has(date) };
  });
  const days = week.filter(item => item.active).length;
  return { week, days, previous: active.size - days };
}

export function reviewPlan(mistakes: readonly MistakeRecord[], catalog: readonly PracticeTopic[]) {
  const matches = new Map(catalog.filter(item => item.count > 0 && practiceTextKey(item.label))
    .map(item => [practiceTextKey(item.label), item.id]));
  const summary = reportSummary(mistakes, topic => matches.has(practiceTextKey(topic)));
  const saved = (item: MistakeRecord) => mistakeTimestamp(item.lastPracticedAt) ?? mistakeTimestamp(item.createdAt) ?? Infinity;
  const pending = mistakes.filter(item => item.mastery !== "mastered").sort((a, b) =>
    a.attempts - b.attempts || saved(a) - saved(b) || a.id.localeCompare(b.id));
  const topics = summary.weakTopics.map(({ topic, count }) => {
    const id = matches.get(practiceTextKey(topic));
    return {
      topic, count,
      question: pending.find(item => item.topics.some(label => label.trim() === topic)),
      practice: id ? "/practice?topic=" + encodeURIComponent(id) : null,
    };
  });
  return { ...summary, topics, next: topics[0]?.question ?? pending[0], attempts: mistakes.reduce((n, item) => n + item.attempts, 0) };
}
