import { legacyUserSettingsSchema, mistakeRecordSchema, understandingAttemptSchema, userSettingsSchema, type MistakeRecord, type UnderstandingAttempt, type UserSettings } from "@/lib/math-schema";
import { z } from "zod";
import { correctMistakeSubject } from "@/lib/question-subject";
import { defaultTutorProvider, isTutorProvider, type TutorProvider } from "@/lib/tutor-providers";

export const STORAGE_KEYS = {
  mistakes: "mathlab.mistakes.v1",
  settings: "mathlab.settings.v2",
  legacySettings: "mathlab.settings.v1",
  understandingAttempts: "mathlab.understanding-attempts.v1",
  apiKey: "mathlab.deepseek-key.v1",
  tutorProvider: "mathlab.tutor-provider.v1",
  qwenWorkspace: "mathlab.qwen-workspace.v1",
} as const;

export const defaultLearnerProfile: UserSettings["learnerProfile"] = {
  version: 1,
  primarySubject: "高等数学",
  selfLevel: "intermediate",
  learningGoal: "review",
  preferredExplanation: "visual",
  tutoringStyle: "guided",
  personalizationEnabled: true,
};

export const defaultSettings: UserSettings = {
  version: 2,
  theme: "system",
  defaultMode: "visual",
  learnerProfile: defaultLearnerProfile,
};

function readJson<T>(key: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? schema.parse(JSON.parse(raw)) : fallback;
  } catch {
    window.localStorage.removeItem(key);
    return fallback;
  }
}

export function readMistakes(): MistakeRecord[] {
  return readJson(STORAGE_KEYS.mistakes, z.array(mistakeRecordSchema), []).map(correctMistakeSubject);
}

export function writeMistakes(records: MistakeRecord[]) {
  window.localStorage.setItem(STORAGE_KEYS.mistakes, JSON.stringify(records));
}

export function readSettings(): UserSettings {
  if (typeof window === "undefined") return defaultSettings;
  const currentRaw = window.localStorage.getItem(STORAGE_KEYS.settings);
  if (currentRaw) {
    try {
      const current = userSettingsSchema.safeParse(JSON.parse(currentRaw));
      if (current.success) return current.data;
    } catch {
      // Fall through to safe defaults or the version 1 migration.
    }
    window.localStorage.removeItem(STORAGE_KEYS.settings);
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.legacySettings);
    if (!raw) return defaultSettings;
    const legacy = legacyUserSettingsSchema.parse(JSON.parse(raw));
    const migrated: UserSettings = { ...defaultSettings, theme: legacy.theme, defaultMode: legacy.defaultMode };
    writeSettings(migrated);
    window.localStorage.removeItem(STORAGE_KEYS.legacySettings);
    return migrated;
  } catch {
    window.localStorage.removeItem(STORAGE_KEYS.legacySettings);
    return defaultSettings;
  }
}

export function writeSettings(settings: UserSettings) {
  window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
}

export function readUnderstandingAttempts(): UnderstandingAttempt[] {
  return readJson(STORAGE_KEYS.understandingAttempts, z.array(understandingAttemptSchema), []);
}

export function writeUnderstandingAttempts(attempts: UnderstandingAttempt[]) {
  window.localStorage.setItem(STORAGE_KEYS.understandingAttempts, JSON.stringify(attempts.slice(0, 100)));
}

export function getTutorProvider(): TutorProvider {
  if (typeof window === "undefined") return defaultTutorProvider;
  const value = window.localStorage.getItem(STORAGE_KEYS.tutorProvider);
  return isTutorProvider(value) ? value : defaultTutorProvider;
}

export function setTutorProvider(provider: TutorProvider) {
  window.localStorage.setItem(STORAGE_KEYS.tutorProvider, provider);
  window.dispatchEvent(new Event("mathlab:key-change"));
}

function apiKeyStorageKey(provider: TutorProvider) {
  return provider === "deepseek" ? STORAGE_KEYS.apiKey : `mathlab.${provider}-key.v1`;
}

export function getQwenWorkspace() {
  return typeof window === "undefined" ? "" : window.localStorage.getItem(STORAGE_KEYS.qwenWorkspace) ?? "";
}

export function setQwenWorkspace(value: string) {
  const workspace = value.trim();
  if (workspace) window.localStorage.setItem(STORAGE_KEYS.qwenWorkspace, workspace);
  else window.localStorage.removeItem(STORAGE_KEYS.qwenWorkspace);
}

export function getApiKey(provider = getTutorProvider()) {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(apiKeyStorageKey(provider)) ?? "";
}

export function setApiKey(value: string, provider = getTutorProvider()) {
  const trimmed = value.trim();
  if (trimmed) window.localStorage.setItem(apiKeyStorageKey(provider), trimmed);
  else window.localStorage.removeItem(apiKeyStorageKey(provider));
  window.dispatchEvent(new Event("mathlab:key-change"));
}
