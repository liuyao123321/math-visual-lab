import { z } from "zod";

export const practiceResultSchema = z.object({
  question: z.string().min(1).max(1200),
  hint: z.string().min(1).max(700),
  answerLatex: z.string().min(1).max(700),
  topics: z.array(z.string().min(1).max(40)).min(1).max(8),
  difficulty: z.enum(["基础", "中等", "进阶"]),
});
export type PracticeResult = z.infer<typeof practiceResultSchema>;

export const practiceOptionIds = ["A", "B", "C", "D"] as const;
export type PracticeOptionId = (typeof practiceOptionIds)[number];
const practiceOptionSchema = z.string().trim().min(1).max(240);
export const practiceChoicesSchema = z.object({
  options: z.tuple([practiceOptionSchema, practiceOptionSchema, practiceOptionSchema, practiceOptionSchema])
    .refine((options) => new Set(options.map((option) => option.normalize("NFKC").replace(/\s+/g, ""))).size === 4, "四个选项不能重复"),
  correct: z.enum(practiceOptionIds),
});

export const practicePaperQuestionSchema = practiceResultSchema.extend({
  id: z.string().min(1).max(80),
  expectedConcepts: z.array(z.string().min(1).max(100)).min(1).max(6),
  source: z.string().trim().min(1).max(400).optional(),
  subject: z.string().trim().min(1).max(80).optional(),
  variantOf: z.enum(["history", "bank"]).optional(),
  choices: practiceChoicesSchema.optional(),
});

// Stored sessions may predate multiple choice. Newly matched bank questions must have choices.
export const practiceMultipleChoiceQuestionSchema = practicePaperQuestionSchema.required({ choices: true });

export const practicePaperShape = {
  title: z.string().min(1).max(100),
  rationale: z.string().min(1).max(1000),
};

export function hasUniqueQuestionIds(paper: { questions: { id: string }[] }) {
  return new Set(paper.questions.map(({ id }) => id)).size === paper.questions.length;
}

export const paperSchema = z.object({
  ...practicePaperShape,
  questions: z.array(practicePaperQuestionSchema).min(3).max(8),
}).refine(hasUniqueQuestionIds, { path: ["questions"], message: "题目 ID 不能重复" });
export type PracticePaper = z.infer<typeof paperSchema>;

export const matchedPracticeSchema = z.object({ questions: z.array(practiceMultipleChoiceQuestionSchema).max(15) })
  .refine(hasUniqueQuestionIds, { path: ["questions"], message: "题目 ID 不能重复" });
