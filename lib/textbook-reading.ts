import type { LibraryDocument, TextbookNode } from "./knowledge-library";
import { createBm25 } from "./rag/bm25";
import { courseKnowledgeLinks } from "./rag/course-graph";
import { graphTopics } from "./rag/graph-topics";
import { reviewedGraphRelations, type ReviewedRelation } from "./rag/reviewed-textbook-relations";
import type { CuratedGraphLink, EvidenceCard } from "./rag/schema";
import { libraryQuestionHref } from "./solve-links";
import { pageRangeLabel } from "./textbook-cards";

export const previewTextbookId = "db-book-engineering-analysis-2";
export const previewSectionTitle = "第五章 · 第三节 多元数量值函数的导数与微分";

function toEntry(node: TextbookNode) {
  const card = node.kind === "card" ? node.card : undefined;
  const source = card?.source;
  const category = (node.kind === "personal" ? node.category : source && "category" in source ? source.category : undefined) ?? "knowledge";
  const statement = node.kind === "personal" ? node.text : node.card.statement;
  const origin = node.kind === "personal" ? "PDF 第 " + pageRangeLabel(node.page, node.pageEnd ?? node.page) + " 页"
    : source && "kind" in source
      ? source.kind === "textbook_docx" ? "补充讲义 · 图 " + source.images.join("、")
        : "PDF 第 " + pageRangeLabel(source.pageNumber, source.pageEnd ?? source.pageNumber) + " 页"
      : source?.title ?? node.group;
  return {
    id: node.id, title: node.title, category, statement, origin,
    kind: card?.kind ?? "excerpt" as const,
    keywords: card?.keywords ?? [],
    formulas: node.kind === "personal" ? node.formulas ?? [] : node.card.formulas,
    conditions: node.kind === "personal" ? node.conditions ?? [] : node.card.conditions.map(({ text }) => text),
    pitfalls: card?.pitfalls ?? [],
    href: category === "knowledge" || node.kind === "personal" && node.ocrDraft ? undefined : libraryQuestionHref(node),
  };
}

export type TextbookEntry = ReturnType<typeof toEntry>;
type ReadingSection = { id: string; chapter: string; title: string; entries: TextbookEntry[] };

export function textbookReading(document: LibraryDocument) {
  const sections = new Map<string, ReadingSection>();
  for (const node of document.nodes) {
    if (node.kind === "question" || node.kind === "pdf-question") continue;
    const [first, ...rest] = node.group.split(/\s*·\s*/u);
    const namedChapter = /^第[一二三四五六七八九十百零〇\d]+章/u.test(first);
    const section = sections.get(node.group) ?? {
      id: node.group, chapter: rest.length || namedChapter ? first : "其他内容",
      title: rest.length ? rest.join(" · ") : first, entries: [],
    };
    section.entries.push(toEntry(node));
    sections.set(node.group, section);
  }
  const entries = new Map<string, { entry: TextbookEntry; sectionIndex: number }>();
  const chapters = new Map<string, number[]>();
  const list = [...sections.values()];
  for (const [index, section] of list.entries()) {
    const indices = chapters.get(section.chapter) ?? [];
    indices.push(index);
    chapters.set(section.chapter, indices);
    for (const entry of section.entries) entries.set(entry.id, { entry, sectionIndex: index });
  }
  return { sections: list, chapters, entries };
}

export function textbookSearch(reading: ReturnType<typeof textbookReading>) {
  const normalize = (text: string) => text.normalize("NFC").toLowerCase().replace(/\s+/g, "");
  const documents = [...reading.entries.values()].map(({ entry, sectionIndex }) => ({
    id: entry.id,
    text: [entry.title, ...entry.keywords, reading.sections[sectionIndex].id,
      entry.statement, ...entry.formulas, ...entry.conditions].join("\n"),
  })).map((entry) => ({ ...entry, normalized: normalize(entry.text) }));
  let rank: ReturnType<typeof createBm25> | undefined;
  return (query: string) => {
    const needle = normalize(query);
    if (!needle) return [];
    const exact = documents.filter(({ normalized }) => normalized.includes(needle));
    const results = exact.length ? exact : (rank ??= createBm25(documents))(query, 12);
    return results.flatMap(({ id }) => {
      const target = reading.entries.get(id);
      return target ? [target] : [];
    });
  };
}

