"use client";

import { ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { gsap } from "gsap";
import { Button } from "@/components/ui/button";
import { MathText } from "@/components/math-formula";
import { localDay } from "@/lib/learning";
import { useLearningStore } from "@/lib/learning-store";
import { mistakeSolveHref } from "@/lib/solve-links";
import { useMathLabStore } from "@/lib/store";
import { buildStudyRecap, recapDemo, recapDemoDate, recentRecapRange, validRecapRange, type RecapRange, type StudyRecap } from "@/lib/study-recap";
import { downloadStudyRecapImage } from "@/lib/study-recap-image";
import { StudyActivityChart } from "./study-activity-chart";
import "./study-recap.css";

type Scene = "cover" | "calendar" | "topics" | "memory" | "keepsake";
const sceneLabels: Record<Scene, string> = { cover: "概览", calendar: "学习日历", topics: "常见知识点", memory: "一道题的回顾", keepsake: "回顾卡片" };
const dateText = (day: string) => `${day.slice(0, 4)} 年 ${Number(day.slice(5, 7))} 月 ${Number(day.slice(8, 10))} 日`;
const shortDate = (day: string) => day.replaceAll("-", ".");
type Period = { days: 30 | 90 } | { range: RecapRange };

function Trajectory() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, 640, 560);
    ctx.strokeStyle = "#77958a";
    ctx.lineWidth = 1;
    for (const angle of [0, Math.PI / 3, -Math.PI / 3]) {
      ctx.beginPath();
      ctx.ellipse(318, 280, 265, 92, angle, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = "#eaca95";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let point = 0; point <= 260; point++) {
      const t = point / 260 * 2 * Math.PI;
      const x = 318 + 231 * Math.sin(2 * t + .4);
      const y = 280 + 172 * Math.sin(3 * t);
      if (point === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      if (point % 26 === 0) {
        ctx.fillStyle = point % 52 === 0 ? "#f4deae" : "#a3ccad";
        ctx.fillRect(x - 3, y - 3, 6, 6);
      }
    }
    ctx.stroke();
  }, []);
  return <div className="study-recap-orbit" aria-hidden="true"><canvas width={640} height={560} ref={canvas} /><span className="study-recap-orbit-x">x</span><span className="study-recap-orbit-y">y</span></div>;
}

export function StudyRecapEntry() {
  return <section className="study-recap-entry" aria-label="学习回顾">
    <div><h2>学习回顾</h2><p>选一段时间，回看做过的题和留下的学习记录。</p></div>
    <div className="study-recap-entry-actions">
      <Button asChild><a href="/report?recap=mine">打开我的回顾 <ArrowUpRight aria-hidden="true" /></a></Button>
      <Button variant="outline" asChild><a href="/report?recap=demo">看示例</a></Button>
    </div>
  </section>;
}

function Keepsake({ data, demo }: { data: StudyRecap; demo: boolean }) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setStatus("");
    try { await downloadStudyRecapImage(data, demo); setStatus("已生成学习回顾图片"); }
    catch { setStatus("图片生成失败，请再试一次。"); }
    finally { setBusy(false); }
  }
  return <>
    <div className="study-recap-copy"><h2 data-focus tabIndex={-1}>把这一页留下</h2><p>把这段时间的学习记录保存成图片。</p>
      <Button onClick={save} disabled={busy}><ArrowDownToLine aria-hidden="true" />{busy ? "正在生成" : "保存回顾卡片"}</Button>
      <p className="study-recap-save-status" role="status">{status}</p>
    </div>
    <div className="study-recap-keepsake"><span>{demo ? "示例回顾" : "学习回顾"}</span><strong>{shortDate(data.range.start)} – {shortDate(data.range.end)}</strong>
      <dl><div><dt>活动日</dt><dd>{data.days.length}</dd></div><div><dt>收藏或回看的题</dt><dd>{data.related}</dd></div><div><dt>其中当前已掌握</dt><dd>{data.mastered}</dd></div></dl>
    </div>
  </>;
}

