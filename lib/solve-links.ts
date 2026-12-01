import type { LibraryNode } from "./knowledge-library";
import type { EvidenceCard } from "./rag/schema";
import { practiceOptionIds, type PracticeResult } from "./practice-schema";

type PracticePrompt = Pick<PracticeResult, "question"> & {
  choices?: { options: readonly string[] };
  original?: { stem: string; format: string };
};

// Keep the draft in the fragment so opening a local question does not send its
// text to the server. The question is submitted from the solver when requested.
export function questionSolveHref(question: string, auto = false) {
  return `/solve?draft=1${auto ? "&auto=1" : ""}#${new URLSearchParams({ question })}`;
}

export function practiceQuestionText({ question, choices, original }: PracticePrompt) {
  const options = !original || original.format === "选择题" ? choices?.options : undefined;
  return [original?.stem ?? question, ...(options?.map((text, i) => `${practiceOptionIds[i]}. ${text}`) ?? [])].join("\n");
}

export function mistakeSolveHref(id: string, viewOnly = false) {
  return "/solve?mistake=" + encodeURIComponent(id) + (viewOnly ? "&view=1" : "");
}

function textbookQuestionText(title: string, excerpt: string, formulas: string[]) {
  return [`请讲解教材中的「${title}」。根据下列摘录说明解题过程，若缺少原题条件，请指出需要补充的内容。`,
    excerpt, ...formulas.map((formula) => `\\[${formula}\\]`)].join("\n");
}

export function evidenceQuestionHref(card: EvidenceCard) {
  const category = "category" in card.source ? card.source.category : undefined;
  return category === "example" || category === "exercise"
    ? questionSolveHref(textbookQuestionText(card.title, card.statement, card.formulas))
    : undefined;
}

export function libraryQuestionHref(node: LibraryNode) {
  if (node.kind === "question") return questionSolveHref(practiceQuestionText(node.question));
  if (node.kind === "pdf-question") {
    const { stem, options, sourceNote } = node.question;
    return questionSolveHref([stem, ...(options?.map((text, i) => `${practiceOptionIds[i]}. ${text}`) ?? []),
      ...(sourceNote ? [sourceNote] : [])].join("\n"));
  }
  if (node.kind === "card") return evidenceQuestionHref(node.card);
  return node.category === "example" || node.category === "exercise"
    ? questionSolveHref(textbookQuestionText(node.title, node.text, node.formulas ?? []))
    : undefined;
}
