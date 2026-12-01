import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { openTextbookDb, textbookDbPath } from "../../lib/textbook-db.mjs";
import { evidenceCardSchema } from "../../lib/rag/schema";
import { graphTopics, normalizeGraphText } from "../../lib/rag/graph-topics";
import { courseKnowledgeLinks } from "../../lib/rag/course-graph";
import { curatedTextbookCards } from "../../lib/textbook-reading";
import { reviewedGraphRelations, topicAliasCandidates } from "../../lib/rag/reviewed-textbook-relations";

const dbPath = process.argv[2] ? resolve(process.argv[2]) : textbookDbPath();
const outputPath = resolve(process.argv[3] ?? "docs/textbook-graph/relationships.json");
const db = openTextbookDb(dbPath);
if (!db) throw new Error("教材库不存在，请指定已有教材数据库。");

type BookRow = { id: string; title: string; subject: string; edition: string; fileName: string; pageCount: number };
type SectionRow = { id: string; bookId: string; title: string; firstPage: number; lastPage: number; stagedCount: number };
type CardRow = { id: string; sectionId: string; category: "knowledge" | "example" | "exercise"; firstPage: number; lastPage: number; payload: string };
type Edge = { from: string; to: string; relation: string; basis: string; rationale?: string };
type Occurrence = { from: string; to: string; label: string; field: "title" | "statement" | "condition"; conditionId?: string };

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const groupBy = <T>(rows: readonly T[], key: (row: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const label = key(row);
    const group = groups.get(label);
    if (group) group.push(row);
    else groups.set(label, [row]);
  }
  return groups;
};

function readDatabase() {
  db!.exec("BEGIN");
  try {
    const books = db!.prepare(`SELECT id, title, subject, edition, file_name AS fileName, page_count AS pageCount
      FROM textbook ORDER BY id`).all() as BookRow[];
    const sections = db!.prepare(`SELECT s.id, s.textbook_id AS bookId, s.title, s.first_page AS firstPage,
      s.last_page AS lastPage, count(d.id) AS stagedCount FROM textbook_section s
      LEFT JOIN textbook_candidate d ON d.section_id=s.id GROUP BY s.id ORDER BY s.textbook_id, s.first_page, s.id`).all() as SectionRow[];
    const cardRows = db!.prepare(`SELECT c.id, c.section_id AS sectionId, c.category, c.page_start AS firstPage,
      c.page_end AS lastPage, c.payload FROM textbook_card c JOIN textbook_section s ON s.id=c.section_id
      ORDER BY s.textbook_id, s.first_page, c.page_start, c.id`).all() as CardRow[];
    if (!books.length || !cardRows.length) throw new Error("数据库中没有已发布教材卡片。");
    if (db!.prepare("SELECT count(*) AS total FROM textbook_card").get()?.total !== cardRows.length) throw new Error("存在没有章节来源的教材卡片。");
    return { books, sections, cardRows };
  } finally {
    db!.close();
  }
}

const { books, sections, cardRows } = readDatabase();
const bookById = new Map(books.map((book) => [book.id, book]));
const sectionById = new Map(sections.map((section) => [section.id, section]));
const cardsBySection = groupBy(cardRows, (card) => card.sectionId);
const cards = cardRows.map((row) => {
  const card = evidenceCardSchema.parse(JSON.parse(row.payload));
  const section = sectionById.get(row.sectionId);
  if (!section || !bookById.has(section.bookId) || card.id !== row.id || card.sourceId !== section.id ||
    !("kind" in card.source) || card.source.kind === "local_pdf" || card.source.textbookId !== section.bookId ||
    card.source.category !== row.category || card.source.section !== section.title) {
    throw new Error(`教材、章节或来源编号不一致：${row.id}`);
  }
  if (card.source.kind === "textbook_pdf" && (card.source.pageNumber !== row.firstPage || card.source.pageEnd !== row.lastPage)) {
    throw new Error(`页码与来源不一致：${row.id}`);
  }
  return { card, bookId: section.bookId };
});
const cardById = new Map(cards.map(({ card }) => [card.id, card]));
const cardBook = new Map(cards.map(({ card, bookId }) => [card.id, bookId]));

