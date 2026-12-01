"use client";

import { useEffect, useRef, useState } from "react";
import { ClipboardList, Flame } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { MathFormula, MathText } from "@/components/math-formula";
import { useMathLabStore } from "@/lib/store";
import { useLearningStore } from "@/lib/learning-store";
import { activityStreak, localDay } from "@/lib/learning";
import { readPracticeHistory } from "@/lib/practice-basis";
import { preparePractice } from "@/lib/practice-session-client";
import type { PracticeTopic } from "@/lib/practice-training";
import { PracticeTopicPicker } from "@/components/practice-topic-picker";
import { practiceQuestionText, questionSolveHref } from "@/lib/solve-links";
import { practiceOptionIds, type PracticeOptionId } from "@/lib/practice-schema";
import type { PaperSession } from "@/lib/learning-schema";


const feedbackLabels = { correct: "理解正确", partially_correct: "部分正确", incorrect: "需要巩固", uncertain: "需人工核对" };
const originLabels = { ai: "AI 生成试卷", offline: "确定性离线题库", imported: "导入题库" };

function PracticeQuestion({ question, index, session, select }: {
  question: PaperSession["paper"]["questions"][number];
  index: number;
  session: PaperSession;
  select: (option: PracticeOptionId) => void;
}) {
  const { choices } = question;
  const answer = session.answers[question.id];
  const answered = !!choices && practiceOptionIds.some((option) => option === answer);
  const pastFeedback = session.feedback[question.id];
  const fullQuestion = practiceQuestionText(question);

  return (
    <div className="space-y-3 rounded-xl border p-4">
      <h3 className="font-medium"><a href={questionSolveHref(fullQuestion)} aria-label={`第 ${index + 1} 题：${question.question}`} className="block rounded-sm text-primary underline decoration-current/35 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-ring">{index + 1}. <MathText value={question.question} /></a></h3>
      <p className="text-sm text-muted-foreground">{question.topics.join("、")} · {question.difficulty}
        {question.variantOf && (question.variantOf === "history" ? " · 答疑原题改编" : " · 试卷题库改编")}
      </p>
      <details className="text-sm">
        <summary className="cursor-pointer text-primary">查看提示</summary>
        <p className="mt-2 leading-6"><MathText value={question.hint} /></p>
      </details>
      {choices ? (
        <>
          <div role="group" aria-label={`第 ${index + 1} 题选项`} className="grid gap-2">
            {practiceOptionIds.map((option, optionIndex) => {
              const correct = answered && option === choices.correct;
              const wrong = answered && option === answer && !correct;
              return (
                <button
                  key={option}
                  type="button"
                  aria-disabled={answered || !!session.submittedAt}
                  aria-pressed={answered && option === answer}
                  onClick={() => { if (!answered && !session.submittedAt) select(option); }}
                  className="flex min-h-11 min-w-0 items-start gap-3 rounded-lg border px-3 py-2.5 text-left text-sm leading-6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-disabled:cursor-default aria-disabled:hover:bg-transparent hover:bg-muted"
                >
                  <span className={`grid size-6 shrink-0 place-items-center rounded-full border text-xs font-semibold ${correct ? "border-emerald-700 bg-emerald-700 text-white" : wrong ? "border-red-700 bg-red-700 text-white" : "text-muted-foreground"}`}>
                    {option}
                  </span>
                  <span className="min-w-0 flex-1 break-words"><MathText value={choices.options[optionIndex]} /></span>
                </button>
              );
            })}
          </div>
          <div role="status" className="text-sm">
            {answered && (answer === choices.correct
              ? <p className="text-emerald-700 dark:text-emerald-300">回答正确</p>
              : <p className="text-red-700 dark:text-red-300">回答错误，正确选项为 {choices.correct}。</p>)}
          </div>
        </>
      ) : (
        <div className="space-y-2 rounded-lg bg-muted p-3 text-sm">
          <p className="font-medium">原作答记录</p>
          <p>{answer ? <MathText value={answer} /> : "未作答"}</p>
          {pastFeedback && <p>原反馈：{feedbackLabels[pastFeedback.status]}。<MathText value={pastFeedback.explanation} /></p>}
        </div>
      )}
      {session.submittedAt && <>
        <details className="text-sm">
          <summary className="cursor-pointer">查看参考答案</summary>
          <div className="mt-3"><MathFormula value={question.answerLatex} /></div>
        </details>
        <a href={questionSolveHref(fullQuestion, true)} className="inline-block text-sm text-primary underline">分步解析与错题收藏</a>
      </>}
    </div>
  );
}

