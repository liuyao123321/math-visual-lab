import { z } from "zod";
import { readServerGraphRows } from "@server-textbook-store";
import { evidenceCardSchema } from "./rag/schema";
import { normalizeConceptTerm, textbookConceptId, textbookConceptRelationTypes, textbookConceptRoles } from "./textbook-concepts-ddl.mjs";
import { publishedTextbookCard } from "./textbook-relations-ddl.mjs";
import type { TextbookGraphQuery } from "./textbook-graph";
import { textbookPracticeForConcept } from "./textbook-practice";

export const textbookConceptIdSchema = z.string().max(80).regex(textbookConceptId);
export const textbookConceptQuerySchema = z.string().trim().min(1).max(120);

const summarySchema = z.object({ id: textbookConceptIdSchema, name: z.string(), scope: z.string() });
const roleSchema = z.enum(textbookConceptRoles);
const linkedConceptSchema = summarySchema.pick({ id: true, name: true }).extend({ role: roleSchema });
export type LinkedTextbookConcept = z.infer<typeof linkedConceptSchema>;

function missingConceptTable(error: unknown): boolean {
  return error instanceof Error && (/no such table: (?:main\.)?textbook_concept(?:_alias|_card|_relation)?\b/i.test(error.message)
    || missingConceptTable(error.cause));
}

function readConceptRows(query: TextbookGraphQuery) {
  return readServerGraphRows(query).catch((error: unknown) => {
    if (missingConceptTable(error)) return null;
    throw error;
  });
}

export async function searchTextbookConcepts(query = "") {
  const key = normalizeConceptTerm(query);
  const rows = await readConceptRows({
    sql: `WITH matches AS (
      SELECT a.concept_id, MIN(CASE WHEN a.term_key=? THEN 0 ELSE 1 END) AS rank
      FROM textbook_concept_alias a WHERE ?='' OR instr(a.term_key, ?) > 0 GROUP BY a.concept_id
    ) SELECT k.id, k.name, k.scope, m.rank, COUNT(DISTINCT s.textbook_id) AS bookCount
    FROM matches m JOIN textbook_concept k ON k.id=m.concept_id
    JOIN textbook_concept_card l ON l.concept_id=k.id JOIN textbook_card c ON c.id=l.card_id
    JOIN textbook_section s ON s.id=c.section_id
    WHERE ${publishedTextbookCard("c")}
    GROUP BY k.id, k.name, k.scope, m.rank ORDER BY m.rank, k.name, k.id LIMIT 41`,
    params: [key, key, key],
  });
  if (!rows) return null;
  const ranked = summarySchema.extend({ rank: z.number(), bookCount: z.number().int().positive() }).array().parse(rows);
  const bestRank = ranked[0]?.rank;
  const matches = ranked.filter(({ rank }) => rank === bestRank);
  return { concepts: matches.slice(0, 40).map(({ id, name, scope, bookCount }) => ({ id, name, scope, bookCount })),
    truncated: matches.length > 40, match: !key ? "all" : matches[0]?.rank === 0 ? "exact" : "partial" } as const;
}

export async function readTextbookConceptLinks(cardIds: string[]) {
  const linked = new Map<string, LinkedTextbookConcept[]>();
  if (!cardIds.length) return linked;
  const rows = await readConceptRows({
    sql: `SELECT l.card_id AS cardId, k.id, k.name, l.role FROM textbook_concept_card l
      JOIN textbook_concept k ON k.id=l.concept_id
      WHERE l.card_id IN (SELECT value FROM json_each(?))
      ORDER BY CASE l.role WHEN 'definition' THEN 0 WHEN 'treatment' THEN 1 ELSE 2 END, k.name, k.id`,
    params: [JSON.stringify(cardIds)],
  });
  for (const { cardId, ...concept } of linkedConceptSchema.extend({ cardId: z.string() }).array().parse(rows ?? [])) {
    const group = linked.get(cardId);
    if (group) group.push(concept);
    else linked.set(cardId, [concept]);
  }
  return linked;
}

export async function readTextbookConcept(id: string) {
  const rows = await readConceptRows({
    sql: `SELECT k.id, k.name, k.scope, l.role, l.rationale, c.payload FROM textbook_concept k
      JOIN textbook_concept_card l ON l.concept_id=k.id JOIN textbook_card c ON c.id=l.card_id
      JOIN textbook_section s ON s.id=c.section_id WHERE k.id=? AND ${publishedTextbookCard("c")}
      ORDER BY CASE l.role WHEN 'definition' THEN 0 WHEN 'treatment' THEN 1 WHEN 'application' THEN 2 ELSE 3 END,
        s.textbook_id, s.first_page, c.page_start, c.id`,
    params: [id],
  });
  if (!rows) return { status: "unavailable" } as const;
  if (!rows.length) return { status: "not_found" } as const;
  const concept = summarySchema.parse(rows[0]);
  const sources = z.object({ role: roleSchema, rationale: z.string(), payload: z.string() }).array().parse(rows)
    .map(({ role, rationale, payload }) => ({ role, rationale, card: evidenceCardSchema.parse(JSON.parse(payload)) }));
  const [aliasRows, relationRows] = await Promise.all([
    readConceptRows({ sql: "SELECT term FROM textbook_concept_alias WHERE concept_id=? AND term_key<>? ORDER BY term_key",
      params: [id, normalizeConceptTerm(concept.name)] }),
    readConceptRows({
      sql: `SELECT a.id AS "from", a.name AS fromName, b.id AS "to", b.name AS toName, r.relation, r.rationale
        FROM textbook_concept_relation r JOIN textbook_concept a ON a.id=r.from_id JOIN textbook_concept b ON b.id=r.to_id
        WHERE (r.from_id=?1 OR r.to_id=?1) AND EXISTS (SELECT 1 FROM textbook_concept_card l
          JOIN textbook_card c ON c.id=l.card_id WHERE l.concept_id=CASE WHEN r.from_id=?1 THEN r.to_id ELSE r.from_id END
          AND ${publishedTextbookCard("c")}) ORDER BY r.from_id, r.to_id, r.relation`,
      params: [id],
    }),
  ]);
  if (!aliasRows || !relationRows) return { status: "unavailable" } as const;
  const aliases = z.object({ term: z.string() }).array().parse(aliasRows).map(({ term }) => term);
  const relations = z.object({ from: textbookConceptIdSchema, to: textbookConceptIdSchema, fromName: z.string(), toName: z.string(),
    relation: z.enum(textbookConceptRelationTypes), rationale: z.string() }).array().parse(relationRows);
  return { status: "ok", data: { ...concept, aliases, sources, relations, practice: textbookPracticeForConcept(id) } } as const;
}

export type TextbookConceptData = Extract<Awaited<ReturnType<typeof readTextbookConcept>>, { status: "ok" }>["data"];