const edges: Edge[] = [];
const divisionById = new Map<string, { id: string; bookId: string; title: string; kind: "chapter" | "supplement" }>();
const sectionNodes = sections.map((section) => {
  const divisionTitle = section.title.split(" · ")[0];
  const chapter = /^第[一二三四五六七八九十百零〇\d]+章/u.exec(divisionTitle)?.[0];
  const divisionId = `division:${section.bookId}:${chapter ?? divisionTitle}`;
  const division = { id: divisionId, bookId: section.bookId, title: divisionTitle, kind: chapter ? "chapter" as const : "supplement" as const };
  if (!divisionById.has(divisionId)) {
    divisionById.set(divisionId, division);
    edges.push({ from: section.bookId, to: divisionId, relation: "contains_division", basis: "database_section" });
  }
  edges.push({ from: divisionId, to: section.id, relation: "contains_section", basis: "database_section" });
  return { ...section, divisionId, cardCount: cardsBySection.get(section.id)?.length ?? 0 };
});

const topicLabels = new Map<string, string>();
const formulaLabels = new Map<string, string>();
const cardNodes = cards.map(({ card, bookId }) => {
  edges.push({ from: card.sourceId, to: card.id, relation: "contains_card", basis: "database_card" });
  for (const label of graphTopics(card.keywords)) {
    const topicId = `topic:${label}`;
    topicLabels.set(topicId, label);
    edges.push({ from: card.id, to: topicId, relation: "tagged_with", basis: "card_keywords" });
  }
  for (const formula of new Set(card.formulas.map((item) => item.trim()).filter(Boolean))) {
    const formulaId = `formula:${sha256(formula)}`;
    formulaLabels.set(formulaId, formula);
    edges.push({ from: card.id, to: formulaId, relation: "records_formula", basis: "literal_formula" });
  }
  return { id: card.id, bookId, sectionId: card.sourceId, title: card.title, kind: card.kind,
    reviewStatus: card.reviewStatus, source: card.source, keywords: card.keywords, conditionIds: card.conditions.map(({ id }) => id) };
});

const existingKeys = new Set(courseKnowledgeLinks.map(({ anchorId, cardId, relation }) => `${anchorId}\t${relation}\t${cardId}`));
for (const { anchorId, cardId } of courseKnowledgeLinks) {
  if (!cardById.has(anchorId) || !cardById.has(cardId)) throw new Error(`答疑关系引用了未知卡片：${anchorId} → ${cardId}`);
}
for (const { card } of cards) {
  for (const { card: target, relation } of curatedTextbookCards(card, cardById)) {
    const key = `${card.id}\t${relation}\t${target.id}`;
    edges.push({ from: card.id, to: target.id, relation, basis: existingKeys.has(key) ? "existing_tutor" : "existing_reader" });
  }
}
for (const { from, to, relation, rationale } of reviewedGraphRelations) {
  if (!cardById.has(from) || !cardById.has(to)) throw new Error(`数学关系引用了未知卡片：${from} → ${to}`);
  edges.push({ from, to, relation, rationale, basis: "checked_card_content" });
}

// Title mentions are proposals. Even an unambiguous card identifier for a
// literal phrase does not establish an implication or a prerequisite.
const titleIndex = groupBy(cards.filter(({ card }) => card.kind !== "excerpt")
  .map(({ card }) => {
    const label = card.title.split(/[：:]/, 1)[0].trim();
    return { id: card.id, label, phrase: normalizeGraphText(label) };
  }).filter(({ phrase }) => phrase.length >= 4 && phrase.length <= 25 && /\p{Script=Han}{2}/u.test(phrase)), (item) => item.phrase);
