import corpusData from "@/data/knowledge/derivatives.json";
import paperData from "@/data/practice/papers.json";
import { importedPracticeSchema, type ImportedPractice } from "./imported-practice";
import { isRetiredPracticeDemo } from "./practice-example";
import type { PersonalBook } from "./personal-library";
import { practicePdfUrl, type PracticeArchive } from "./practice-archive";
import { originalQuestionOrder, originalQuestionTitle, pdfPracticeTranscriptions, type PdfPracticeQuestion, type PracticeTranscription } from "./pdf-practice-questions";
import { createBm25 } from "./rag/bm25";
import { corpusSchema, type EvidenceCard } from "./rag/schema";
import { textbookCoverUrl } from "./server-textbooks";
import { textbookCatalog } from "./textbooks";

export const PERSONAL_PAPERS_KEY = "mathlab.personal-papers.v1";
export const MAX_PAPER_IMPORT = 2 * 1024 * 1024;
const builtInPapers = importedPracticeSchema.parse(paperData);
const corpus = corpusSchema.parse(corpusData);
const publicCards: EvidenceCard[] = corpus.cards.filter((card) => card.reviewStatus !== "draft")
  .map((card) => ({ ...card, source: corpus.sources[card.sourceId] }));

export type TextbookNode =
  | { kind: "card"; id: string; title: string; group: string; card: EvidenceCard }
  | { kind: "personal"; id: string; title: string; group: string; text: string; page: number; pageEnd?: number; formulas?: string[]; conditions?: string[]; ocrDraft?: true; category?: "knowledge" | "example" | "exercise" };

type ExamNode =
  | { kind: "question"; id: string; title: string; group: string; question: ImportedPractice["paper"]["questions"][number]; source: string }
  | { kind: "pdf-question"; id: string; title: string; group: string; question: PdfPracticeQuestion; source: string; pdfUrl?: string };

export type LibraryNode = TextbookNode | ExamNode;

export type LibraryDocument = {
  id: string; title: string; subject: string; description: string; personal: boolean; nodes: LibraryNode[];
  publishedCount?: number;
  coverUrl?: string;
  archive?: PracticeArchive;
  sourceUrl?: string;
  sourceNote?: string;
};

export function textbookDocuments(books: PersonalBook[], catalogCoverIds?: string[]): LibraryDocument[] {
  const published = textbookCatalog.textbooks.filter((book) => book.status === "available").map((book) => ({
    id: book.id, title: book.title, subject: book.subject, description: book.coverage, personal: false,
    coverUrl: catalogCoverIds?.includes(book.id) ? textbookCoverUrl(book.id) : undefined,
    nodes: publicCards.filter((card) => book.sourceIds.includes(card.sourceId)).map((card) => ({
      kind: "card" as const, id: card.id, title: card.title, group: card.source.section, card,
    })),
  }));
  return [...published, ...books.map((book) => ({
    id: book.id, title: book.title, subject: book.subject, description: book.ocrDraft ? book.fileName + " · OCR 草稿待复核" : book.fileName, personal: true,
    nodes: book.cards ? book.cards.map((card) => ({
      kind: "personal" as const, id: card.id, title: card.metadata.title, group: card.metadata.section,
      text: card.text, page: card.pageNumber, pageEnd: card.metadata.pageEnd,
      formulas: card.metadata.formulas, conditions: card.metadata.conditions, category: card.metadata.category,
    })) : book.pages.map((page) => ({
      kind: "personal" as const, id: String(page.pageNumber), title: `PDF 第 ${page.pageNumber} 页`, group: page.section ?? "原文摘录",
      text: page.text, page: page.pageNumber, ocrDraft: book.ocrDraft,
    })),
  }))];
}

function paperQuestionTitle(question: ImportedPractice["paper"]["questions"][number], order: number) {
  const number = question.original?.number;
  if (!number) return `第 ${order + 1} 题`;
  if (Number.isFinite(originalQuestionOrder(number))) return originalQuestionTitle(number);
  const sourceNumber = question.source?.replace(/\s+/g, "").match(/^原卷大题([\d一二三四五六七八九十百零〇]+)(第[\d一二三四五六七八九十百零〇]+小题)$/);
  return sourceNumber && sourceNumber[2] === number.replace(/\s+/g, "")
    ? `第${sourceNumber[1]}题${sourceNumber[2]}`
    : number;
}

function paperNodes(entry: ImportedPractice | undefined, extras?: PracticeTranscription, archive?: PracticeArchive): ExamNode[] {
  const original = entry?.paper.questions ?? [];
  const source = entry?.source ?? "BYR Docs";
  const nodes = original.map((question, index) => ({
    order: originalQuestionOrder(question.original?.number),
    node: {
      kind: "question" as const, id: question.id, title: paperQuestionTitle(question, index),
      group: extras ? question.original?.format ?? question.questionType : question.questionType,
      question, source,
    },
  }));
  if (!extras) return nodes.map(({ node }) => node);

  const importedNumbers = new Set(original.map(({ original }) => original?.number));
  const file = archive?.files.find(({ id }) => id === extras.pdfSha256);
  const additions = extras.questions.filter(({ number }) => !importedNumbers.has(number)).map((question) => ({
    order: originalQuestionOrder(question.number),
    node: {
      kind: "pdf-question" as const, id: `pdf-question:${question.number}`, title: originalQuestionTitle(question.number),
      group: question.format, question, source,
      pdfUrl: file && question.pages?.every((page) => page <= file.pageCount)
        ? practicePdfUrl(file.id) + `#page=${question.pages[0]}`
        : undefined,
    },
  }));
  return [...nodes, ...additions].sort((a, b) => a.order - b.order).map(({ node }) => node);
}

