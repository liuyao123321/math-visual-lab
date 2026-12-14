import { graphTopics, normalizeGraphText, textbookChapter } from "./graph-topics";
import { isCourseGraphCard, isCuratedGraphCard, type CuratedGraphLink, type EvidenceCard, type KnowledgeGraphLink } from "./schema";

const upper = "db-book-engineering-analysis-1:";
const lower = "db-book-engineering-analysis-2:";
const probability = "db-book-probability-statistics-5:";
const algebra = "db-book-linear-algebra-geometry:";

// Reviewed links between existing source cards. Direction is from the search
// anchor to the card that explains, qualifies, or extends it.
export const courseKnowledgeLinks: readonly CuratedGraphLink[] = [
  { anchorId: upper + "extrema-second-derivative", cardId: upper + "extrema-first-derivative", relation: "alternative" },
  { anchorId: upper + "extrema-second-derivative", cardId: upper + "extrema-higher-derivatives", relation: "alternative" },
  { anchorId: upper + "cauchy-mean-value", cardId: upper + "lagrange-mean-value", relation: "application" },
  { anchorId: upper + "taylor-lagrange-rem", cardId: upper + "taylor-peano", relation: "contrast" },
  { anchorId: lower + "ch5-extremum-necessary", cardId: lower + "ch5-local-extremum", relation: "prerequisite" },
  { anchorId: lower + "ch5-extremum-necessary", cardId: lower + "ch5-hessian-extrema", relation: "contrast" },
  { anchorId: lower + "ch5-hessian-extrema", cardId: lower + "ch5-extremum-necessary", relation: "prerequisite" },
  { anchorId: lower + "ch6-polar", cardId: lower + "ch6-jacobian-2d", relation: "justification" },
  { anchorId: lower + "ch6-cylindrical", cardId: lower + "ch6-jacobian-3d", relation: "justification" },
  { anchorId: lower + "ch6-cylindrical", cardId: lower + "ch6-polar", relation: "prerequisite" },
  { anchorId: lower + "ch6-green-area", cardId: lower + "ch6-green", relation: "justification" },
  { anchorId: lower + "ch6-green", cardId: lower + "ch6-green-holes", relation: "application" },
  { anchorId: probability + "bayes-rule", cardId: probability + "total-probability", relation: "justification" },
  { anchorId: probability + "bayes-rule", cardId: probability + "conditional-prob", relation: "prerequisite" },
  { anchorId: probability + "total-probability", cardId: probability + "conditional-prob", relation: "prerequisite" },
  { anchorId: probability + "mutual-independence", cardId: probability + "independent-events", relation: "prerequisite" },
  { anchorId: probability + "inverse-transform", cardId: probability + "uniform-continuous", relation: "prerequisite" },
  { anchorId: probability + "inverse-transform", cardId: probability + "cdf-characterization", relation: "prerequisite" },
  { anchorId: algebra + "rank-echelon", cardId: algebra + "matrix-rank-minor", relation: "alternative" },
  { anchorId: algebra + "basis-pivots", cardId: algebra + "maximal-independent", relation: "prerequisite" },
  { anchorId: algebra + "diagonalization", cardId: algebra + "eigen-definition", relation: "prerequisite" },
  { anchorId: algebra + "diagonalization", cardId: algebra + "eigenvalue-multiplicity-test", relation: "application" },
];

const sectionKey = (card: EvidenceCard) => JSON.stringify([card.sourceId, card.source.section]);
const maxTopicMembers = 24;

type GraphEntry = { card: EvidenceCard; topics: string[]; section: string; chapter?: { key: string; title: string } };

function indexMember(index: Map<string, string[]>, key: string, cardId: string) {
  const members = index.get(key);
  if (members) members.push(cardId);
  else index.set(key, [cardId]);
}

export function buildCourseGraph(scopedCards: readonly EvidenceCard[]) {
  const cards = new Map<string, GraphEntry>();
  const sections = new Map<string, string[]>();
  const chapters = new Map<string, string[]>();
  const topics = new Map<string, string[]>();
  for (const card of scopedCards) {
    if (cards.has(card.id) || !isCourseGraphCard(card)) continue;
    const chapter = textbookChapter(card.source);
    const entry: GraphEntry = { card, topics: graphTopics(card.keywords), section: sectionKey(card),
      ...(chapter ? { chapter: { key: JSON.stringify([chapter.textbookId, chapter.title]), title: chapter.title } } : {}) };
    cards.set(card.id, entry);
    indexMember(sections, entry.section, card.id);
    if (entry.chapter) indexMember(chapters, entry.chapter.key, card.id);
    for (const topic of entry.topics) indexMember(topics, topic, card.id);
  }
  return { cards, sections, chapters, topics };
}

