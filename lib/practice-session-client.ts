import { matchedPracticeSchema } from "./practice-schema";
import { buildCalculatedVariant } from "./practice-variants";
import { practiceTextKey, practiceVariantsSchema, type PracticeHistoryItem, type PracticeVariantSource } from "./practice-training";
import { callTutor } from "./tutor-client";

type Selection = { mode: "topics"; topics: string[] } | { mode: "smart"; history: PracticeHistoryItem[] };

async function matchQuestions(selection: Selection, signal?: AbortSignal) {
  const input = selection.mode === "topics" ? selection : {
    mode: "smart", history: selection.history.slice(0, 12).map(({ subject, questionType, topics }) => ({ subject, questionType, topics })),
  };
  const response = await fetch("/api/practice/match", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal,
  });
  if (!response.ok) throw new Error("暂时无法匹配题库，请重试。");
  return matchedPracticeSchema.parse(await response.json()).questions;
}

export async function preparePractice(selection: Selection, signal?: AbortSignal) {
  if (selection.mode === "topics") return { questions: await matchQuestions(selection, signal), notice: "" };

  const history = selection.history.filter(({ question }) => !!question).slice(0, 5);
  // The bank matcher only receives topic metadata. Question text goes to the
  // configured tutor provider on an explicit smart-practice request when needed.
  const bank = await matchQuestions(selection, signal).catch((error: unknown) => {
    if (signal?.aborted || !history.length) throw error;
    return [];
  });
  const used = new Set<string>();
  const sources: PracticeVariantSource[] = [
    ...history.map(({ question, questionType, topics }) => ({
      kind: "history" as const, question: question!,
      topics: topics.filter((topic) => topic.length <= 40).slice(0, 8),
      fallback: questionType.slice(0, 40),
    })),
    ...bank.map(({ question, topics }) => ({ kind: "bank" as const, question, topics, fallback: "数学" })),
  ].flatMap(({ kind, question, topics, fallback }, index) => {
    const key = practiceTextKey(question);
    if (used.has(key)) return [];
    used.add(key);
    return [{ id: "s" + (index + 1), kind, question, topics: topics.length ? topics : [fallback] }];
  });

  const seeds = crypto.getRandomValues(new Uint32Array(sources.length));
  const candidates = new Map(sources.flatMap((source, index) => {
    const variant = buildCalculatedVariant(source, seeds[index]);
    return variant ? [[source.id, variant] as const] : [];
  }));
  const unmatched = sources.filter(({ id }) => !candidates.has(id)).slice(0, 8);
  let notice = "";
  if (unmatched.length) {
    try {
      const result = practiceVariantsSchema.parse(await callTutor({ action: "practice-variants", sources: unmatched }, { signal }));
      for (const { sourceId, ...question } of result.questions) {
        const source = unmatched.find(({ id }) => id === sourceId);
        if (source) candidates.set(sourceId, { ...question, id: sourceId, variantOf: source.kind });
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      notice = candidates.size
        ? "AI 改编暂不可用，本次使用已重新计算的变式。"
        : (error instanceof Error ? error.message : "暂时无法生成变式。") + "也可以按知识点练习。";
    }
  }
  const selected = new Set<string>();
  const questions = sources.flatMap(({ id }) => {
    const question = candidates.get(id);
    if (!question) return [];
    const key = practiceTextKey(question.question);
    if (selected.has(key) || used.has(key)) return [];
    selected.add(key);
    return [question];
  }).slice(0, 8).map((question, index) => ({ ...question, id: "q" + (index + 1) }));
  return { questions, notice };
}
