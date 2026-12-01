import papers from "@/data/practice/papers.json";
import type { PaperSession } from "@/lib/learning-schema";
import { practiceMultipleChoiceQuestionSchema } from "@/lib/practice-schema";

const example = papers.find(({ id }) => id === "calculus-intake-demo");
const exampleQuestions = practiceMultipleChoiceQuestionSchema.array().parse(example?.paper.questions ?? []);
const previousThirdQuestion = "函数 $f(x)=x^3$ 在 $x=0$ 处的导数为零。判断该点是否为局部极值点，并说明理由。";

export function resetPracticeExample(session: PaperSession): PaperSession | undefined {
  if (!example || session.origin !== "imported"
    || session.paper.title !== example.paper.title
    || (session.source && session.source !== example.source)
    || session.paper.questions.length !== exampleQuestions.length) return;

  // Match by the known example stems before copying choices. IDs are local
  // to each saved paper and can also be used by unrelated imported questions.
  const matchedIds = new Set<string>();
  const questions = session.paper.questions.map((question) => {
    const current = exampleQuestions.find((candidate) => candidate.answerLatex === question.answerLatex
      && (candidate.question === question.question || (candidate.id === "q3" && question.question === previousThirdQuestion)));
    if (!current) return question;
    matchedIds.add(current.id);
    return { ...question, question: current.question, choices: current.choices };
  });
  if (matchedIds.size !== exampleQuestions.length) return;
  return { ...session, paper: { ...session.paper, questions }, answers: {}, feedback: {}, submittedAt: null };
}
