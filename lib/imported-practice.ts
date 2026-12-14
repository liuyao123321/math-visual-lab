import { z } from "zod";
import { mathFormattingError } from "./formula";
import { hasUniqueQuestionIds, practiceMultipleChoiceQuestionSchema, practicePaperQuestionSchema, practicePaperShape } from "./practice-schema";

const label = z.string().trim().min(1).max(60);
export const practiceBasisSchema = z.object({
  subject: label, questionType: label, topics: z.array(label).max(20),
});
export type PracticeBasis = z.infer<typeof practiceBasisSchema>;

const bankQuestionSchema = practicePaperQuestionSchema.extend({
  subject: label,
  questionType: label,
  sourcePages: z.array(z.number().int().positive()).min(1).max(30).optional(),
  original: z.object({
    format: z.enum(["选择题", "填空题", "解答题", "证明题"]),
    number: z.string().trim().min(1).max(40),
    stem: z.string().trim().min(3).max(1200),
    points: z.number().int().positive().max(100).optional(),
  }).optional(),
});

export const importedPracticeSchema = z.array(z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/),
  source: z.string().trim().min(1).max(200),
  paper: z.object({ ...practicePaperShape, questions: z.array(bankQuestionSchema).min(1).max(500) })
    .refine(hasUniqueQuestionIds, { path: ["questions"], message: "同一份试卷的题号不能重复" }),
})).superRefine((entries, context) => {
  const ids = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    if (ids.has(entry.id)) context.addIssue({ code: "custom", path: [index, "id"], message: "试卷 ID 不能重复" });
    ids.add(entry.id);
    for (const [questionIndex, question] of entry.paper.questions.entries()) {
      const originalError = question.original && mathFormattingError(question.original.stem);
      if (originalError) {
        context.addIssue({ code: "custom", path: [index, "paper", "questions", questionIndex, "original", "stem"], message: originalError });
      }
      const error = mathFormattingError(question.question) ?? mathFormattingError(question.hint) ?? mathFormattingError(question.answerLatex, true)
        ?? question.choices?.options.map((option) => mathFormattingError(option)).find(Boolean);
      if (question.question.trim().length < 3 || question.question.length > 1000 || !question.hint.trim() || question.hint.length > 500 || !question.answerLatex.trim() || error) {
        context.addIssue({ code: "custom", path: [index, "paper", "questions", questionIndex], message: error ?? "请检查题干、提示和参考答案的长度及内容" });
      }
    }
  }
});

export type ImportedPractice = z.infer<typeof importedPracticeSchema>[number];

export const importedMultipleChoicePracticeSchema = importedPracticeSchema.superRefine((entries, context) => {
  for (const [index, entry] of entries.entries()) {
    for (const [questionIndex, question] of entry.paper.questions.entries()) {
      if (!question.choices) {
        context.addIssue({ code: "custom", path: [index, "paper", "questions", questionIndex, "choices"], message: "专项模拟题必须包含四个选项和一个正确选项" });
      }
    }
  }
});

const normalize = (label: string) => label.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
const broadTopics = new Set(["数学", "计算", "证明", "高等数学", "线性代数", "概率统计", "其他"]);

export function practiceQuestionFromBank(
  question: ImportedPractice["paper"]["questions"][number], choices: NonNullable<typeof question.choices>, source: string, id: string,
): z.infer<typeof practiceMultipleChoiceQuestionSchema> {
  const { question: text, hint, answerLatex, topics, difficulty, expectedConcepts, sourcePages } = question;
  const sourceLabel = [source, question.source, sourcePages && "PDF 第 " + sourcePages.join("、") + " 页"].filter(Boolean).join(" · ");
  return { id, subject: question.subject, question: text, hint, answerLatex, topics, difficulty, expectedConcepts, choices, source: sourceLabel.slice(0, 400) };
}

export function matchPractice(basis: PracticeBasis, entries: readonly ImportedPractice[], limit = 8) {
  const subject = normalize(basis.subject);
  const type = normalize(basis.questionType);
  const topics = new Set(basis.topics.map(normalize).filter((topic) => !broadTopics.has(topic)));
  const candidates = entries.flatMap(({ source, paper }) => paper.questions.flatMap((question) => {
    const { choices } = question;
    if (!choices || normalize(question.subject) !== subject) return [];
    const sameType = normalize(question.questionType) === type;
    const overlap = new Set(question.topics.map(normalize).filter((topic) => topics.has(topic))).size;
    if (!sameType && !overlap) return [];
    return [{ source, question, choices, sameType, overlap }];
  }));
  candidates.sort((a, b) => Number(b.sameType) - Number(a.sameType) || b.overlap - a.overlap);
  const seen = new Set<string>();
  const matched: z.infer<typeof practiceMultipleChoiceQuestionSchema>[] = [];
  for (const { source, question, choices } of candidates) {
    const key = normalize(question.question);
    if (seen.has(key)) continue;
    seen.add(key);
    matched.push(practiceQuestionFromBank(question, choices, source, "q" + (matched.length + 1)));
    if (matched.length === limit) break;
  }
  return matched;
}
