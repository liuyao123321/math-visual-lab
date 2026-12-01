import { z } from "zod";
import data from "@/data/practice/pdf-question-transcriptions.json";
import { mathFormattingError } from "./formula";
import { practicePdfId } from "./practice-archive";

const questionSchema = z.object({
  number: z.string().regex(/^(?:[一二三四五六七八九十]+(?:-[1-9][0-9]*)?|附加题)$/),
  format: z.enum(["选择题", "填空题", "解答题", "证明题"]),
  points: z.number().int().positive().max(100).optional(),
  pages: z.array(z.number().int().positive()).nonempty()
    .refine((pages) => pages.every((page, index) => index === 0 || page > pages[index - 1])),
  topics: z.array(z.string().trim().min(1).max(60)).nonempty(),
  stem: z.string().trim().min(3).max(2000),
  options: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1), z.string().min(1)]).optional(),
  sourceNote: z.string().trim().min(1).max(300).optional(),
});

const transcriptionsSchema = z.array(z.object({
  paperId: z.string().regex(/^[a-z0-9-]+$/),
  pdfSha256: z.string().regex(practicePdfId),
  questions: z.array(questionSchema).nonempty(),
})).superRefine((papers, context) => {
  const paperIds = new Set<string>();
  for (const [index, { paperId, questions }] of papers.entries()) {
    if (paperIds.has(paperId)) context.addIssue({ code: "custom", path: [index, "paperId"], message: "同一份试卷只能有一份补录记录" });
    paperIds.add(paperId);
    const numbers = new Set<string>();
    for (const [questionIndex, { number, format, stem, sourceNote, options }] of questions.entries()) {
      const path = [index, "questions", questionIndex];
      if (numbers.has(number)) context.addIssue({ code: "custom", path: [...path, "number"], message: "原卷题号重复" });
      numbers.add(number);
      if ((format === "选择题") !== Boolean(options)) {
        context.addIssue({ code: "custom", path: [...path, "options"], message: "仅原卷选择题应包含四个选项" });
      }
      const error = mathFormattingError(stem) ?? options?.map((option) => mathFormattingError(option)).find(Boolean)
        ?? (sourceNote && mathFormattingError(sourceNote));
      if (error) context.addIssue({ code: "custom", path: [...path, "stem"], message: error });
    }
  }
});

export type PdfPracticeQuestion = z.infer<typeof questionSchema>;
export const pdfPracticeTranscriptions = new Map(transcriptionsSchema.parse(data).map((paper) => [paper.paperId, paper]));

const sections = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
export function originalQuestionOrder(number: string | undefined) {
  if (number === "附加题") return 11000;
  if (!number) return Number.POSITIVE_INFINITY;
  const [section, part] = number.split("-");
  const index = sections.indexOf(section);
  return index < 0 ? Number.POSITIVE_INFINITY : (index + 1) * 1000 + Number(part ?? 0);
}

export function originalQuestionTitle(number: string) {
  if (number === "附加题") return number;
  const [section, part] = number.split("-");
  return `第${section}题${part ? `第${part}小题` : ""}`;
}
