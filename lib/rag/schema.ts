import { z } from "zod";
import { publishedCardMetadata, cardContentLength, MAX_CARD_CONTENT } from "../textbook-cards";
import { graphTopics, textbookChapter } from "./graph-topics";

const id = z.string().min(1).max(80);
const webSourceSchema = z.object({
  title: z.string().min(1).max(180),
  section: z.string().min(1).max(150),
  url: z.string().url().refine((url) => url.startsWith("https://"), "来源必须使用HTTPS"),
});
export const serverTextbookId = /^db-book-[a-z0-9][a-z0-9-]{0,39}$/;
const serverTextbookSource = {
  textbookId: z.string().regex(serverTextbookId),
  title: z.string().min(1).max(180), section: z.string().min(1).max(150),
  fileName: z.string().min(1).max(200),
};
const serverTextbookCategory = {
  category: z.enum(["knowledge", "example", "exercise"]), url: z.undefined().optional(),
};
export const serverPdfSourceSchema = z.object({
  kind: z.literal("textbook_pdf"), ...serverTextbookSource, pageNumber: z.number().int().positive().safe(),
  pageEnd: z.number().int().positive().safe(),
  ...serverTextbookCategory,
}).refine((value) => value.pageEnd >= value.pageNumber);
const serverDocxSourceSchema = z.object({
  kind: z.literal("textbook_docx"), ...serverTextbookSource, ...serverTextbookCategory,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  images: z.array(z.number().int().positive().safe()).min(1).max(16)
    .refine((images) => images.every((number, index) => index === 0 || number > images[index - 1])),
});
export const localTextbookIdSchema = z.string().regex(/^local-pdf-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
export const knowledgeSourceSchema = z.union([webSourceSchema, serverPdfSourceSchema, serverDocxSourceSchema, z.object({
  kind: z.literal("local_pdf"), title: z.string().min(1).max(180), section: z.string().min(1).max(150),
  fileName: z.string().min(1).max(200), pageNumber: z.number().int().min(1).safe(), textbookId: localTextbookIdSchema,
  pageEnd: z.number().int().positive().safe().optional(),
  category: publishedCardMetadata.innerType().shape.category.optional(),
  ocrDraft: z.literal(true).optional(),
  cardVersion: z.literal(1).optional(),
  url: z.undefined().optional(),
})]);
export const personalExcerptSchema = z.object({
  id: z.string().min(1).max(80), textbookId: localTextbookIdSchema,
  title: z.string().min(1).max(180), fileName: z.string().min(1).max(200), pageNumber: z.number().int().min(1).safe(),
  text: z.string().trim().min(20).max(1200),
  structured: publishedCardMetadata.optional(),
  ocrDraft: z.literal(true).optional(), section: z.string().min(1).max(150).optional(),
}).refine((value) => value.id.startsWith(value.textbookId + ":"), "摘录编号必须属于对应个人教材")
  .refine((value) => !value.structured || (value.structured.pageEnd >= value.pageNumber &&
    /^c\d{1,6}:v1$/.test(value.id.slice(value.textbookId.length + 1)) &&
    cardContentLength(value.text, value.structured) <= MAX_CARD_CONTENT), "结构化卡片来源或内容长度无效");
export const personalExcerptsSchema = z.array(personalExcerptSchema).max(4).refine((items) => new Set(items.map((item) => item.id)).size === items.length, "摘录编号重复");
export const personalTutorExcerptsSchema = personalExcerptsSchema.refine((items) => items.every((item) => !item.ocrDraft), "未核对 OCR 仅用于本机检索");
export type PersonalExcerpt = z.infer<typeof personalExcerptSchema>;
export const knowledgeCardSchema = z.object({
  id, title: z.string().min(1).max(120),
  kind: z.enum(["definition", "theorem", "method", "pitfall", "counterexample", "excerpt"]),
  keywords: z.array(z.string().min(1).max(60)).min(1).max(20),
  statement: z.string().min(1).max(1800),
  formulas: z.array(z.string().max(400)).max(4),
  conditions: z.array(z.object({ id, text: z.string().min(1).max(400) })).max(6),
  pitfalls: z.array(z.string().max(400)).max(4),
  sourceId: id,
  reviewStatus: z.enum(["draft", "source_checked", "teacher_reviewed", "user_confirmed"]),
});
export type KnowledgeCard = z.infer<typeof knowledgeCardSchema>;
export const evidenceCardSchema = knowledgeCardSchema.extend({ source: knowledgeSourceSchema }).superRefine((card, ctx) => {
  if ("kind" in card.source && card.source.kind === "local_pdf" && (card.kind !== "excerpt" || card.reviewStatus !== (card.source.ocrDraft ? "draft" : "user_confirmed") || card.sourceId !== card.source.textbookId)) {
    ctx.addIssue({ code: "custom", message: "个人PDF必须标为用户核对的原文摘录，不能伪装教师审核资料" });
  }
  if ("kind" in card.source && (card.source.kind === "textbook_pdf" || card.source.kind === "textbook_docx") &&
    (!card.id.startsWith(card.source.textbookId + ":") || !card.sourceId.startsWith(card.source.textbookId + ":") ||
      !["source_checked", "teacher_reviewed"].includes(card.reviewStatus))) {
    ctx.addIssue({ code: "custom", message: "服务端教材必须使用其自身编号和已核对的知识卡" });
  }
});
export type EvidenceCard = z.infer<typeof evidenceCardSchema>;

export function isCourseGraphCard(card: EvidenceCard) {
  return (card.reviewStatus === "source_checked" || card.reviewStatus === "teacher_reviewed") &&
    (!("kind" in card.source) || card.source.kind !== "local_pdf");
}

export function isCuratedGraphCard(card: EvidenceCard) {
  return "kind" in card.source && (card.source.kind === "textbook_pdf" || card.source.kind === "textbook_docx") &&
    card.source.category === "knowledge" && isCourseGraphCard(card);
}

const graphEndpoints = {
  anchorId: id,
  cardId: id,
};
const curatedGraphLinkSchema = z.object({
  ...graphEndpoints,
  relation: z.enum(["prerequisite", "justification", "application", "contrast", "alternative"]),
});
export type CuratedGraphLink = z.infer<typeof curatedGraphLinkSchema>;
const graphLinkSchema = z.discriminatedUnion("relation", [curatedGraphLinkSchema, z.object({
  ...graphEndpoints,
  relation: z.enum(["shared_topic", "same_section", "same_chapter"]),
  via: z.string().min(1).max(150),
})]);
export type KnowledgeGraphLink = z.infer<typeof graphLinkSchema>;

function graphLinkSupported(link: KnowledgeGraphLink, anchor: EvidenceCard, target: EvidenceCard) {
  switch (link.relation) {
    case "shared_topic":
      return [anchor, target].every((card) => graphTopics(card.keywords).includes(link.via));
    case "same_section":
      return anchor.sourceId === target.sourceId && anchor.source.section === link.via && target.source.section === link.via;
    case "same_chapter": {
      const from = textbookChapter(anchor.source);
      const to = textbookChapter(target.source);
      return !!from && !!to && from.textbookId === to.textbookId && from.title === link.via && to.title === link.via;
    }
    default:
      return isCuratedGraphCard(anchor) && isCuratedGraphCard(target);
  }
}

export const conditionCheckSchema = z.object({
  knowledgeId: id, conditionId: id,
  status: z.enum(["satisfied", "not_satisfied", "unknown", "not_applicable"]),
  evidence: z.string().min(1).max(400),
});
export const stepKnowledgeSchema = {
  knowledgeIds: z.array(id).max(4).optional(),
  citationPurpose: z.enum(["apply", "explain", "contrast"]).optional(),
  conditionChecks: z.array(conditionCheckSchema).max(16).optional(),
};

const count = z.number().int().nonnegative();
const retrievalTraceSchema = z.object({
  query: z.string().max(2000),
  bundled: z.object({
    status: z.enum(["searched", "no_cards", "outside_scope"]),
    keywordHits: count,
    semanticHits: count,
    vectorStatus: z.enum(["ready", "unavailable", "index_mismatch", "not_requested"]),
  }),
  database: z.object({ cards: count, keywordHits: count }),
  personalExcerpts: count,
  graphRequested: z.boolean(),
});

export const ragSnapshotSchema = z.object({
  version: z.literal(1), knowledgeBaseVersion: z.string().max(80),
  status: z.enum(["matched", "no_match", "not_used"]),
  retrievalMode: z.enum(["text", "vector", "hybrid", "none"]),
  vectorStatus: z.enum(["ready", "unavailable", "index_mismatch", "not_requested"]),
  message: z.string().max(500),
  cards: z.array(evidenceCardSchema).max(4),
  graphLinks: z.array(graphLinkSchema).max(2).optional(),
  usedKnowledgeIds: z.array(id).max(4),
  retrievalMs: z.number().finite().nonnegative(),
  trace: retrievalTraceSchema.optional(),
  textbookIds: z.array(id).min(1).max(10).optional(),
}).superRefine((snapshot, context) => {
  const ids = new Set(snapshot.cards.map((card) => card.id));
  if (ids.size !== snapshot.cards.length || snapshot.usedKnowledgeIds.some((item) => !ids.has(item))) {
    context.addIssue({ code: "custom", message: "引用快照编号不一致" });
  }
  if (snapshot.status === "no_match" && snapshot.cards.length) context.addIssue({ code: "custom", message: "未覆盖状态不能包含知识卡" });
  if (snapshot.graphLinks?.length) {
    const eligible = new Map(snapshot.cards.filter(isCourseGraphCard).map((card) => [card.id, card]));
    const targets = new Set<string>();
    for (const link of snapshot.graphLinks) {
      const anchor = eligible.get(link.anchorId);
      const target = eligible.get(link.cardId);
      const verified = anchor && target && graphLinkSupported(link, anchor, target);
      if (!verified || link.anchorId === link.cardId || targets.has(link.cardId)) {
        context.addIssue({ code: "custom", path: ["graphLinks"], message: "图关系必须连接快照内两条已核对的教材卡片，且关系和目标有效" });
      }
      targets.add(link.cardId);
    }
  }
});
export type RagSnapshot = z.infer<typeof ragSnapshotSchema>;

export const corpusSchema = z.object({
  version: z.string().min(1),
  scope: z.string(),
  sources: z.record(knowledgeSourceSchema),
  cards: z.array(knowledgeCardSchema).max(500),
}).superRefine((corpus, context) => {
  const ids = new Set<string>();
  for (const card of corpus.cards) {
    if (ids.has(card.id) || !corpus.sources[card.sourceId]) context.addIssue({ code: "custom", message: `知识编号重复或缺少来源：${card.id}` });
    ids.add(card.id);
    if (new Set(card.conditions.map((condition) => condition.id)).size !== card.conditions.length) context.addIssue({ code: "custom", message: `条件编号重复：${card.id}` });
  }
});
