"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { useMemo, useState, type CSSProperties, type KeyboardEvent } from "react";
import { activityTimeline } from "@/lib/study-recap-activity";
import type { StudyRecap } from "@/lib/study-recap";

const modes = [["daily", "每日"], ["weekly", "每周"], ["cumulative", "累计"]] as const;
type Mode = (typeof modes)[number][0];
const dayLabel = (day: string) => `${day.slice(0, 4)} 年 ${Number(day.slice(5, 7))} 月 ${Number(day.slice(8, 10))} 日`;
const weekLabel = (from: string, to: string) => from === to ? dayLabel(from) : `${dayLabel(from)} 至 ${dayLabel(to)}`;

export function StudyActivityChart({ data }: { data: StudyRecap }) {
  const [mode, setMode] = useState<Mode>("daily");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const { weeks, pages } = useMemo(() => activityTimeline(data, page), [data, page]);
  const isDaily = mode === "daily";
  const points = isDaily ? weeks.flatMap(({ days }) => days.map((entry) => entry && {
    label: dayLabel(entry.day), value: entry.count,
  })) : weeks.map(({ from, to, total, cumulative }) => ({ label: weekLabel(from, to), value: mode === "weekly" ? total : cumulative }));
  const latestActivity = points.findLastIndex((point) => !!point?.value);
  const anchor = selected ?? (latestActivity >= 0 ? latestActivity : points.findIndex(Boolean));
  const detail = points[hovered ?? anchor];
  const maximum = Math.max(1, ...points.map((point) => point?.value ?? 0));
  const detailLabel = mode === "cumulative" ? "累计记录" : "学习记录";

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const offsets: Record<string, number> = isDaily
      ? { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }
      : { ArrowLeft: -1, ArrowRight: 1 };
    const direction = offsets[event.key];
    if (direction === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const candidate = index + direction;
    if (!points[candidate]) return;
    event.currentTarget.closest(".study-activity-track")?.querySelector<HTMLButtonElement>(`[data-point="${candidate}"]`)?.focus();
  }

  function pointControl(index: number) {
    const point = points[index];
    if (!point) return <span key={index} className="study-activity-blank" aria-hidden="true" />;
    return <button key={index} type="button" tabIndex={index === anchor ? 0 : -1} data-point={index}
      className={isDaily ? "study-activity-day" : "study-activity-column"}
      data-level={Math.min(4, point.value)} data-selected={selected === index}
      aria-label={`${point.label}，${point.value} 条${detailLabel}`}
      onMouseEnter={() => setHovered(index)} onMouseLeave={() => setHovered(null)}
      onFocus={() => setSelected(index)} onClick={() => setSelected(index)} onKeyDown={(event) => moveFocus(event, index)}>
      {!isDaily && <i aria-hidden="true" style={{ height: `${point.value / maximum * 100}%` }} />}
    </button>;
  }

  return <section className="study-activity" aria-labelledby="study-activity-title">
    <header className="study-activity-header">
      <h3 id="study-activity-title">学习活动</h3>
      <div className="study-activity-modes" role="group" aria-label="学习活动统计方式">
        {modes.map(([value, label]) => <button key={value} type="button" aria-pressed={mode === value}
          onClick={() => { setMode(value); setSelected(null); setHovered(null); }}>{label}</button>)}
      </div>
    </header>
    <div className="study-activity-scroll" key={page}>
      <div className="study-activity-timeline" data-density={weeks.length > 25 ? "compact" : weeks.length < 8 ? "relaxed" : "regular"}>
        {isDaily && <div className="study-activity-weekdays" aria-hidden="true"><span>一</span><span>三</span><span>五</span><span>日</span></div>}
        <div className="study-activity-track" data-mode={mode} style={{ "--activity-weeks": weeks.length } as CSSProperties}
          role="group" aria-label={isDaily ? "每日活动热力图" : mode === "weekly" ? "每周活动柱状图" : "累计活动柱状图"}>
          {weeks.map(({ from, monthLabel }, index) => <div className="study-activity-week" key={from}>
            {isDaily ? Array.from({ length: 7 }, (_, day) => pointControl(index * 7 + day)) : pointControl(index)}
            {monthLabel && <span className="study-activity-month" aria-hidden="true">{monthLabel}</span>}
          </div>)}
        </div>
      </div>
    </div>
    <footer className="study-activity-footer">
      <p role="status" aria-live="polite">{detail && <><span>{detail.label}</span><strong>{detail.value} 条{detailLabel}</strong></>}</p>
      {isDaily && <div className="study-activity-scale" role="img" aria-label="格子越亮，学习记录越多"><span>少</span>{[0, 1, 2, 3, 4].map((level) => <i key={level} aria-hidden="true" data-level={level} />)}<span>多</span></div>}
    </footer>
    {pages > 1 && <div className="study-activity-pages" aria-label="学习活动分页">
      <button type="button" disabled={page + 1 === pages} onClick={() => { setPage(page + 1); setSelected(null); setHovered(null); }}><ArrowLeft size={14} aria-hidden="true" />更早</button>
      <button type="button" disabled={page === 0} onClick={() => { setPage(page - 1); setSelected(null); setHovered(null); }}>较新<ArrowRight size={14} aria-hidden="true" /></button>
    </div>}
  </section>;
}