export function LearningCenter({ topicCatalog }: { topicCatalog: PracticeTopic[] }) {
  const hydrated = useMathLabStore((state) => state.hydrated);
  const mistakes = useMathLabStore((state) => state.mistakes);
  const recordAttempt = useMathLabStore((state) => state.recordUnderstandingAttempt);
  const learning = useLearningStore();
  const { data } = learning;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"smart" | "topics">("smart");
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const generation = useRef<AbortController | null>(null);
  useEffect(() => () => generation.current?.abort(), []);
  const [noMatches, setNoMatches] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const session = data.sessions.find((item) => item.id === (activeSessionId ?? learning.activeExampleId)) ?? data.sessions[0];
  const legacySession = !!session?.paper.questions.some((question) => !question.choices);
  const answeredCount = session?.paper.questions.filter((question) => question.choices
    ? practiceOptionIds.some((option) => option === session.answers[question.id])
    : !!session.answers[question.id]?.trim()).length ?? 0;
  const correctCount = session?.paper.questions.filter((question) => question.choices && question.choices.correct === session.answers[question.id]).length ?? 0;
  const learnedToday = data.activityDays.includes(localDay());

  const history = hydrated && learning.hydrated ? readPracticeHistory(mistakes) : [];
  const label = topicCatalog.find(({ id }) => id === selectedTopics[0])?.label;
  const canStart = mode === "smart" ? history.length > 0 : selectedTopics.length > 0;

  function showError(caught: unknown) { setError(caught instanceof Error ? caught.message : "操作未完成，请重试。"); }
  async function startPractice() {
    if (!canStart || generation.current) return;
    const controller = new AbortController();
    generation.current = controller;
    setError("");
    setNotice("");
    setNoMatches(false);
    setBusy(true);
    try {
      const { questions, notice } = await preparePractice(mode === "smart"
        ? { mode, history }
        : { mode, topics: selectedTopics }, controller.signal);
      if (controller.signal.aborted) return;
      setNotice(notice);
      if (!questions.length) { setNoMatches(true); return; }
      if (useLearningStore.getState().data.sessions.length >= 10 && !window.confirm("测验最多保存10份，继续将移除最早的一份及其作答记录。继续吗？")) return;
      const id = crypto.randomUUID();
      learning.createSession({
        id, createdAt: new Date().toISOString(), origin: "imported",
        source: mode === "smart" ? "智能出题" : "按知识点",
        paper: {
          title: mode === "smart" ? "智能出题 · 专项模拟"
            : (selectedTopics.length === 1 && label ? label : "知识点组合") + " · 专项模拟",
          rationale: mode === "smart" ? "优先改编过往答疑原题，并用相关试卷变式补充。" : "按所选知识点从题库匹配。",
          questions,
        },
        answers: {}, feedback: {}, submittedAt: null,
      });
      setActiveSessionId(id);
      learning.selectExample(undefined);
      toast.success("已开始专项模拟");
    } catch (caught) { if (!controller.signal.aborted) showError(caught); }
    finally {
      if (generation.current === controller) {
        generation.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }

  function selectOption(questionId: string, option: PracticeOptionId) {
    const current = useLearningStore.getState().data.sessions.find((item) => item.id === session?.id);
    if (!current || current.submittedAt || practiceOptionIds.some((id) => id === current.answers[questionId])) return;
    learning.answer(current.id, questionId, option);
    setError("");
  }

  function submitPaper() {
    const current = useLearningStore.getState().data.sessions.find((item) => item.id === session?.id);
    if (!current || current.submittedAt || legacySession) return;
    setError("");
    try {
      if (current.paper.questions.some((question) => !practiceOptionIds.some((option) => option === current.answers[question.id]))) {
        throw new Error("请先完成所有题目的回答，空白题目不会被自动判错。");
      }
      learning.submit(current.id);
      for (const question of current.paper.questions) {
        const status = question.choices?.correct === current.answers[question.id] ? "correct" : "incorrect";
        recordAttempt({ solutionId: current.id, topics: question.topics, status });
      }
      toast.success("已完成专项测验");
    } catch (caught) { showError(caught); }
  }

  if (!hydrated || !learning.hydrated) return <main className="mx-auto max-w-7xl px-4 py-8" role="status">正在读取本地学习记录…</main>;

  return <main className="mx-auto max-w-7xl px-4 py-8 lg:px-8">
    <div className="flex flex-col justify-between gap-4 sm:flex-row"><div><p className="text-sm font-medium text-primary dark:text-primary">专项模拟</p><h1 className="mt-1 text-3xl font-semibold">专项练习与测验</h1></div><div className="flex items-center gap-3 rounded-xl border bg-card p-4"><Flame className="text-amber-500" /><div><p className="font-medium">有效学习连续 {activityStreak(data.activityDays)} 天</p><p className="text-sm text-muted-foreground">{learnedToday ? "今天已完成学习任务" : "完成模拟测验后自动打卡"}</p></div></div></div>
    {error && <div role="alert" className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">{error}</div>}




    <section className="mt-6 grid gap-4 lg:grid-cols-[0.7fr_1.3fr]">
      <article className="laboratory-panel space-y-4 p-6">
        <h2 className="text-xl font-semibold">出题方式</h2>
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <legend className="sr-only">选择出题方式</legend>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
            {([["smart", "智能出题"], ["topics", "按知识点"]] as const).map(([value, title]) => (
              <label key={value} className="relative cursor-pointer">
                <input type="radio" name="practice-mode" value={value} checked={mode === value}
                  className="peer sr-only" onChange={() => {
                    setMode(value); setError(""); setNotice(""); setNoMatches(false);
                  }} />
                <span className="flex min-h-10 items-center justify-center rounded-lg px-2 text-center text-sm font-medium text-muted-foreground hover:text-foreground peer-checked:bg-background peer-checked:text-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-ring">{title}</span>
              </label>
            ))}
          </div>
          {mode === "topics" ? (
            <PracticeTopicPicker catalog={topicCatalog} selected={selectedTopics} onChange={(topics) => {
              setSelectedTopics(topics); setNoMatches(false); setError("");
            }} />
          ) : <>
            <p className="text-sm leading-6 text-muted-foreground">优先改编过往答疑原题，再匹配试卷中的相近题并改数。有需要时会把题干发送给当前 AI 服务。</p>
            {history.length ? <p className="text-sm">最近答疑 · {history[0].subject} · {history[0].questionType}</p>
              : <a href="/solve" className="text-sm text-primary underline">先完成一道智能答疑</a>}
          </>}
          <Button className="w-full" onClick={startPractice} disabled={!canStart || busy}>{busy ? "正在准备题目…" : "开始专项模拟"}</Button>
        </fieldset>
        {busy && <button type="button" className="min-h-8 text-sm text-primary underline underline-offset-4" onClick={() => {
          generation.current?.abort(); generation.current = null; setBusy(false);
        }}>取消出题</button>}
        {(notice || noMatches) && <p role="status" className="text-sm text-muted-foreground">
          {notice || (mode === "smart" ? "这次未找到可改编的题目。可以按知识点练习。" : "题库暂未找到符合所选知识点的题目。")}
        </p>}
        {data.sessions.length > 0 && <label className="block text-sm">历史测验
          <select className="mt-2 block w-full rounded-md border bg-background p-2" value={session?.id ?? ""} onChange={(event) => {
            const id = event.target.value;
            setActiveSessionId(id);
            learning.selectExample(data.sessions.find((item) => item.id === id));
          }} disabled={!!busy}>
            {data.sessions.map((item) => <option key={item.id} value={item.id}>{item.paper.title} · {item.submittedAt ? "已交卷" : "作答中"}</option>)}
          </select>
        </label>}
      </article>
      <article className="laboratory-panel p-6">
        {!session ? (
          <div className="py-16 text-center">
            <ClipboardList className="mx-auto mb-4 size-10 text-muted-foreground" />
            <p>选择出题方式后，开始四选一练习。</p>
          </div>
        ) : (
          <>
            <h2 className="text-xl font-semibold">{session.paper.title}</h2>
            <p className="mt-2 text-sm text-primary">
              {originLabels[session.origin]}{session.source ? ` · ${session.source}` : ""} · 已答 {answeredCount}/{session.paper.questions.length} 题
            </p>
            {legacySession && <p className="mt-2 text-sm text-muted-foreground">这是旧版测验的作答记录。开始新的专项模拟即可练习四选一题。</p>}
            <div className="mt-5 space-y-5">
              {session.paper.questions.map((question, index) => (
                <PracticeQuestion
                  key={`${session.id}-${question.id}`}
                  question={question}
                  index={index}
                  session={session}
                  select={(option) => selectOption(question.id, option)}
                />
              ))}
            </div>
            {session.submittedAt ? (
              <div className="mt-5 rounded-xl bg-emerald-500/[0.07] p-4">
                <p className="font-medium">已完成本次测验</p>
                {!legacySession && <p className="mt-2 text-sm">答对 {correctCount}/{session.paper.questions.length} 题</p>}
              </div>
            ) : !legacySession && (
              <Button className="mt-5 w-full" onClick={submitPaper} disabled={!!busy}>交卷并查看反馈</Button>
            )}
          </>
        )}
      </article>
    </section>
  </main>;
}
