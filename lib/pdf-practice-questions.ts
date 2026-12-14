import { z } from "zod";
import data from "@/data/practice/pdf-question-transcriptions.json";
import { mathFormattingError } from "./formula";
import { practicePdfId } from "./practice-archive";

const questionSchema = z.object({
  number: z.string().regex(/^(?:[一二三四五六七八九十]+(?:-(?:[1-9][0-9]*|[a-z]))?|附加题)$/),
  format: z.enum(["选择题", "填空题", "解答题", "证明题"]),
  points: z.number().int().positive().max(100).optional(),
  pages: z.array(z.number().int().positive()).nonempty()
    .refine((pages) => pages.every((page, index) => index === 0 || page > pages[index - 1])).optional(),
  topics: z.array(z.string().trim().min(1).max(60)).nonempty(),
  stem: z.string().trim().min(3).max(2000),
  options: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1), z.string().min(1)]).optional(),
  answer: z.string().trim().min(1).max(6000).optional(),
  correctOption: z.enum(["A", "B", "C", "D"]).optional(),
  sourceNote: z.string().trim().min(1).max(300).optional(),
});

export const practiceTranscriptionsSchema = z.array(z.object({
  paperId: z.string().regex(/^[a-z0-9-]+$/),
  pdfSha256: z.string().regex(practicePdfId).optional(),
  source: z.object({
    title: z.string().trim().min(1).max(160),
    subject: z.enum(["高等数学", "线性代数", "概率统计"]),
    url: z.string().url().refine((url) => /^https:\/\/(?:wiki\.byrdocs\.org\/exam\/[^?#]+\/?|byrdocs\.org\/files\/[a-f0-9]{32}\.pdf)$/.test(url)),
    note: z.string().trim().min(1).max(240).optional(),
  }).optional(),
  questions: z.array(questionSchema).nonempty(),
})).superRefine((papers, context) => {
  const paperIds = new Set<string>();
  for (const [index, { paperId, pdfSha256, source, questions }] of papers.entries()) {
    if (paperIds.has(paperId)) context.addIssue({ code: "custom", path: [index, "paperId"], message: "同一份试卷只能有一份补录记录" });
    paperIds.add(paperId);
    const numbers = new Set<string>();
    if (!pdfSha256 && !source) {
      context.addIssue({ code: "custom", path: [index], message: "补录必须注明原卷或维基来源" });
    }
    for (const [questionIndex, { number, format, stem, sourceNote, pages, options, answer, correctOption }] of questions.entries()) {
      const path = [index, "questions", questionIndex];
      if (numbers.has(number)) context.addIssue({ code: "custom", path: [...path, "number"], message: "原卷题号重复" });
      numbers.add(number);
      if ((!pdfSha256 && pages) || (!source && !pages)) {
        context.addIssue({ code: "custom", path: [...path, "pages"], message: "原卷页码必须对应已核对的 PDF" });
      }
      if ((options && format !== "选择题") || (format === "选择题" && !options && !(source && sourceNote)) || (correctOption && !options)) {
        context.addIssue({ code: "custom", path: [...path, "options"], message: "选择题应保留完整四个选项，缺项时须注明来源缺失" });
      }
      const error = mathFormattingError(stem) ?? options?.map((option) => mathFormattingError(option)).find(Boolean)
        ?? (sourceNote && mathFormattingError(sourceNote)) ?? (answer && mathFormattingError(answer));
      if (error) context.addIssue({ code: "custom", path: [...path, "stem"], message: error });
    }
  }
});

export type PdfPracticeQuestion = z.infer<typeof questionSchema>;
export type PracticeTranscription = z.infer<typeof practiceTranscriptionsSchema>[number];
export const pdfPracticeTranscriptions = new Map<string, PracticeTranscription>(practiceTranscriptionsSchema.parse(data).map((paper) => [paper.paperId, paper]));

const sections = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
export function originalQuestionOrder(number: string | undefined) {
  if (number === "附加题") return 11000;
  if (!number) return Number.POSITIVE_INFINITY;
  const [section, part] = number.split("-");
  const index = sections.indexOf(section);
  if (index < 0) return Number.POSITIVE_INFINITY;
  if (!part) return (index + 1) * 1000;
  if (/^[1-9][0-9]*$/.test(part)) return (index + 1) * 1000 + Number(part);
  if (/^[a-z]$/i.test(part)) return (index + 1) * 1000 + (part.toLowerCase().charCodeAt(0) - 96);
  return Number.POSITIVE_INFINITY;
}

export function originalQuestionTitle(number: string) {
  if (number === "附加题") return number;
  const [section, part] = number.split("-");
  return `第${section}题${part ? `第${part}小题` : ""}`;
}
