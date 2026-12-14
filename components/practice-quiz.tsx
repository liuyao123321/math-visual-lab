"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { MathFormula, MathText } from "@/components/math-formula";
import { useMathLabStore } from "@/lib/store";
import { writeMistakes } from "@/lib/storage";
import { useLearningStore } from "@/lib/learning-store";
import { practiceQuestionText, questionSolveHref } from "@/lib/solve-links";
import { practiceOptionIds, type PracticeOptionId } from "@/lib/practice-schema";
import { answerState, newPracticeMistakes, practiceScore, type QuizQuestion } from "@/lib/practice-review";
import type { PaperSession } from "@/lib/learning-schema";

type Props = { session: PaperSession; retry: (questions: QuizQuestion[]) => void };
const feedbackLabels = { correct: "理解正确", partially_correct: "部分正确", incorrect: "需要巩固", uncertain: "需人工核对" };
const labels = { correct: "正确", wrong: "答错", skipped: "未答", legacy: "原作答记录" };

export function PracticeQuiz(props: Props) {
  if (props.session.submittedAt || props.session.paper.questions.some(q => !q.choices)) return <Results {...props} />;
  return <AnswerSheet session={props.session} />;
}

function AnswerSheet({ session }: Pick<Props, "session">) {
  const { questions, title } = session.paper;
  const [index, setIndex] = useState(() => Math.max(0, questions.findIndex(q => !session.answers[q.id])));
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const question = questions[index];
  const picked = session.answers[question.id];
  const answered = questions.filter(q => answerState(session, q) !== "skipped").length;
  const remaining = questions.length - answered;
  function jump(next: number) {
    setIndex(next);
    heading.current?.focus();
    heading.current?.scrollIntoView?.({ block: "nearest" });
  }
  const choose = useCallback((option: PracticeOptionId) => {
    try {
      useLearningStore.getState().answer(session.id, question.id, option);
      setError("");
    } catch { setError("作答未保存，请检查浏览器存储空间后重试。"); }
  }, [session.id, question.id]);
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.repeat ||
          (event.target instanceof Element && event.target.closest("input,select,textarea,[contenteditable],[role=dialog]"))) return;
      const option = practiceOptionIds.find(id => id === event.key.toUpperCase());
      if (option) { event.preventDefault(); choose(option); }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [choose]);

  function submit() {
    const store = useLearningStore.getState();
    const current = store.data.sessions.find(s => s.id === session.id);
    if (!current || current.submittedAt) return;
    if (!answered) { setError("请先回答至少一道题。"); return; }
    if (remaining && !window.confirm("还有 " + remaining + " 道题未答，将计入总题数，单独标为未答。确认交卷？")) return;
    try {
      store.submit(session.id);
    } catch { setError("交卷失败，请检查浏览器存储空间后重试。"); return; }
    try {
      useMathLabStore.getState().recordQuizAttempts(questions.flatMap(q => {
        const state = answerState(current, q);
        if (state !== "correct" && state !== "wrong") return [];
        return [{ solutionId: session.id, topics: q.topics, status: state === "correct" ? "correct" as const : "incorrect" as const }];
      }));
    } catch { toast.error("测验已保存，但知识点练习记录写入失败。"); }
    const page = document.querySelector<HTMLElement>(".practice-page");
    page?.focus();
    page?.scrollIntoView?.({ block: "start" });
  }
  return <>
    <div className="practice-progress">
      <h1>{title}</h1><span>已答 {answered}/{questions.length} 题</span>
      <progress max={questions.length} value={answered} aria-label="作答进度" />
    </div>
    <section className="practice-problem">
      <h2 ref={heading} tabIndex={-1} className="scroll-mt-28 focus:outline-none">第 {index + 1} 题
        <small>{question.variantOf === "history" ? "答疑原题改编" : question.variantOf === "bank" ? "试卷题库改编" : "单项选择"}</small>
      </h2>
      <div className="practice-stem"><MathText value={question.question} /></div>
      <div className="practice-choices" role="group" aria-label={"第 " + (index + 1) + " 题选项"}>
        {practiceOptionIds.map((option, i) => <button type="button" key={option}
          aria-label={option + ". " + question.choices!.options[i]} aria-pressed={picked === option} onClick={() => choose(option)}>
          <strong>{option}</strong><span className="min-w-0"><MathText value={question.choices!.options[i]} /></span>
        </button>)}
      </div>
      <div className="practice-actions">
        <Button type="button" variant="outline" disabled={!index} onClick={() => jump(index - 1)}>上一题</Button>
        <small className="hidden text-muted-foreground sm:block">A – D 选择 · 自动保存，交卷前可修改</small>
        <Button type="button" disabled={index === questions.length - 1} onClick={() => jump(index + 1)}>下一题</Button>
      </div>
    </section>
    <div className="practice-actions">
      <h2>答题卡</h2>
      <Button type="button" variant={remaining ? "outline" : "default"} onClick={submit}>交卷并查看反馈</Button>
    </div>
    <div role="group" aria-label="答题卡" className="practice-numbers">
      {questions.map((q, i) => <button type="button" key={q.id} aria-current={index === i ? "step" : undefined}
        aria-label={"第 " + (i + 1) + " 题，" + (session.answers[q.id] ? "已选 " + session.answers[q.id] : "未答")}
        data-answered={!!session.answers[q.id]} onClick={() => jump(i)}>{i + 1}{session.answers[q.id] && " ✓"}</button>)}
    </div>
    {error && <p role="alert" className="mt-3 text-destructive">{error}</p>}
  </>;
}

