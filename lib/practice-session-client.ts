import { matchedPracticeSchema } from "./practice-schema";
import { buildCalculatedVariant } from "./practice-variants";
import { practiceTextKey, practiceVariantsSchema, type PracticeHistoryItem, type PracticeVariantSource } from "./practice-training";
import { callTutor } from "./tutor-client";

type Selection = { limit?: number } & ({ mode: "topics"; topics: string[] } | { mode: "smart"; history: PracticeHistoryItem[] });

async function matchQuestions(selection: Selection, signal?: AbortSignal) {
  const input = selection.mode === "topics" ? selection : {
    mode: "smart", limit: selection.limit, history: selection.history.slice(0, 12).map(({ subject, questionType, topics }) => ({ subject, questionType, topics })),
  };
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch("/api/practice/match", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal: controller.signal,
    });
    if (!response.ok) throw new Error("暂时无法匹配题库，请重试。");
    return matchedPracticeSchema.parse(await response.json()).questions;
  } catch (error) {
    if (signal?.aborted) throw error;
    if (controller.signal.aborted) throw new Error("组卷等待超时，请检查网络后重试。");
    if (error instanceof TypeError) throw new Error("无法连接题库，请检查网络后重试。");
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
  }
}

export async function preparePractice(selection: Selection, signal?: AbortSignal) {
  if (selection.mode === "topics") return { questions: await matchQuestions(selection, signal), notice: "" };

  const history = selection.history.filter(({ question }) => !!question).slice(0, selection.limit ?? 5);
  // The bank matcher only receives topic metadata. Question text goes to the
  // configured tutor provider on an explicit smart-practice request when needed.
  const bank = await matchQuestions(selection, signal).catch((error: unknown) => {
    if (signal?.aborted || !history.length) throw error;
    return [];
  });
  const used = new Set<string>();
  const subjects = new Map<string, string | undefined>();
  const sources: PracticeVariantSource[] = [
    ...history.map(({ question, questionType, topics, subject }) => ({
      subject,
      kind: "history" as const, question: question!,
      topics: topics.filter((topic) => topic.length <= 40).slice(0, 8),
      fallback: questionType.slice(0, 40),
    })),
    ...bank.map(({ question, topics, subject }) => ({ subject, kind: "bank" as const, question, topics, fallback: "数学" })),
  ].flatMap(({ kind, question, topics, fallback, subject }, index) => {
    const key = practiceTextKey(question);
    if (used.has(key)) return [];
    used.add(key);
    const id = "s" + (index + 1);
    subjects.set(id, subject);
    return [{ id, kind, question, topics: topics.length ? topics : [fallback] }];
  });

  const seeds = crypto.getRandomValues(new Uint32Array(sources.length));
  const candidates = new Map(sources.flatMap((source, index) => {
    const variant = buildCalculatedVariant(source, seeds[index]);
    return variant ? [[source.id, variant] as const] : [];
  }));
  const missing = sources.filter(({ id }) => !candidates.has(id));
  let notice = "";
  const limit = selection.limit ?? 8;
  // The model accepts at most eight sources. Prefer tutoring originals, then fill vacancies.
  const originals = missing.filter(item => item.kind === "history").length;
  const needed = Math.max(limit - candidates.size, originals);
  const planned = missing.slice(0, Math.max(0, needed));
  for (let offset = 0; offset < planned.length; offset += 8) {
    if (signal?.aborted) throw signal.reason;
    const unmatched = planned.slice(offset, offset + 8);
    try {
      const result = practiceVariantsSchema.parse(await callTutor({ action: "practice-variants", sources: unmatched }, { signal }));
      for (const { sourceId, ...question } of result.questions) {
        const source = unmatched.find(({ id }) => id === sourceId);
        if (source) candidates.set(sourceId, { ...question, id: sourceId, variantOf: source.kind });
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      notice = candidates.size
        ? "AI 改编暂不可用，本次使用已生成的变式。"
        : (error instanceof Error ? error.message : "暂时无法生成变式。") + "也可以按知识点练习。";
      break;
    }
  }
  const selected = new Set<string>();
  const questions = sources.flatMap(({ id }) => {
    const question = candidates.get(id);
    if (!question) return [];
    const key = practiceTextKey(question.question);
    if (selected.has(key) || used.has(key)) return [];
    selected.add(key);
    return [{ ...question, subject: subjects.get(id) }];
  }).slice(0, limit).map((question, index) => ({ ...question, id: "q" + (index + 1) }));
  return { questions, notice };
}
