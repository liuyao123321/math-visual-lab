"use client";

import { memo, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, ChevronDown, History, ListFilter, LockKeyhole, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMathLabStore } from "@/lib/store";
import { useLearningStore } from "@/lib/learning-store";
import { readPracticeHistory } from "@/lib/practice-basis";
import { preparePractice } from "@/lib/practice-session-client";
import { availableQuestions, resolvePracticeTopics, type PracticeTopic } from "@/lib/practice-training";
import { PracticeTopicPicker } from "./practice-topic-picker";
import { PracticeQuiz } from "./practice-quiz";
import type { PaperSession } from "@/lib/learning-schema";
import type { QuizQuestion } from "@/lib/practice-review";
import "./practice.css";

// A static wireframe surface. Each nearer strip masks the grid lines behind it.
const mesh = Array.from({ length: 22 }, (_, row) => {
  const curve = (depth: number) => Array.from({ length: 45 }, (_, index) => {
    const x = index / 44;
    const y = depth / 22;
    const z = 53 * Math.sin(2 * Math.PI * (x - y * .32)) * Math.sin(Math.PI * y)
      - 29 * Math.cos(3 * Math.PI * x + 1.6 * y);
    return [(300 * x + 100 * y - 20).toFixed(1), (49 + 58 * y - z).toFixed(1)].join(",");
  });
  const back = curve(row);
  const front = curve(row + 1);
  return "M" + back.join(" ") + "L" + [...front].reverse().join(" ") + "Z" +
    back.map((point, index) => "M" + point + "L" + front[index]).join("");
});

const PracticeIllustration = memo(function PracticeIllustration() {
  return <svg viewBox="-24 -16 408 206" aria-hidden="true" className="practice-surface">
    {mesh.map((path, row) => <path key={row} d={path} strokeOpacity={.32 + row * .021} />)}
  </svg>;
});

export function LearningCenter({ topicCatalog }: { topicCatalog: PracticeTopic[] }) {
  const [search, setSearch] = useState<string | null>(null);
  const hydrated = useMathLabStore(state => state.hydrated);
  const ready = useLearningStore(state => state.hydrated);
  useEffect(() => {
    useMathLabStore.getState().hydrate();
    useLearningStore.getState().hydrate();
    // These links enter through document navigation. Read the URL after mount so
    // the framework's search-parameter boundary cannot defer the entire workspace.
    const readAddress = () => setSearch(window.location.search);
    readAddress();
    window.addEventListener("popstate", readAddress);
    return () => window.removeEventListener("popstate", readAddress);
  }, []);
  if (!hydrated || !ready || search === null) return <main className="practice-page" role="status">正在读取练习记录…</main>;
  const params = new URLSearchParams(search);
  return <PracticeWorkspace key={search} catalog={topicCatalog} requested={params.getAll("topic")} sessionId={params.get("session") ?? ""} />;
}

