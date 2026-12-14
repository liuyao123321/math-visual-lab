import { z } from "zod";
import papers from "@/data/practice/papers.json";
import options from "@/data/practice/simulation-options.json";
import { mathFormattingError, normalizeLatex } from "./formula";
import { importedMultipleChoicePracticeSchema, importedPracticeSchema } from "./imported-practice";
import { pdfPracticeTranscriptions } from "./pdf-practice-questions";
import { practiceChoicesSchema, practiceOptionIds } from "./practice-schema";

const option = z.string().trim().min(1).max(240);
const adaptations = z.record(z.record(z.object({
  distractors: z.tuple([option, option, option]),
  correctOption: option.optional(),
  prompt: z.string().min(3).max(1000).optional(),
}).strict())).parse(options);

// Use the same four choices on repeat visits, without favoring a single answer position.
function correctPosition(paperId: string, questionId: string) {
  let hash = 0;
  for (const character of `${paperId}/${questionId}`) {
    hash = Math.imul(hash, 31) + character.charCodeAt(0);
  }
  return (hash >>> 0) % practiceOptionIds.length;
}

const builtInBank = importedPracticeSchema.parse(papers).map((entry) => ({
  ...entry,
  paper: {
    ...entry.paper,
    questions: entry.paper.questions.map((question) => {
      const adaptation = adaptations[entry.id]?.[question.id];
      if (!adaptation) {
        if (question.choices) return { ...question, choices: question.choices };
        throw new Error(`专项模拟题缺少选项：${entry.id}/${question.id}`);
      }

      const prompt = adaptation.prompt ?? question.question;
      const correct = adaptation.correctOption ?? `$${normalizeLatex(question.answerLatex)}$`;
      const position = correctPosition(entry.id, question.id);
      const options = [...adaptation.distractors];
      options.splice(position, 0, correct);
      const choices = practiceChoicesSchema.safeParse({ options, correct: practiceOptionIds[position] });
      const formulaError = [prompt, ...options].map((value) => mathFormattingError(value)).find(Boolean);
      if (!choices.success || formulaError) {
        throw new Error(`专项模拟题选项无效：${entry.id}/${question.id} · ${formulaError ?? (!choices.success ? choices.error.issues[0]?.message : "")}`);
      }
      return { ...question, question: prompt, choices: choices.data };
    }),
  },
}));

const builtInPaperIds = new Set(builtInBank.map(({ id }) => id));

const transcriptionMcqEntries = [...pdfPracticeTranscriptions.values()].flatMap(({ paperId, source, questions }) => {
  if (!source || builtInPaperIds.has(paperId)) return [];
  const items = questions.flatMap((question) => {
    if (question.format !== "选择题" || !question.options || !question.correctOption) return [];
    if (question.stem.length > 1000) return [];
    const choices = practiceChoicesSchema.safeParse({ options: question.options, correct: question.correctOption });
    if (!choices.success) return [];
    const correctText = choices.data.options[practiceOptionIds.indexOf(choices.data.correct)];
    const answerLatex = !mathFormattingError(correctText, true) ? correctText : `\\text{选项 ${choices.data.correct}}`;
    const rawHint = question.answer?.trim();
    const hint = rawHint && rawHint.length <= 500 && !mathFormattingError(rawHint)
      ? rawHint
      : `请结合「${question.topics.join("、")}」相关定义与性质逐项辨析。`;
    return [{
      id: `q${question.number}`,
      subject: source.subject,
      questionType: "选择题",
      question: question.stem,
      hint,
      answerLatex,
      topics: question.topics.slice(0, 8),
      difficulty: "中等" as const,
      expectedConcepts: question.topics.slice(0, 6),
      ...(question.pages?.length ? { sourcePages: question.pages } : {}),
      original: {
        format: "选择题" as const,
        number: question.number,
        stem: question.stem,
        ...(question.points ? { points: question.points } : {}),
      },
      choices: choices.data,
    }];
  });
  if (!items.length) return [];
  return [{
    id: paperId,
    source: `${source.title} · BYR Docs`.slice(0, 200),
    paper: {
      title: source.title.slice(0, 100),
      rationale: source.note ?? "来自 BYR Docs 历年真题已核对单选题。",
      questions: items,
    },
  }];
});

importedMultipleChoicePracticeSchema.parse(transcriptionMcqEntries);

export const simulationPracticeBank = [...builtInBank, ...transcriptionMcqEntries];