const titleCandidates: Occurrence[] = [];
for (const { card } of cards) {
  const fields = [
    { field: "title" as const, text: normalizeGraphText(card.title), conditionId: undefined },
    { field: "statement" as const, text: normalizeGraphText(card.statement), conditionId: undefined },
    ...card.conditions.map(({ id, text }) => ({ field: "condition" as const, text: normalizeGraphText(text), conditionId: id })),
  ];
  for (const [phrase, matches] of titleIndex) {
    if (matches.length !== 1 || matches[0].id === card.id) continue;
    const hit = fields.find(({ text }) => text.includes(phrase));
    if (hit) titleCandidates.push({ from: card.id, to: matches[0].id, label: matches[0].label, field: hit.field,
      ...(hit.conditionId ? { conditionId: hit.conditionId } : {}) });
  }
}

const referencedNodes = groupBy(edges.filter(({ relation }) => relation === "tagged_with" || relation === "records_formula"), ({ to }) => to);
const nodeMembers = (labels: Map<string, string>) => [...labels].map(([id, label]) => {
  const members = referencedNodes.get(id)!.map(({ from }) => from);
  return { id, label, cards: members.length, books: [...new Set(members.map((cardId) => cardBook.get(cardId)!))].sort() };
}).sort((a, b) => a.id.localeCompare(b.id, "zh-CN"));
const topics = nodeMembers(topicLabels);
const formulas = nodeMembers(formulaLabels);
for (const { labels } of topicAliasCandidates) {
  if (labels.some((label) => !topicLabels.has(`topic:${label}`))) throw new Error(`术语对齐候选含未知标签：${labels.join("、")}`);
}
const bookPairs = books.flatMap((left, index) => books.slice(index + 1).map((right) => {
  const both = (node: { books: string[] }) => node.books.includes(left.id) && node.books.includes(right.id);
  const pair = (edge: { from: string; to: string }) => [cardBook.get(edge.from), cardBook.get(edge.to)].includes(left.id) &&
    [cardBook.get(edge.from), cardBook.get(edge.to)].includes(right.id);
  return { books: [left.id, right.id], sharedTopics: topics.filter(both).map(({ label }) => label),
    sharedFormulaIds: formulas.filter(both).map(({ id }) => id), reviewedRelations: reviewedGraphRelations.filter(pair).length,
    titleCandidates: titleCandidates.filter(pair).length };
}));

const chapters = [...divisionById.values()];
const nodeIds = [...books, ...chapters, ...sectionNodes, ...cardNodes, ...topics, ...formulas].map(({ id }) => id);
const nodeSet = new Set(nodeIds);
if (nodeSet.size !== nodeIds.length) throw new Error("图谱节点编号重复。");
const signatures = new Set<string>();
for (const { from, to, relation, basis } of edges) {
  const signature = JSON.stringify([from, relation, to, basis]);
  if (from === to || !nodeSet.has(from) || !nodeSet.has(to) || signatures.has(signature)) throw new Error(`关系端点无效或重复：${signature}`);
  signatures.add(signature);
}

const topicEdgesByCard = groupBy(edges.filter(({ relation }) => relation === "tagged_with"), ({ from }) => from);
const mathematicalEdges = edges.filter(({ basis }) => basis === "checked_card_content" || basis === "existing_tutor" || basis === "existing_reader");
const mathNeighbors = new Map<string, Set<string>>();
for (const { from, to } of mathematicalEdges) {
  for (const [cardId, neighbor] of [[from, to], [to, from]]) {
    const neighbors = mathNeighbors.get(cardId) ?? new Set<string>();
    neighbors.add(neighbor);
    mathNeighbors.set(cardId, neighbors);
  }
}
const cardCoverage = cardNodes.map(({ id, sectionId, bookId }) => {
  const sectionNeighbors = (cardsBySection.get(sectionId) ?? []).map((row) => row.id).filter((cardId) => cardId !== id);
  const topicNeighbors = new Set((topicEdgesByCard.get(id) ?? []).flatMap(({ to }) => referencedNodes.get(to)!.map(({ from }) => from)).filter((cardId) => cardId !== id));
  const explicit = mathNeighbors.get(id) ?? new Set<string>();
  const related = new Set([...sectionNeighbors, ...topicNeighbors, ...explicit]);
  return { cardId: id, sameSection: sectionNeighbors.length, sharedTopic: topicNeighbors.size, explicitMathematical: explicit.size,
    distinctNeighbors: related.size, crossBookNeighbors: [...related].filter((cardId) => cardBook.get(cardId) !== bookId).length };
});

