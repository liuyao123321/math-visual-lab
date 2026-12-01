import { z } from "zod";
import papers from "@/data/practice/papers.json";
import options from "@/data/practice/simulation-options.json";
import { mathFormattingError, normalizeLatex } from "./formula";
import { importedPracticeSchema } from "./imported-practice";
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

export const simulationPracticeBank = importedPracticeSchema.parse(papers).map((entry) => ({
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