const derivativeGroups = [
  { title: "偏导数", ids: ["partial-derivative", "partial-n-definition", "partial-geometry", "partial-arctan", "partials-origin-example"] },
  { title: "全微分与可微性", ids: ["total-differential", "diff-necessary", "diff-sufficient", "continuous-not-diff", "linearization", "diff-vs-increment"] },
  { title: "方向导数与梯度", ids: ["directional-derivative", "gradient-definition", "gradient-direction", "gradient-components-n", "gradient-rules", "gradient-worked-example", "direction-exercise"] },
  { title: "高阶偏导与微分", ids: ["partial-order-notation", "mixed-partials", "higher-differentials"] },
  { title: "复合函数求导", ids: ["scalar-chain-rule", "chain-one-input", "chain-one-intermediate", "chain-general-sum", "chain-direct-and-indirect", "polar-first-partials", "differential-form", "polar-chain-example"] },
  { title: "隐函数求导", ids: ["scalar-implicit-function", "implicit-second-partials"] },
];

const fullId = (key: string) => previewTextbookId + ":ch5-" + key;
export function textbookSectionGroups(entries: TextbookEntry[]) {
  if (!entries.some(({ id }) => id === fullId("partial-derivative"))) return [{ title: "", entries: placeExamples(entries) }];
  const remaining = new Map(entries.map((entry) => [entry.id, entry]));
  const groups = derivativeGroups.map(({ title, ids }) => ({
    title,
    entries: ids.flatMap((key) => {
      const id = fullId(key);
      const entry = remaining.get(id);
      remaining.delete(id);
      return entry ? [entry] : [];
    }),
  })).filter(({ entries }) => entries.length > 0);
  if (remaining.size) groups.push({ title: "本节其他条目", entries: [...remaining.values()] });
  return groups;
}

function placeExamples(entries: TextbookEntry[]) {
  const knowledge = entries.flatMap((entry, index) => entry.category === "knowledge"
    ? [{ entry, index, topics: new Set(graphTopics(entry.keywords)) }] : []);
  const byConcept = new Map<string, TextbookEntry[]>();
  const placed = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    if (entry.category !== "example") continue;
    const topics = graphTopics(entry.keywords);
    const reviewed = reviewedGraphRelations.find(({ from, relation, to }) => from === entry.id &&
      relation === "illustrates" && knowledge.some((candidate) => candidate.entry.id === to));
    let best = reviewed && knowledge.find((candidate) => candidate.entry.id === reviewed.to);
    let overlaps = 0;
    for (const candidate of reviewed ? [] : knowledge) {
      const count = topics.filter((topic) => candidate.topics.has(topic)).length;
      if (count > overlaps || count === overlaps && best && Math.abs(index - candidate.index) < Math.abs(index - best.index)) {
        best = candidate;
        overlaps = count;
      }
    }
    if (!best) continue;
    const examples = byConcept.get(best.entry.id) ?? [];
    examples.push(entry);
    byConcept.set(best.entry.id, examples);
    placed.add(entry.id);
  }
  return entries.flatMap((entry) => placed.has(entry.id) ? [] : [entry, ...(byConcept.get(entry.id) ?? [])]);
}

const readerLinks: readonly CuratedGraphLink[] = [
  { anchorId: fullId("gradient-direction"), cardId: fullId("gradient-definition"), relation: "prerequisite" },
  { anchorId: fullId("gradient-direction"), cardId: fullId("directional-derivative"), relation: "prerequisite" },
  { anchorId: fullId("gradient-definition"), cardId: fullId("gradient-direction"), relation: "application" },
  { anchorId: fullId("diff-sufficient"), cardId: fullId("total-differential"), relation: "prerequisite" },
  { anchorId: fullId("linearization"), cardId: fullId("total-differential"), relation: "prerequisite" },
];

const curatedLinks = [...courseKnowledgeLinks, ...readerLinks];
type ReadingRelation = CuratedGraphLink["relation"] | ReviewedRelation;

export function curatedTextbookCards(anchor: EvidenceCard, cards: ReadonlyMap<string, EvidenceCard>) {
  return curatedLinks.flatMap((link) => {
    const card = cards.get(link.cardId);
    return link.anchorId === anchor.id && card ? [{ card, relation: link.relation }] : [];
  });
}

export function textbookRelations(anchor: TextbookEntry, section: ReadingSection, reading: ReturnType<typeof textbookReading>) {
  const verified = new Map<string, { entry: TextbookEntry; relation: ReadingRelation; rationale?: string }>();
  for (const { from, to, relation, rationale } of reviewedGraphRelations) {
    if (from !== anchor.id && !(to === anchor.id && relation === "illustrates")) continue;
    const outgoing = from === anchor.id;
    const target = reading.entries.get(outgoing ? to : from);
    if (target) verified.set(target.entry.id, { entry: target.entry, relation: outgoing ? relation : "application", rationale });
  }
  for (const link of curatedLinks) {
    if (link.anchorId !== anchor.id || verified.has(link.cardId)) continue;
    const target = reading.entries.get(link.cardId);
    if (target) verified.set(link.cardId, { entry: target.entry, relation: link.relation });
  }
  return {
    verified: [...verified.values()],
    sameSection: section.entries.filter((entry) => entry.id !== anchor.id && !verified.has(entry.id)),
  };
}