const publishedByBook = groupBy(cards, ({ bookId }) => bookId);
const sectionsByBook = groupBy(sectionNodes, ({ bookId }) => bookId);
const bookSummary = books.map(({ id, title }) => {
  const rows = publishedByBook.get(id) ?? [];
  const sectionList = sectionsByBook.get(id) ?? [];
  const countCategory = (category: string) => rows.filter(({ card }) => "category" in card.source && card.source.category === category).length;
  return { id, title, cards: rows.length, knowledge: countCategory("knowledge"), examples: countCategory("example"), exercises: countCategory("exercise"),
    sections: sectionList.length, publishedSections: sectionList.filter(({ cardCount }) => cardCount > 0).length,
    stagedRows: sectionList.reduce((total, section) => total + section.stagedCount, 0) };
});
const counts = { nodes: nodeIds.length, edges: edges.length, edgesByBasis: Object.fromEntries([...groupBy(edges, ({ basis }) => basis)].map(([basis, items]) => [basis, items.length])),
  publishedCards: cardNodes.length, listedSections: sections.length, publishedSections: sectionNodes.filter(({ cardCount }) => cardCount > 0).length,
  normalizedTopics: topics.length, sharedTopics: topics.filter(({ cards }) => cards > 1).length,
  crossBookTopics: topics.filter(({ books }) => books.length > 1).length, repeatedFormulaTexts: formulas.filter(({ cards }) => cards > 1).length,
  titleCandidates: titleCandidates.length, aliasCandidates: topicAliasCandidates.length, reviewedRelations: reviewedGraphRelations.length,
  reviewedCrossBook: reviewedGraphRelations.filter(({ from, to }) => cardBook.get(from) !== cardBook.get(to)).length,
  cardsWithExplicitMathematicalEdges: mathNeighbors.size,
  cardsWithMultipleNeighbors: cardCoverage.filter(({ distinctNeighbors }) => distinctNeighbors >= 2).length,
  cardsWithOnlyOneNeighbor: cardCoverage.filter(({ distinctNeighbors }) => distinctNeighbors === 1).length,
  cardsWithoutNeighbors: cardCoverage.filter(({ distinctNeighbors }) => distinctNeighbors === 0).length };

const snapshot = { schemaVersion: 1, sourceFingerprint: sha256(JSON.stringify({ books, sections, cardRows })), counts, bookSummary,
  books, divisions: chapters, sections: sectionNodes, cards: cardNodes, topics, formulas, edges, cardCoverage, bookPairs, titleCandidates, topicAliasCandidates,
  ambiguousHeadings: [...titleIndex.values()].filter((items) => items.length > 1).map((items) => ({ label: items[0].label, cardIds: items.map(({ id }) => id) })),
};

// Keep large tables at one JSON record per line for readable version diffs.
const lines = Object.entries(snapshot).map(([key, value]) => Array.isArray(value) && value.length > 0
  ? `  ${JSON.stringify(key)}: [\n${value.map((row) => `    ${JSON.stringify(row)}`).join(",\n")}\n  ]`
  : `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`);
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `{\n${lines.join(",\n")}\n}\n`, "utf8");
console.log(JSON.stringify({ counts, bookSummary }, null, 2));
