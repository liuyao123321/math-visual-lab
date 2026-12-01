import type { StudyRecap } from "./study-recap";

const dayMs = 86_400_000;
const dayCountPerWeek = 7;
const weeksPerView = 53;
const dateKey = (value: number) => new Date(value).toISOString().slice(0, 10);

export function activityTimeline({ range, activity }: Pick<StudyRecap, "range" | "activity">, page = 0) {
  const start = Date.parse(`${range.start}T00:00:00Z`);
  const end = Date.parse(`${range.end}T00:00:00Z`);
  const monday = start - ((new Date(start).getUTCDay() + 6) % 7) * dayMs;
  const weeksInRange = Math.floor((end - monday) / (dayMs * dayCountPerWeek)) + 1;
  const pages = Math.ceil(weeksInRange / weeksPerView);
  const endWeek = weeksInRange - page * weeksPerView;
  const firstWeek = Math.max(0, endWeek - weeksPerView);
  const firstVisible = Math.max(start, monday + firstWeek * dayMs * dayCountPerWeek);
  const byDay = new Map(activity.map(({ day, count }) => [day, count]));
  let cumulative = activity.reduce((sum, { day, count }) => day < dateKey(firstVisible) ? sum + count : sum, 0);
  let priorMonth = "";
  const acrossYears = range.start.slice(0, 4) !== range.end.slice(0, 4);
  const weeks = Array.from({ length: endWeek - firstWeek }, (_, index) => {
    const base = monday + (firstWeek + index) * dayMs * dayCountPerWeek;
    const from = dateKey(Math.max(start, base));
    const to = dateKey(Math.min(end, base + 6 * dayMs));
    const month = (index === 0 ? from : to).slice(0, 7);
    const monthLabel = month !== priorMonth ? `${acrossYears ? `${month.slice(2, 4)}.` : ""}${Number(month.slice(5))}月` : "";
    priorMonth = month;
    const days = Array.from({ length: dayCountPerWeek }, (_, dayIndex) => {
      const moment = base + dayIndex * dayMs;
      if (moment < start || moment > end) return null;
      const day = dateKey(moment);
      return { day, count: byDay.get(day) ?? 0 };
    });
    const total = days.reduce((sum, day) => sum + (day?.count ?? 0), 0);
    cumulative += total;
    return { from, to, days, monthLabel, total, cumulative };
  });
  return { weeks, pages };
}
