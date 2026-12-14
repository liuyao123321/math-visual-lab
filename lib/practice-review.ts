import type { PaperSession } from "./learning-schema";
import { practiceOptionIds } from "./practice-schema";
import { mistakeRecordSchema, solveResultSchema, type MistakeRecord } from "./math-schema";
import { inferQuestionSubject } from "./question-subject";
import { practiceQuestionText } from "./solve-links";

export type QuizQuestion = PaperSession["paper"]["questions"][number];

export function answerState(session: PaperSession, question: QuizQuestion) {
  const answer = session.answers[question.id];
  if (!question.choices) return "legacy";
  if (!practiceOptionIds.some(option => option === answer)) return "skipped";
  return answer === question.choices.correct ? "correct" : "wrong";
}

export function practiceScore(session: PaperSession) {
  const topics = new Map<string, { correct: number; total: number }>();
  let correct = 0, skipped = 0;
  const wrong: QuizQuestion[] = [];
  for (const question of session.paper.questions) {
    const state = answerState(session, question);
    if (state === "legacy") return null;
    if (state === "correct") correct++;
    if (state === "wrong") wrong.push(question);
    if (state === "skipped") skipped++;
    for (const topic of new Set(question.topics)) {
      const stat = topics.get(topic) ?? { correct: 0, total: 0 };
      stat.total++;
      if (state === "correct") stat.correct++;
      topics.set(topic, stat);
    }
  }
  const total = session.paper.questions.length;
  return { total, correct, wrong, skipped, topics, percent: Math.round(100 * correct / total) };
}

export function newPracticeMistakes(session: PaperSession, existing: MistakeRecord[]): MistakeRecord[] {
  if (!session.submittedAt) return [];
  const known = new Set(existing.map(item => item.question.trim()));
  const now = new Date().toISOString();
  return (practiceScore(session)?.wrong ?? []).flatMap(q => {
    const question = practiceQuestionText(q);
    if (known.has(question.trim())) return [];
    known.add(question.trim());
    const subject = q.subject === "线性代数" || q.subject === "高等数学" ? q.subject
      : q.subject?.startsWith("概率") ? "概率统计"
      : inferQuestionSubject(q.question + " " + q.topics.join(" ")) ?? (q.variantOf === "history" ? "其他" : "高等数学");
    const fields = { subject, questionType: "单项选择题", topics: q.topics, difficulty: q.difficulty };
    const solution = solveResultSchema.parse({
      ...fields, id: crypto.randomUUID(), normalizedQuestion: question.length > 2000 ? q.question : question,
      status: "solved", steps: [{ id: "hint", title: "解题提示", explanation: q.hint }],
      finalAnswerLatex: q.answerLatex, finalAnswerText: "正确选项 " + q.choices!.correct,
    });
    return [mistakeRecordSchema.parse({
      ...fields, id: crypto.randomUUID(), solution, question, mastery: "unreviewed", attempts: 0,
      errorReason: "", note: "专项模拟 · 我的选择 " + session.answers[q.id],
      createdAt: now, updatedAt: now, lastPracticedAt: null,
    })];
  });
}