function Results({ session, retry }: Props) {
  const score = practiceScore(session);
  const [message, setMessage] = useState("");
  function saveWrong() {
    try {
      const { mistakes } = useMathLabStore.getState();
      const additions = newPracticeMistakes(session, mistakes);
      if (!additions.length) { setMessage("这些题已在错题集，保留原有笔记。"); return; }
      const next = [...additions, ...mistakes];
      writeMistakes(next);
      useMathLabStore.setState({ mistakes: next });
      setMessage("已加入 " + additions.length + " 道错题。");
    } catch { setMessage("未能保存，请检查浏览器存储空间。"); }
  }
  return <>
    <h1 className="mt-7 text-xl">{session.paper.title}</h1>
    {score && <>
      <div className="practice-score"><strong>{score.percent}%</strong>
        <div>正确率<p>答对 {score.correct}/{score.total} 题</p></div>
        <span>答错 {score.wrong.length} 题 · 未答 {score.skipped} 题</span>
      </div>
      <details className="practice-stats">
        <summary>各知识点正确率</summary>
        {[...score.topics].map(([name, item]) => <div key={name}>
          <span>{name}</span><span>{item.correct}/{item.total} · {Math.round(item.correct / item.total * 100)}%</span>
        </div>)}
      </details>
      {!!score.wrong.length && <div className="my-5 flex flex-wrap gap-3">
        <Button type="button" onClick={() => {
          try { retry(score.wrong); } catch { setMessage("无法新建测验，请检查浏览器存储空间。"); }
        }}>重练错题</Button>
        <Button type="button" variant="outline" onClick={saveWrong}>将错题加入错题集</Button>
        {message && <p role="status" className="w-full text-sm">{message} <a className="underline" href="/mistakes">查看错题集</a></p>}
      </div>}
    </>}
    {session.paper.questions.map((q,i) => {
      const state = answerState(session, q);
      const text = practiceQuestionText(q);
      const feedback = session.feedback[q.id];
      return <article className="practice-review" key={q.id}>
        <h2>第 {i + 1} 题 · <span data-result={state}>{labels[state]}</span></h2>
        <h3 className="practice-stem"><a href={questionSolveHref(text)} aria-label={"第 " + (i + 1) + " 题：" + q.question}><MathText value={q.question} /></a></h3>
        <p className="text-sm text-muted-foreground">{q.topics.join(" · ")} · {q.difficulty}</p>
        {q.choices ? <ul className="practice-review-options" aria-label={`第 ${i + 1} 题答案对照`}>
          {practiceOptionIds.map((id, n) => {
            const picked = session.answers[q.id] === id;
            const correct = q.choices!.correct === id;
            const result = correct ? "correct" : picked ? "wrong" : undefined;
            return <li key={id} data-result={result}>
              <strong>{id}</strong>
              <span className="min-w-0"><MathText value={q.choices!.options[n]} /></span>
              {result && <small>
                {correct ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
                {correct ? picked ? "选对了" : "正确答案" : "我的选择"}
              </small>}
            </li>;
          })}
        </ul> : <div className="my-4"><MathText value={session.answers[q.id] || "未作答"} />
          {feedback && <p>原反馈 · {feedbackLabels[feedback.status]}。<MathText value={feedback.explanation} /></p>}</div>}
        <details><summary>查看参考答案</summary>
          <p className="my-3"><MathText value={q.hint} /></p><MathFormula value={q.answerLatex} />
        </details>
        <a href={questionSolveHref(text,true)} className="mt-3 inline-block text-sm underline underline-offset-4">分步解析与错题收藏</a>
      </article>;
    })}
  </>;
}