function SceneContent({ scene, data, demo, next }: { scene: Scene; data: StudyRecap; demo: boolean; next: () => void }): ReactNode {
  if (scene === "cover") return <>
    <div className="study-recap-copy study-recap-cover-copy">
      <h1 data-focus tabIndex={-1} className="max-w-5xl">学习回顾<span className="study-recap-title-period">。</span></h1>
      <p>回看这段时间做过的题，以及后来想通的地方。</p>
      <div className="study-recap-cover-actions"><Button onClick={next}>开始回顾 <ArrowRight aria-hidden="true" /></Button><a href="/report">复习概览</a></div>
    </div>
    <div className="study-recap-cover-plate"><Trajectory /><strong>{shortDate(data.range.start)}<span>— {shortDate(data.range.end)}</span></strong></div>
  </>;

  if (scene === "calendar") return <>
    <div className="study-recap-copy"><h2 data-focus tabIndex={-1}>学习日历</h2><div className="study-recap-figure">{data.days.length}<span>天</span></div>
      <p>这段时间里留下学习活动记录的天数。</p>
      {data.first && <p className="study-recap-context">{dateText(data.first.day)}，收藏了这段时间最早留存的一道错题。</p>}
      {data.revisited > 0 && <p className="study-recap-context">还回看了 {data.revisited} 道此前收藏的错题。</p>}
      {data.submitted > 0 && <p className="study-recap-context">还保留了 {data.submitted} 次专项测验交卷记录。</p>}
    </div>
    <StudyActivityChart data={data} />
  </>;

  if (scene === "topics") return <>
    <div className="study-recap-copy"><h2 data-focus tabIndex={-1}>藏在错题里的知识点</h2><p>这段时间收藏或回看的错题中，出现最多的知识点。</p></div>
    <ol className="study-recap-topic-list">{data.topics.map(({ name, count }) => <li key={name}>
      <span>{name}</span><strong>{count}<small> 道</small></strong><i aria-hidden="true" style={{ width: `${count / data.topics[0].count * 100}%` }} />
    </li>)}</ol>
  </>;

  if (scene === "memory" && data.memory) {
    const item = data.memory;
    return <>
      <div className="study-recap-copy"><h2 data-focus tabIndex={-1}>{item.mastery === "mastered" ? "这道题，后来你标记了掌握" : "记住这道题"}</h2>
        <p>{dateText(item.day)}{item.kind === "saved" ? "收藏" : "回看"} · {item.subject || "未分类"}{item.topics[0] ? ` · ${item.topics[0]}` : ""}</p>
        {item.errorReason.trim() && <blockquote>{item.errorReason}</blockquote>}
      </div>
      <div className="study-recap-problem"><BookOpen aria-hidden="true" /><h3>那时收藏的原题</h3><p><MathText value={item.question} /></p>
        {!demo && <a href={mistakeSolveHref(item.id, true)}>回看原题 <ArrowUpRight aria-hidden="true" size={16} /></a>}
      </div>
    </>;
  }

  return <Keepsake data={data} demo={demo} />;
}

