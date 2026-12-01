"use client";

import { create } from "zustand";
import { z } from "zod";
import { trackUsage } from "@/lib/usage-client";
import { learningDataSchema, paperAttemptSchema, type LearningData, type PaperSession, type ReviewPlan } from "@/lib/learning-schema";
import type { MaterialAnalysis, UnderstandingFeedback } from "@/lib/math-schema";
import { localDay } from "@/lib/learning";
import { resetPracticeExample } from "@/lib/practice-example";

export const LEARNING_KEY = "mathlab.learning.v1";
const EXAMPLE_PROGRESS_KEY = "mathlab.practice-example.visit.v1";
const practiceVisitSchema = z.object({ activeExampleId: z.string().nullable(), attempts: z.record(paperAttemptSchema) });
type PracticeVisit = z.infer<typeof practiceVisitSchema>;
const emptyPracticeVisit: PracticeVisit = { activeExampleId: null, attempts: {} };
export const emptyLearning: LearningData = { version: 1, plan: null, materials: [], sessions: [], activityDays: [] };

function startPracticeVisit() {
  const [navigation] = performance.getEntriesByType?.("navigation") ?? [];
  const type = (navigation as PerformanceNavigationTiming | undefined)?.type;
  // The existing site uses document links. Same-origin links and browser
  // Back/Forward continue the visit, while reload and direct entry start fresh.
  const sameOrigin = document.referrer && new URL(document.referrer).origin === window.location.origin;
  if (type === "back_forward" || (type !== "reload" && sameOrigin && !window.opener)) return;
  try { sessionStorage.removeItem(EXAMPLE_PROGRESS_KEY); } catch { /* Storage can be disabled. */ }
}

function readPracticeVisit(): PracticeVisit {
  try {
    const raw = sessionStorage.getItem(EXAMPLE_PROGRESS_KEY);
    return raw ? practiceVisitSchema.parse(JSON.parse(raw)) : emptyPracticeVisit;
  } catch { return emptyPracticeVisit; }
}

function writePracticeVisit(visit: PracticeVisit) {
  try { sessionStorage.setItem(EXAMPLE_PROGRESS_KEY, JSON.stringify(visit)); } catch { /* Storage can be full or disabled. */ }
}

export function readLearning(): LearningData {
  if (typeof window === "undefined") return emptyLearning;
  let data: LearningData;
  try {
    const raw = localStorage.getItem(LEARNING_KEY);
    if (!raw) return emptyLearning;
    data = learningDataSchema.parse(JSON.parse(raw));
  } catch { return emptyLearning; }

  const { attempts } = readPracticeVisit();
  const templates = data.sessions.map((session) => resetPracticeExample(session) ?? session);
  if (JSON.stringify(templates) !== JSON.stringify(data.sessions)) {
    // Remove old answers from long-term storage while retaining the example itself.
    try { localStorage.setItem(LEARNING_KEY, JSON.stringify({ ...data, sessions: templates })); } catch { /* The clean template still works in memory. */ }
  }
  return { ...data, sessions: templates.map((session) => Object.hasOwn(attempts, session.id) ? { ...session, ...attempts[session.id] } : session) };
}

function persist(data: LearningData, activeExampleId: string | null) {
  const validated = learningDataSchema.parse(data);
  const attempts: PracticeVisit["attempts"] = Object.create(null);
  const sessions = validated.sessions.map((session) => {
    const example = resetPracticeExample(session);
    if (!example) return session;
    const { answers, feedback, submittedAt } = session;
    attempts[session.id] = { answers, feedback, submittedAt };
    return example;
  });
  localStorage.setItem(LEARNING_KEY, JSON.stringify({ ...validated, sessions }));
  if (Object.keys(attempts).length) writePracticeVisit({ activeExampleId, attempts });
}
type State = { data: LearningData; hydrated: boolean; activeExampleId: string | null; selectExample: (session: PaperSession | undefined) => void; hydrate: () => void; restore: () => void; savePlan: (plan: ReviewPlan) => void; completeTask: (id: string, completed: boolean) => void; activity: () => void; saveMaterial: (analysis: MaterialAnalysis, name: string) => void; removeMaterial: (id: string) => void; createSession: (session: PaperSession) => void; answer: (id: string, questionId: string, text: string) => void; grade: (id: string, questionId: string, feedback: UnderstandingFeedback) => void; submit: (id: string) => void };
export const useLearningStore = create<State>((set, get) => {
  // Mutations may run before the provider effect: load the existing record first.
  const current = () => { get().hydrate(); return get().data; };
  const save = (patch: Partial<LearningData>) => { const data = { ...current(), ...patch }; persist(data, get().activeExampleId); set({ data }); };
  return {
    data: emptyLearning, hydrated: false, activeExampleId: null,
    hydrate: () => {
      if (get().hydrated) return;
      startPracticeVisit();
      get().restore();
    },
    restore: () => set({ data: readLearning(), hydrated: true, activeExampleId: readPracticeVisit().activeExampleId }),
    selectExample: (session) => {
      const activeExampleId = session && resetPracticeExample(session) ? session.id : null;
      if (activeExampleId === get().activeExampleId) return;
      writePracticeVisit({ ...readPracticeVisit(), activeExampleId });
      set({ activeExampleId });
    },
    savePlan: (plan) => save({ plan }),
    completeTask: (id, completed) => { const plan = current().plan; if (plan) { save({ plan: { ...plan, tasks: plan.tasks.map((task) => task.id === id ? { ...task, completed } : task) } }); if (completed) get().activity(); } },
    activity: () => save({ activityDays: [...new Set([localDay(), ...current().activityDays])].sort().reverse().slice(0, 366) }),
    saveMaterial: (analysis, name) => save({ materials: [{ ...analysis, name, id: crypto.randomUUID(), createdAt: new Date().toISOString() }, ...current().materials].slice(0, 20) }),
    removeMaterial: (id) => save({ materials: current().materials.filter((item) => item.id !== id) }),
    createSession: (session) => save({ sessions: [session, ...current().sessions].slice(0, 10) }),
    answer: (id, questionId, text) => save({ sessions: current().sessions.map((session) => {
      if (session.id !== id || session.submittedAt) return session;
      const feedback = { ...session.feedback }; delete feedback[questionId];
      return { ...session, answers: { ...session.answers, [questionId]: text.slice(0, 1200) }, feedback };
    }) }),
    grade: (id, questionId, feedback) => save({ sessions: current().sessions.map((session) => session.id === id ? { ...session, feedback: { ...session.feedback, [questionId]: feedback } } : session) }),
    submit: (id) => { const session = current().sessions.find((item) => item.id === id); if (!session || session.submittedAt) return; save({ sessions: current().sessions.map((item) => item.id === id ? { ...item, submittedAt: new Date().toISOString() } : item) }); get().activity(); trackUsage("practice_submitted", "/practice"); },
  };
});
