import { z } from "zod";
import { explanationModeSchema, solveResultSchema, type ExplanationMode, type SolveResult } from "./math-schema";
import { readRecordedPracticeHistory } from "./practice-basis";
import { isRetiredSolveDemo } from "./solve-session";

const storageKey = "mathlab.solve-history.v1";
const historyLimit = 30;
const storageCharacterLimit = 1_000_000;

const snapshotSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  savedAt: z.number().int().min(0).max(8_640_000_000_000_000),
  mode: explanationModeSchema,
  solution: solveResultSchema,
});

type SolveSnapshot = z.infer<typeof snapshotSchema>;
export type SolveHistoryEntry = SolveSnapshot | {
  question: string;
  subject: string;
  solution?: undefined;
};

function readSnapshots(): SolveSnapshot[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw || raw.length > storageCharacterLimit) return [];
    const stored: unknown = JSON.parse(raw);
    if (!Array.isArray(stored)) return [];
    return stored.slice(0, historyLimit).flatMap((value) => {
      const entry = snapshotSchema.safeParse(value);
      return entry.success && entry.data.solution.status === "solved" && !isRetiredSolveDemo(entry.data.solution.id)
        ? [entry.data] : [];
    });
  } catch {
    return [];
  }
}

export function readSolveHistory(): SolveHistoryEntry[] {
  const snapshots = readSnapshots().sort((a, b) => b.savedAt - a.savedAt);
  const knownQuestions = new Set(snapshots.flatMap(({ question, solution }) => [question, solution.normalizedQuestion]));
  const oldQuestions = readRecordedPracticeHistory().flatMap(({ question, subject }) => {
    if (!question || knownQuestions.has(question)) return [];
    knownQuestions.add(question);
    return [{ question, subject }];
  });
  return [...snapshots, ...oldQuestions].slice(0, historyLimit);
}

// A late diagram must not recreate deleted history or restore private sources.
export function updateHistoryGraph(solution: SolveResult) {
  if (!solution.visualization) return;
  try {
    const history = readSnapshots();
    const entry = history.find((item) => item.solution.id === solution.id);
    if (!entry) return;
    entry.solution.visualization = solution.visualization;
    entry.solution.steps = solution.steps;
    entry.solution.limitations = solution.limitations;
    const serialized = JSON.stringify(history);
    if (serialized.length <= storageCharacterLimit) localStorage.setItem(storageKey, serialized);
  } catch { /* Keep the saved text if storage is unavailable. */ }
}

export function recordSolveHistory(question: string, solution: SolveResult, mode: ExplanationMode): boolean {
  if (solution.status !== "solved" || isRetiredSolveDemo(solution.id)) return true;
  const original = question.trim() || solution.normalizedQuestion;
  const rag = solution.rag;
  // Historical explanations keep cited public sources without archiving personal PDF excerpts or retrieval traces.
  const citedIds = new Set([...(rag?.usedKnowledgeIds ?? []), ...solution.steps.flatMap((step) => step.knowledgeIds ?? [])]);
  const cards = rag?.cards.filter((card) => !("kind" in card.source && card.source.kind === "local_pdf") && citedIds.has(card.id)) ?? [];
  const snapshot: SolveSnapshot = {
    question: original,
    savedAt: Date.now(),
    mode,
    solution: {
      ...solution,
      rag: rag && cards.length ? {
        ...rag,
        cards,
        usedKnowledgeIds: cards.filter((card) => rag.usedKnowledgeIds.includes(card.id)).map((card) => card.id),
        graphLinks: undefined,
        trace: undefined,
        textbookIds: undefined,
      } : undefined,
    },
  };

  try {
    const history = [snapshot, ...readSnapshots().filter((entry) => entry.question !== original)].slice(0, historyLimit);
    const serialized: string[] = [];
    let length = 2; // JSON array brackets.
    for (const entry of history) {
      const json = JSON.stringify(entry);
      const nextLength = length + json.length + Number(serialized.length > 0);
      if (nextLength > storageCharacterLimit) break;
      serialized.push(json);
      length = nextLength;
    }
    if (!serialized.length) return false;
    localStorage.setItem(storageKey, `[${serialized.join(",")}]`);
    return true;
  } catch {
    return false;
  }
}