export function paperDocuments(papers: ImportedPractice[], archives: PracticeArchive[] = []): LibraryDocument[] {
  const byId = new Map(archives.map((archive) => [archive.id, archive]));
  const visiblePersonalPapers = papers.filter(({ source, paper }) => !isRetiredPracticeDemo({ origin: "imported", source, paper }));
  const documents: LibraryDocument[] = [...builtInPapers, ...visiblePersonalPapers].map((entry, index) => {
    const { id, source, paper } = entry;
    const personal = index >= builtInPapers.length;
    const archive = personal ? undefined : byId.get(id);
    const transcription = personal ? undefined : pdfPracticeTranscriptions.get(id);
    return {
      id, title: paper.title, description: source, personal, archive,
      sourceUrl: transcription?.source?.url,
      sourceNote: transcription?.source?.note,
      subject: [...new Set(paper.questions.map((question) => question.subject))].join(" · "),
      nodes: paperNodes(entry, transcription, archive),
    };
  });
  const structuredIds = new Set(documents.map(({ id }) => id));
  for (const transcription of pdfPracticeTranscriptions.values()) {
    const { paperId, source } = transcription;
    if (structuredIds.has(paperId) || !source) continue;
    const archive = byId.get(paperId);
    documents.push({
      id: paperId, title: source.title, subject: source.subject, description: "BYR Docs",
      sourceUrl: source.url, sourceNote: source.note, personal: false, archive,
      nodes: paperNodes(undefined, transcription, archive),
    });
    structuredIds.add(paperId);
  }
  return [...documents, ...archives.filter(({ id }) => !structuredIds.has(id)).map((archive) => ({
    id: `pdf:${archive.id}`, title: archive.title, subject: archive.subject, description: "原卷 PDF 档案", personal: false,
    archive, nodes: [],
  }))];
}

export function searchPaperQuestions(query: string, documents: LibraryDocument[]) {
  const start = performance.now();
  const nodes = documents.flatMap((document) => document.nodes.flatMap((node) => node.kind === "question" || node.kind === "pdf-question"
    ? [{ id: JSON.stringify([document.id, node.id]), document, node }]
    : []));
  const rank = createBm25(nodes.map(({ id, document, node }) => ({
    id, text: [document.title, document.subject, node.group, ...node.question.topics,
      node.kind === "pdf-question" ? [node.question.stem, ...node.question.options ?? []].join("\n")
        : node.question.original?.stem ?? node.question.question].join("\n"),
  })));
  const byId = new Map(nodes.map((item) => [item.id, item]));
  const hits = rank(query, nodes.length);
  return {
    matches: hits.slice(0, 6).map(({ id, score }) => ({ ...byId.get(id)!, score })),
    paperCount: new Set(nodes.map(({ document }) => document.id)).size,
    questionCount: nodes.length,
    keywordHits: hits.length,
    elapsedMs: Math.round(performance.now() - start),
  };
}

export function readPersonalPapers(): { papers: ImportedPractice[]; error: string } {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(PERSONAL_PAPERS_KEY);
    return { papers: raw ? importedPracticeSchema.parse(JSON.parse(raw)) : [], error: "" };
  } catch {
    return { papers: [], error: "本地试卷数据无法读取，原数据已保留。" };
  }
}

function updatePapers(update: (papers: ImportedPractice[]) => ImportedPractice[]) {
  const current = readPersonalPapers();
  if (current.error) throw new Error(current.error);
  const next = update(current.papers);
  const raw = JSON.stringify(next);
  if (new Blob([raw]).size > MAX_PAPER_IMPORT) throw new Error("本地试卷总容量上限为 2 MB，请分批管理。");
  try { window.localStorage.setItem(PERSONAL_PAPERS_KEY, raw); }
  catch { throw new Error("本地存储空间不足或不可用，原有试卷已保留。"); }
  return next;
}

export function importPersonalPapers(raw: unknown) {
  const result = importedPracticeSchema.safeParse(Array.isArray(raw) ? raw : [raw]);
  if (!result.success || !result.data.length) {
    const issue = !result.success && result.error.issues[0];
    throw new Error(issue ? `试卷格式有误（${issue.path.join(".")}）：${issue.message}` : "文件没有包含任何试卷。");
  }
  return updatePapers((papers) => {
    const ids = new Set([...builtInPapers, ...papers].map((paper) => paper.id).concat([...pdfPracticeTranscriptions.keys()]));
    if (result.data.some((paper) => ids.has(paper.id))) throw new Error("试卷编号已存在，请为新试卷使用唯一 ID。");
    return [...papers, ...result.data];
  });
}

export function removePersonalPaper(id: string, questionId?: string) {
  return updatePapers((papers) => papers.flatMap((entry) => {
    if (entry.id !== id) return [entry];
    if (questionId === undefined) return [];
    const questions = entry.paper.questions.filter((question) => question.id !== questionId);
    if (!questions.length) throw new Error("这是最后一题，请使用「移除整份试卷」。");
    return [{ ...entry, paper: { ...entry.paper, questions } }];
  }));
}
