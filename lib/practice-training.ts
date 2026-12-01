import { z } from "zod";
import { practiceBasisSchema } from "./imported-practice";
import { practiceMultipleChoiceQuestionSchema } from "./practice-schema";
import { normalizeLatex } from "./formula";

export const practiceHistoryItemSchema = practiceBasisSchema.extend({
  question: z.string().trim().min(3).max(2000).optional(),
});
export type PracticeHistoryItem = z.infer<typeof practiceHistoryItemSchema>;

export const practiceTrainingRequestSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("topics"), topics: z.array(z.string().trim().min(1).max(80)).min(1).max(300) }),
  z.object({ mode: z.literal("smart"), history: z.array(practiceBasisSchema).min(1).max(12) }),
]);

export type PracticeTopic = { id: string; label: string; count: number; chapter?: true };
export const practiceVariantSourceSchema = z.object({
  id: z.string().min(1).max(20),
  kind: z.enum(["history", "bank"]),
  question: z.string().trim().min(3).max(2000),
  topics: z.array(z.string().min(1).max(40)).min(1).max(8),
});
export type PracticeVariantSource = z.infer<typeof practiceVariantSourceSchema>;

export const practiceVariantsSchema = z.object({
  questions: practiceMultipleChoiceQuestionSchema.omit({ id: true, source: true, variantOf: true })
    .extend({ sourceId: practiceVariantSourceSchema.shape.id }).array().max(8),
});

export const practiceTextKey = (value: string) =>
  value.normalize("NFKC").toLowerCase().replace(/[\s$，。？！,:;；!?]/g, "");

export function practiceNumbers(value: string) {
  return value.normalize("NFKC").replace(/\\(?:dfrac|tfrac|frac|cdot|times|left|right)\b/g, " ")
    .match(/(?<![a-z])[-−]?\d+(?:\.\d+)?/gi)?.map((number) => number.replace("−", "-")).sort().join(",") ?? "";
}

export function validVariantStem(source: PracticeVariantSource, question: string) {
  if (practiceTextKey(source.question) === practiceTextKey(question)) return false;
  const original = practiceNumbers(source.question);
  return source.kind !== "bank" || !original || original !== practiceNumbers(question);
}

export function hasDistinctVariantChoices(options: readonly string[]) {
  const keys = options.map((option) => {
    const text = normalizeLatex(option).normalize("NFKC").replace(/\s+/g, "").replace(/−/g, "-");
    const fraction = text.match(/^(-?)\\(?:dfrac|tfrac|frac)\{(-?\d+)\}\{(-?\d+)\}$/)
      ?? text.match(/^()(-?\d+)\/(-?\d+)$/);
    if (fraction && Number(fraction[3]) !== 0) {
      return "number:" + (Number(fraction[2]) / Number(fraction[3]) * (fraction[1] ? -1 : 1));
    }
    if (/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(text)) return "number:" + Number(text);
    return text;
  });
  return new Set(keys).size === options.length;
}
