"use client";

import { ArrowRight, ArrowUpRight, Check, History } from "lucide-react";
import { MathText } from "@/components/math-formula";
import { localDay } from "@/lib/learning";
import { useLearningStore } from "@/lib/learning-store";
import { practiceScore } from "@/lib/practice-review";
import type { PracticeTopic } from "@/lib/practice-training";
import { mistakeSolveHref } from "@/lib/solve-links";
import { useMathLabStore } from "@/lib/store";
import { reviewPlan, studyWeek } from "@/lib/study-report";
import "./report-view.css";

type Plan = ReturnType<typeof reviewPlan>;

function Week({ week, days, previous }: ReturnType<typeof studyWeek>) {
  const change = days - previous;
  return <section className="report-week" aria-label="近期变化">
    <h2>近 7 天的学习记录</h2>
    <p><strong>{days}</strong> 天
      <span>{change === 0 ? "与前 7 天持平" : `比前 7 天${change > 0 ? "多" : "少"} ${Math.abs(change)} 天`}</span>
    </p>
    <ol>{week.map(({ date, active }, i) => <li key={date}>
      <time dateTime={date} title={date}>{i === 6 ? "今天" : Number(date.slice(5, 7)) + "/" + Number(date.slice(8))}</time>
      <span data-active={active}>{active && <Check size={15} aria-hidden="true" />}<span className="sr-only">{active ? "有记录" : "无记录"}</span></span>
    </li>)}</ol>
    <p className="report-note">收藏或重练错题、交卷、打卡，每天只计一次。</p>
  </section>;
}

function ReadingMark() {
  return <svg className="report-book" aria-hidden="true" viewBox="0 0 280 172" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 48 Q82 27 140 57 Q198 27 260 48 L269 145 Q204 133 140 158 Q76 133 11 145Z" fill="currentColor" opacity=".12" />
    <path d="M20 42 Q82 21 140 51 Q198 21 260 42 L269 140 Q204 128 140 153 Q76 128 11 140Z" strokeWidth="1.7" />
    <path d="M32 30 Q90 18 140 49 Q190 18 248 30 L256 129 Q187 121 140 149 Q93 121 24 129Z" fill="var(--background)" strokeWidth="2"/>
    <path d="M140 49V149 M36 37Q95 26 134 53 M146 53Q185 26 244 37" />
    {[0, 1, 2, 3, 4].map(i => <path key={i} transform={`translate(0 ${i * 14})`} opacity=".45" d="M50 55 Q88 51 119 68 M161 68 Q192 51 230 55"/>)}
    <path d="M196 26L196 84L207 73L218 81L218 25Q206 24 196 26Z" fill="currentColor"/>
  </svg>;
}

function NextQuestion({ plan }: { plan: Plan }) {
  const topic = plan.topics[0];
  const item = plan.next;
  if (!item) return <section className="report-lead">
    <h2>{plan.total ? "错题已全部掌握" : "还没有待巩固错题"}</h2>
    <p className="report-copy">{plan.total ? "可以用一组专项练习检验掌握情况。" : "在智能答疑中收藏题目，或完成一次专项模拟，这里会整理薄弱知识点、掌握率与近期学习节奏。"}</p>
    <div className="report-actions">
      {!plan.total && <a className="report-primary" href="/solve">开始答疑 <ArrowRight size={17} aria-hidden="true" /></a>}
      <a className={plan.total ? "report-primary" : ""} href="/practice">专项模拟 <ArrowRight size={17} aria-hidden="true" /></a>
    </div>
  </section>;
  return <section className="report-lead">
    <p className="report-focus">优先复习{topic && <span>{topic.count} 道待巩固</span>}</p>
    <h2>{topic?.topic ?? item.subject}</h2>
    <div className="report-question"><a title="查看原题和解析" aria-label={`查看原题和解析：${item.question}`} href={mistakeSolveHref(item.id, true)}>
      <MathText value={item.question} /> <ArrowUpRight className="inline" size={15} aria-hidden="true" />
    </a></div>
    <div className="report-actions">
      <a className="report-primary" href={mistakeSolveHref(item.id)}>重练这道题 <ArrowRight size={17} aria-hidden="true" /></a>
      {topic?.practice && <a href={topic.practice}>同类练习 <ArrowUpRight size={16} aria-hidden="true" /></a>}
    </div>
  </section>;
}