function strongestAutomaticLink(graph: ReturnType<typeof buildCourseGraph>, anchorIds: string[], query: string, excluded: Set<string>) {
  const normalizedQuery = normalizeGraphText(query);
  let best: { link: KnowledgeGraphLink; score: number } | undefined;
  function offer(link: KnowledgeGraphLink, score: number) {
    if (!best || score > best.score || (score === best.score && link.cardId < best.link.cardId)) best = { link, score };
  }

  for (const anchorId of anchorIds) {
    const anchor = graph.cards.get(anchorId);
    if (!anchor) continue;
    const anchorOnTopic = anchor.topics.some((topic) => normalizedQuery.includes(topic));
    for (const topic of anchor.topics) {
      const members = graph.topics.get(topic)!;
      const mentionsTopic = normalizedQuery.includes(topic);
      if ((!mentionsTopic && !anchorOnTopic) || members.length > maxTopicMembers) continue;
      for (const cardId of members) {
        if (excluded.has(cardId)) continue;
        const target = graph.cards.get(cardId)!;
        const sameSection = target.section === anchor.section;
        if (!mentionsTopic && !sameSection) continue;
        const score = 2 + (mentionsTopic ? 4 : 0) + (sameSection ? 1 : 0) + 1 / members.length;
        offer({ anchorId, cardId, relation: "shared_topic", via: topic }, score);
      }
    }
    // Chapter membership is weaker evidence. Require the question to name a
    // specific indexed topic of the neighbor before following this path.
    const chapter = anchor.chapter;
    const neighbors = chapter ? graph.chapters.get(chapter.key)! : graph.sections.get(anchor.section)!;
    for (const cardId of neighbors) {
      if (excluded.has(cardId)) continue;
      const target = graph.cards.get(cardId)!;
      if (!target.topics.some((topic) => graph.topics.get(topic)!.length <= maxTopicMembers && normalizedQuery.includes(topic))) continue;
      if (target.section === anchor.section) offer({ anchorId, cardId, relation: "same_section", via: anchor.card.source.section }, 2);
      else if (chapter) offer({ anchorId, cardId, relation: "same_chapter", via: chapter.title }, 1);
    }
  }
  return best?.link;
}

export function expandCourseGraph(direct: readonly EvidenceCard[], scopedCards: readonly EvidenceCard[], query: string,
  curatedLinks = courseKnowledgeLinks) {
  const directHead = direct.slice(0, 2);
  if (!directHead.some(isCourseGraphCard)) return;
  const anchors = directHead.map((card) => card.id);

  const graph = buildCourseGraph(scopedCards);
  const seen = new Set<string>();
  const graphLinks: KnowledgeGraphLink[] = [];
  const additions: EvidenceCard[] = [];
  for (const anchorId of anchors) {
    const anchor = graph.cards.get(anchorId);
    if (!anchor || !isCuratedGraphCard(anchor.card)) continue;
    for (const link of curatedLinks) {
      if (link.anchorId !== anchorId || seen.has(link.cardId)) continue;
      const related = graph.cards.get(link.cardId);
      if (!related || !isCuratedGraphCard(related.card)) continue;
      seen.add(link.cardId);
      graphLinks.push(link);
      if (!anchors.includes(link.cardId)) additions.push(related.card);
      if (graphLinks.length === 2) break;
    }
    if (graphLinks.length === 2) break;
  }

  if (graphLinks.length < 2) {
    const link = strongestAutomaticLink(graph, anchors, query, new Set([...anchors, ...seen]));
    if (link) {
      graphLinks.push(link);
      additions.push(graph.cards.get(link.cardId)!.card);
    }
  }

  if (!graphLinks.length) return;
  const addedIds = new Set(additions.map((card) => card.id));
  const cards = [...directHead, ...additions, ...direct.slice(2).filter((card) => !addedIds.has(card.id))].slice(0, 4);
  return { cards, graphLinks };
}
