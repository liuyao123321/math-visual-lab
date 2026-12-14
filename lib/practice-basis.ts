import { type PracticeBasis } from "./imported-practice";
import { practiceHistoryItemSchema, practiceTextKey, type PracticeHistoryItem } from "./practice-training";
import { readSolveSession } from "./solve-session";

const key = "mathlab.practice-basis.v1";
const historyKey = "mathlab.practice-history.v1";
const historyLimit = 30;

function historyItems(value: unknown): PracticeHistoryItem[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, historyLimit).flatMap((item) => {
    const result = practiceHistoryItemSchema.safeParse(item);
    return result.success ? [result.data] : [];
  });
}

export function readRecordedPracticeHistory() {
  try { return historyItems(JSON.parse(localStorage.getItem(historyKey) ?? "null")); }
  catch { return []; }
}

function withoutDuplicates(items: PracticeHistoryItem[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const id = item.question ? practiceTextKey(item.question) : [item.subject, item.questionType, ...item.topics].join("/");
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function recordPracticeBasis(solution: PracticeBasis & { status: string; normalizedQuestion?: string }) {
  if (solution.status !== "solved") return;
  const result = practiceHistoryItemSchema.safeParse({ ...solution, question: solution.normalizedQuestion });
  if (!result.success) return;
  try {
    localStorage.setItem(historyKey, JSON.stringify(withoutDuplicates([result.data, ...readRecordedPracticeHistory()]).slice(0, historyLimit)));
  } catch { /* The current tab can still use the solve snapshot. */ }
}

export function readPracticeHistory(savedQuestions: readonly unknown[] = []): PracticeHistoryItem[] {
  const history = readRecordedPracticeHistory();
  const snapshot = readSolveSession();
  const current = snapshot?.resultReady && snapshot.solution?.status === "solved"
    ? { ...snapshot.solution, question: snapshot.solution.normalizedQuestion }
    : null;
  const legacy = [];
  try {
    if (!history.length) legacy.push(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch { /* Other records can still be used. */ }
  return withoutDuplicates([...history, ...historyItems([current, ...legacy, ...savedQuestions])]).slice(0, historyLimit);
}