export function StudyRecapView({ demo }: { demo: boolean }) {
  const mistakes = useMathLabStore((state) => state.mistakes);
  const hydrated = useMathLabStore((state) => state.hydrated);
  const learning = useLearningStore((state) => state.data);
  const learningReady = useLearningStore((state) => state.hydrated);
  const [localToday, setToday] = useState("");
  const today = demo ? recapDemoDate : localToday;
  const [period, setPeriod] = useState<Period>({ days: 30 });
  const [editingRange, setEditingRange] = useState(false);
  const [rangeError, setRangeError] = useState("");
  const [selectedScene, setSelectedScene] = useState<Scene>("cover");
  const sceneRoot = useRef<HTMLElement>(null);
  const focusOnChange = useRef(false);
  useEffect(() => setToday(localDay()), []);

  const records = useMemo(() => demo ? recapDemo : { mistakes, activityDays: learning.activityDays, sessions: learning.sessions }, [demo, mistakes, learning]);
  const range = useMemo(() => "range" in period ? period.range : today ? recentRecapRange(today, period.days) : null, [period, today]);
  const data = useMemo(() => range ? buildStudyRecap(records, range) : null, [records, range]);
  const ready = demo || (!!today && hydrated && learningReady);
  const scenes: Scene[] = ["cover", "calendar", ...(data?.topics.length ? ["topics" as const] : []), ...(data?.memory ? ["memory" as const] : []), "keepsake"];
  const active = Math.max(0, scenes.indexOf(selectedScene));
  const scene = scenes[active];

  useEffect(() => {
    const root = sceneRoot.current;
    if (!root) return;
    if (focusOnChange.current) {
      focusOnChange.current = false;
      root.querySelector<HTMLElement>("[data-focus]")?.focus({ preventScroll: true });
      if (root.getBoundingClientRect().top < 0 || root.getBoundingClientRect().top > window.innerHeight / 2) root.scrollIntoView({ block: "start" });
    }
    const motion = gsap.matchMedia();
    motion.add("(prefers-reduced-motion: no-preference)", () => {
      if (scene !== "cover") gsap.fromTo(root.querySelectorAll(".study-recap-copy, .study-recap-scene > :last-child"),
        { opacity: .7, y: 14 }, { opacity: 1, y: 0, duration: .4, stagger: .05, ease: "power3.out", clearProps: "transform,opacity" });
    });
    return () => motion.revert();
  }, [scene, range, ready]);

  function go(next: number) {
    if (next < 0 || next >= scenes.length || next === active) return;
    focusOnChange.current = true;
    setSelectedScene(scenes[next]);
  }

  function choosePeriod(next: Period) {
    setPeriod(next);
    setEditingRange(false);
    setRangeError("");
  }

  return <main className="study-recap mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-8">
    <div className="study-recap-top">
      <a href="/report"><ArrowLeft size={16} aria-hidden="true" />学习报告</a>
      {demo && <span>示例数据</span>}
    </div>
    {ready && range && <div className="study-recap-period">
      <div className="study-recap-range" role="group" aria-label="选择回顾时段">
        {([30, 90] as const).map((days) => <button key={days} type="button" aria-pressed={!editingRange && "days" in period && period.days === days}
          onClick={() => choosePeriod({ days })}>近 {days} 天</button>)}
        <button type="button" aria-pressed={editingRange || "range" in period} onClick={() => { setEditingRange(true); setRangeError(""); }}>自选日期</button>
      </div>
      <span className="study-recap-range-label" aria-live="polite">{shortDate(range.start)} – {shortDate(range.end)}</span>
      {editingRange && <form className="study-recap-range-form" noValidate onInput={() => setRangeError("")} onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const draft = { start: String(fields.get("start") ?? ""), end: String(fields.get("end") ?? "") };
        if (!validRecapRange(draft, today)) { setRangeError("请选择有效日期，开始日期须不晚于结束日期，结束日期不能晚于今天。"); return; }
        choosePeriod({ range: draft });
      }}>
        <label>开始日期<input type="date" name="start" defaultValue={range.start} max={today} /></label>
        <label>结束日期<input type="date" name="end" defaultValue={range.end} max={today} /></label>
        <Button type="submit" size="sm">应用日期</Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => { setEditingRange(false); setRangeError(""); }}>取消</Button>
        {rangeError && <p role="alert">{rangeError}</p>}
      </form>}
    </div>}
    {!ready || !data ? <section className="study-recap-empty" role="status">正在读取学习记录…</section> : !data.days.length ? (
      <section className="study-recap-empty"><h1>学习回顾</h1><p>这段时间还没有学习记录。</p><div><Button asChild><a href="/solve">开始答疑</a></Button>{!demo && <Button asChild variant="outline"><a href="/report?recap=demo">看示例回顾</a></Button>}</div></section>
    ) : <>
      <section ref={sceneRoot} className={`study-recap-scene study-recap-scene-${scene}`} key={`${data.range.start}-${data.range.end}-${scene}`} aria-label={sceneLabels[scene]} onKeyDown={(event) => {
        if (event.target !== event.currentTarget && (event.target as HTMLElement).matches("button, a, summary, select, input")) return;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); go(active + (event.key === "ArrowLeft" ? -1 : 1)); }
      }}>
        <SceneContent scene={scene} data={data} demo={demo} next={() => go(active + 1)} />
      </section>
      <nav className="study-recap-navigation" aria-label="回顾章节">
        <button type="button" aria-label="上一页" disabled={active === 0} onClick={() => go(active - 1)}><ArrowLeft size={19} aria-hidden="true" /></button>
        <div>{scenes.map((target, tab) => <button type="button" key={target} aria-current={tab === active ? "step" : undefined} onClick={() => go(tab)}>{sceneLabels[target]}</button>)}</div>
        <button type="button" aria-label="下一页" disabled={active === scenes.length - 1} onClick={() => go(active + 1)}><ArrowRight size={19} aria-hidden="true" /></button>
      </nav>
    </>}
  </main>;
}