function PracticeWorkspace({ catalog, requested, sessionId }: {
  catalog: PracticeTopic[]; requested: string[]; sessionId: string;
}) {
  const sessions = useLearningStore(state => state.data.sessions);
  const mistakes = useMathLabStore(state => state.mistakes);
  const [activeId, setActiveId] = useState(sessionId);
  const active = sessions.find(item => item.id === activeId);
  const weak = new Set(active ? [] : mistakes.filter(item => item.mastery !== "mastered").flatMap(item => item.topics));
  const history = active ? [] : readPracticeHistory().slice(0, 12).sort((a, b) =>
    Number(b.topics.some(topic => weak.has(topic))) - Number(a.topics.some(topic => weak.has(topic))));
  const resolvedInitial = resolvePracticeTopics(catalog, requested);
  const [selected, setSelected] = useState(() => resolvedInitial.map(item => item.id));
  const [choice, setMode] = useState<"smart" | "topics">();
  const mode = choice ?? (requested.length || !history.length ? "topics" : "smart");
  const [subject, setSubject] = useState(() => resolvedInitial[0]?.subject ?? "高等数学");
  const [limit, setLimit] = useState(5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const generation = useRef<AbortController | null>(null);
  useEffect(() => () => generation.current?.abort(), []);
  const pending = sessions.find(item => !item.submittedAt && item.paper.questions.every(q => q.choices));
  const subjectCatalog = active ? [] : catalog.filter(item => (item.subject ?? "高等数学") === subject);
  const matching = subjectCatalog.filter(item => selected.includes(item.id));
  const count = availableQuestions(matching);
  const smart = mode === "smart";
  const frequent = [...new Set(history.flatMap(item => item.topics))].map(label => ({
    label, count: history.filter(item => item.topics.includes(label)).length, weak: weak.has(label),
  })).sort((a,b) => Number(b.weak) - Number(a.weak) || b.count - a.count).slice(0, 6);
  const answered = pending ? pending.paper.questions.filter(q => pending.answers[q.id]).length : 0;
  const startRequirement = smart
    ? history.length ? "" : "请先完成一道智能答疑，或切换到「按知识点」。"
    : !subjectCatalog.length ? `暂无${subject}单选题，请切换科目。`
    : count ? "" : "请先勾选至少一个章节或知识点。";
  function go(id: string, message = "") {
    setActiveId(id);
    setError("");
    setNotice(message);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("session", id);
    else url.searchParams.delete("session");
    window.history.replaceState(null, "", url.pathname + url.search);
    const page = document.querySelector<HTMLElement>(".practice-page");
    page?.focus();
    page?.scrollIntoView?.({ block: "start" });
  }
  function create(title: string, source: string, rationale: string, questions: QuizQuestion[], message = "") {
    if (useLearningStore.getState().data.sessions.length >= 10 &&
      !window.confirm("测验最多保存10份，继续将移除最早的一份及其作答记录。继续吗？")) return;
    const session: PaperSession = {
      id: crypto.randomUUID(), createdAt: new Date().toISOString(), origin: "imported", source,
      paper: { title, rationale, questions }, answers: {}, feedback: {}, submittedAt: null,
    };
    useLearningStore.getState().createSession(session);
    go(session.id, message);
  }
  async function start() {
    if (generation.current) return;
    if (startRequirement) {
      setError(startRequirement);
      return;
    }
    const controller = new AbortController();
    generation.current = controller;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const result = await preparePractice(mode === "smart" ? { mode, history, limit } : { mode, topics: selected, limit }, controller.signal);
      if (controller.signal.aborted) return;
      const { questions, notice } = result;
      if (!questions.length) { setError(notice || "题库暂未找到匹配题目，请换一个知识点。"); return; }
      const title = smart ? "智能出题" : matching.length === 1 ? matching[0].label : "知识点组合";
      const shortage = questions.length < limit ? "可用题目不足 " + limit + " 道，本次共 " + questions.length + " 道。" : "";
      create(title + " · 专项模拟", smart ? "智能出题" : "按知识点",
        smart ? "优先改编过往答疑原题，并用相关试卷变式补充。" : "按所选知识点从题库匹配。", questions, shortage + notice);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "生成失败，请重试。");
    } finally {
      generation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <main className={active ? "practice-page" : "practice-page practice-setup"} tabIndex={-1}>
    <header className="practice-heading">
      {active ? <button type="button" onClick={() => go("")}><ArrowLeft size={17} />返回出题</button> : <h1>专项模拟</h1>}
      {!!sessions.length && <label className="practice-history"><History size={16} aria-hidden="true" />历史测验<ChevronDown size={14} aria-hidden="true" />
        <select aria-label="历史测验" disabled={busy} value={active?.id ?? ""} onChange={e => go(e.target.value)}>
          <option value="">新建测验</option>
          {sessions.map(s => <option key={s.id} value={s.id}>{s.paper.title} · {s.submittedAt ? "已交卷" : "作答中"} · {new Date(s.createdAt).toLocaleString("zh-CN")}</option>)}
        </select>
      </label>}
    </header>
    {notice && <p role="status" className="my-4 text-sm text-muted-foreground">{notice}</p>}
    {active ? <PracticeQuiz key={active.id} session={active} retry={questions =>
      create("错题重练", "错题重练", "重新作答上次答错的题目。", questions)} /> : <>
      {pending && <button type="button" className="practice-resume" disabled={busy} onClick={() => go(pending.id)}>
        <BookOpen size={21} aria-hidden="true" />
        <span>{pending.paper.title}</span>
        <span className="resume-progress"><progress value={answered} max={pending.paper.questions.length} aria-label="已答题数" />
          已答 {answered}/{pending.paper.questions.length} 题</span>
        <strong>继续作答<ArrowRight size={16} aria-hidden="true" /></strong>
      </button>}
      <fieldset disabled={busy} className="practice-settings" onChange={() => setError("")}>
        <legend className="sr-only">出题设置</legend>
        <div className="practice-material">
          <div className="practice-modes">
            {(["smart", "topics"] as const).map(value => <label key={value}>
              <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} />
              {value === "smart" ? <Sparkles size={17} aria-hidden="true" /> : <ListFilter size={18} aria-hidden="true" />}
              {value === "smart" ? "智能出题" : "按知识点"}
            </label>)}
          </div>
          {smart ? <div className="practice-sources">
            {history.length ? <>
              <h2>最近 {history.length} 道答疑</h2>
              <p>优先改编你问过的题目，再用试卷库中的同类题补充。</p>
              {!!frequent.length && <ul aria-label="答疑涉及的知识点">{frequent.map(item =>
                <li key={item.label}><span>{item.label}</span>{item.weak && <small>待巩固</small>}
                  <span className="topic-frequency">{item.count} 道</span>
                </li>)}</ul>}
              <p className="practice-disclosure"><LockKeyhole size={14} aria-hidden="true" />生成变式时，可能会将原题发送给已配置的模型。</p>
            </> : <>
              <h2>还没有可用的答疑记录</h2>
              <p><a href="/solve" className="underline">先完成一道智能答疑</a>，或切换到「按知识点」从试卷库练习。</p>
            </>}
          </div> : <>
            <div role="group" aria-label="练习科目" className="practice-subjects">
              {["高等数学", "线性代数", "概率统计"].map(name => <button key={name} type="button" aria-pressed={subject === name}
                onClick={() => { if (subject !== name) { setSubject(name); setSelected([]); setError(""); } }}>{name}</button>)}
            </div>
            {subjectCatalog.length > 0 ? <PracticeTopicPicker key={subject} catalog={subjectCatalog} selected={selected} change={setSelected} />
              : <p className="my-8 text-muted-foreground">试卷库暂无{subject}单选题。可以切换科目，或根据答疑记录智能出题。</p>}
          </>}
        </div>
        <div className="practice-start">
          <PracticeIllustration />
          <h2>练习题量</h2>
          <div role="group" aria-label="题量" className="practice-amount">
            {[5, 10, 15].map(n => <button type="button" aria-pressed={limit === n} key={n} onClick={() => setLimit(n)}>{n} 题</button>)}
          </div>
          <p id="practice-start-status" role="status">{busy ? "正在准备题目，请稍等。" : smart ? "题目不足时，按实际生成数量练习" :
            count ? "可练 " + count + " 题" + (count < limit ? "，本次出 " + count + " 题" : "") : subjectCatalog.length > 0 ? "请选择知识点" : "暂无可用题目"}</p>
          <Button disabled={busy} type="button" aria-describedby={error ? "practice-start-error" : "practice-start-status"} onClick={start}>
            {busy ? "正在组卷…" : "开始专项模拟"}{!busy && <ArrowRight size={17} aria-hidden="true" />}
          </Button>
          {error && <p id="practice-start-error" role="alert" className="practice-start-error">{error}</p>}
        </div>
      </fieldset>
    </>}
  </main>;
}