function Topics({ plan }: { plan: Plan }) {
  return <section className="report-topics">
    <h2>薄弱知识点</h2>
    <p className="report-note">按未掌握的错题数排列，同一道题可涉及多个知识点。</p>
    <ol>{plan.topics.map(({ topic, count, question, practice }) => <li key={topic}>
      <div><span>{topic}</span><span className="report-bar" aria-hidden="true"><i style={{ width: count / plan.topics[0].count * 100 + "%" }} /></span></div>
      <span>{count} 道</span>
      {practice ? <a href={practice} aria-label={`专项练习：${topic}`}>专项练习 <ArrowUpRight aria-hidden="true" size={15} /></a>
        : question && <a href={mistakeSolveHref(question.id)} aria-label={`重练原题：${topic}`}>重练原题 <ArrowRight aria-hidden="true" size={15} /></a>}
    </li>)}</ol>
  </section>;
}

function Mastery({ plan }: { plan: Plan }) {
  return <section className="report-mastery">
    <h2>掌握情况</h2>
    <div className="report-rate"><span>错题掌握率</span><strong>{plan.masteredRate}%</strong></div>
    <div className="report-bar" aria-hidden="true"><i style={{ width: plan.masteredRate + "%" }} /></div>
    <dl>
      <div><dt>错题总数</dt><dd>{plan.total} 道</dd></div>
      <div><dt>已掌握</dt><dd>{plan.mastered} 道</dd></div>
      <div><dt>待巩固</dt><dd>{plan.total - plan.mastered} 道</dd></div>
      <div><dt>累计复习</dt><dd>{plan.attempts} 次</dd></div>
    </dl>
  </section>;
}

export function ReportView({ topicCatalog }: { topicCatalog: PracticeTopic[] }) {
  const mistakes = useMathLabStore(state => state.mistakes);
  const hydrated = useMathLabStore(state => state.hydrated);
  const learningReady = useLearningStore(state => state.hydrated);
  const { sessions, activityDays } = useLearningStore(state => state.data);
  if (!hydrated || !learningReady) return <main className="study-report" role="status">正在读取学习记录…</main>;

  const plan = reviewPlan(mistakes, topicCatalog);
  const week = studyWeek({ mistakes, sessions, activityDays }, localDay());
  const scores = sessions.flatMap(session => {
    const score = session.submittedAt && practiceScore(session);
    return score ? [{ session, score }] : [];
  }).sort((a,b) => Date.parse(b.session.submittedAt!) - Date.parse(a.session.submittedAt!)).slice(0, 3);
  const empty = !scores.length && !plan.total && !week.days && !week.previous;
  return <main className="study-report">
    <header className="report-heading">
      <h1>学习报告</h1>
      <div>
        {plan.total > 0 && <a href="/mistakes">管理错题</a>}
        <a href="/report?recap=mine"><History size={16} aria-hidden="true" />学习回顾</a>
      </div>
    </header>
    <div className="report-spread" data-empty={empty}>
      <NextQuestion plan={plan} />
      {empty ? <ReadingMark /> : <Week {...week} />}
    </div>
    {plan.total > 0 && <div className="report-details">
      {plan.topics.length > 0 && <Topics plan={plan} />}
      <Mastery plan={plan} />
    </div>}
    {!!scores.length && <section className="mt-8 border-t pt-6" aria-label="最近测验">
      <h2 className="mb-3 text-xl">最近测验</h2>
      {scores.map(({session, score}) => <a key={session.id} href={"/practice?session=" + encodeURIComponent(session.id)}
        className="flex flex-wrap items-center justify-between gap-2 border-b py-4 text-sm hover:underline">
        <span>{session.paper.title} · {new Date(session.submittedAt!).toLocaleDateString("zh-CN")}</span>
        <span className="tabular-nums">答对 {score.correct}/{score.total} 题 · 正确率 {score.percent}% ↗</span>
      </a>)}
    </section>}
    {plan.next && <footer><a href="/practice">进入专项模拟 <ArrowRight size={16} aria-hidden="true" /></a></footer>}
  </main>;
}
