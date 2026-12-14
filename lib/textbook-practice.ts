import links from "@/data/practice/textbook-question-links.json";
import { paperDocuments } from "./knowledge-library";
import { publicPracticeArchives } from "./public-practice-archives";
import { practicePdfUrl } from "./practice-archive";
import { libraryQuestionHref } from "./solve-links";
import type { LinkedTextbookConcept } from "./textbook-concepts";

export type TextbookPracticeQuestion = {
  key: string;
  paperTitle: string;
  questionTitle: string;
  format: string;
  rationale: string;
  solveHref: string;
  pdfHref?: string;
};

function buildPracticeIndex() {
  const papers = new Map(paperDocuments([], publicPracticeArchives).map((paper) => [paper.id, paper]));
  const byConcept = new Map<string, TextbookPracticeQuestion[]>();
  const sharedByConcept = new Map<string, TextbookPracticeQuestion[]>();
  const byCard = new Map<string, TextbookPracticeQuestion[]>();
  for (const { paperId, kind, questionId, rationale, conceptIds, cardIds } of links) {
    const paper = papers.get(paperId);
    const question = paper?.nodes.find(({ id, kind: nodeKind }) => nodeKind === kind &&
      id === (kind === "pdf-question" ? `pdf-question:${questionId}` : questionId));
    if (!paper || !question || (question.kind !== "question" && question.kind !== "pdf-question")) continue;

    // Require an original stem or a transcription linked by hash and page count to its archival PDF.
    const format = question.kind === "pdf-question" ? question.question.format : question.question.original?.format;
    const solveHref = libraryQuestionHref(question);
    if (!format || !solveHref || (question.kind === "pdf-question" && !question.pdfUrl)) continue;

    const file = paper.archive?.files[0];
    const result = {
      key: `${paperId}:${kind}:${questionId}`,
      paperTitle: paper.archive?.title ?? paper.title,
      questionTitle: question.title,
      format,
      rationale,
      solveHref,
      pdfHref: question.kind === "pdf-question" ? question.pdfUrl : file && practicePdfUrl(file.id),
    };
    // A checked list of cards limits where this question appears in the card graph.
    for (const [index, ids] of [[byConcept, conceptIds], [byCard, cardIds],
      [sharedByConcept, cardIds?.length ? undefined : conceptIds]] as const) {
      for (const id of ids ?? []) {
        const items = index.get(id);
        if (items) items.push(result);
        else index.set(id, [result]);
      }
    }
  }
  return { byConcept, sharedByConcept, byCard };
}

let practiceIndex: ReturnType<typeof buildPracticeIndex> | undefined;

export function textbookPracticeForConcept(id: string): readonly TextbookPracticeQuestion[] {
  practiceIndex ??= buildPracticeIndex();
  return practiceIndex.byConcept.get(id) ?? [];
}

export function textbookPracticeForCard(id: string, concepts: readonly LinkedTextbookConcept[] = []): TextbookPracticeQuestion[] {
  practiceIndex ??= buildPracticeIndex();
  const matches = [...(practiceIndex.byCard.get(id) ?? [])];
  // Application and example cards can cover a narrower case. Link those explicitly.
  for (const concept of concepts) {
    if (concept.role === "definition" || concept.role === "treatment") {
      matches.push(...(practiceIndex.sharedByConcept.get(concept.id) ?? []));
    }
  }
  return [...new Map(matches.map((question) => [question.key, question])).values()];
}
