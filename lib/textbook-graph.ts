import { z } from "zod";
import { readServerGraphRows } from "@server-textbook-store";
import { evidenceCardSchema, serverTextbookId, type CuratedGraphLink } from "./rag/schema";
import { publishedTextbookCard as publicCard, textbookRelationBases, textbookRelationTypes } from "./textbook-relations-ddl.mjs";
import { readTextbookConceptLinks } from "./textbook-concepts";
import { textbookPracticeForCard } from "./textbook-practice";

export type TextbookGraphQuery = { sql: string; params: (string | number)[] };

const edgeSchema = z.object({
  from: z.string(), to: z.string(), relation: z.enum(textbookRelationTypes),
  basis: z.enum(textbookRelationBases), rationale: z.string().nullable(),
});
type Edge = z.infer<typeof edgeSchema>;

function isMissingTextbookRelations(error: unknown): boolean {
  return error instanceof Error && (/no such table: (?:main\.)?textbook_relation\b/i.test(error.message)
    || isMissingTextbookRelations(error.cause));
}

async function readEdges(ids: readonly string[], limit: number, direction: "outgoing" | "both") {
  if (!ids.length) return [];
  const rows = await readServerGraphRows({
    sql: `SELECT r.from_card_id AS "from", r.to_card_id AS "to", r.relation, r.basis, r.rationale
      FROM textbook_relation r
      JOIN textbook_card a ON a.id=r.from_card_id JOIN textbook_card b ON b.id=r.to_card_id
      WHERE (r.from_card_id IN (SELECT value FROM json_each(?1))
        ${direction === "both" ? "OR r.to_card_id IN (SELECT value FROM json_each(?1))" : ""})
        AND ${publicCard("a")} AND ${publicCard("b")}
      ORDER BY CASE r.basis WHEN 'existing_tutor' THEN 0 WHEN 'checked_card_content' THEN 1 ELSE 2 END,
        r.from_card_id, r.to_card_id, r.relation
      LIMIT ?2`,
    params: [JSON.stringify(ids), limit],
  }).catch((error: unknown) => {
    if (isMissingTextbookRelations(error)) return null;
    throw error;
  });
  return rows === null ? null : edgeSchema.array().parse(rows);
}

const tutorRelations: Partial<Record<Edge["relation"], CuratedGraphLink["relation"]>> = {
  requires: "prerequisite", uses: "justification", application: "application",
  contrasts_with: "contrast", alternative_to: "alternative",
};

export async function readTextbookTutorLinks(ids: readonly string[]): Promise<CuratedGraphLink[] | undefined> {
  try {
    const edges = await readEdges(ids, 64, "outgoing");
    return edges?.flatMap(({ from, to, relation }) => {
      const tutorRelation = tutorRelations[relation];
      return tutorRelation ? [{ anchorId: from, cardId: to, relation: tutorRelation }] : [];
    });
  } catch {
    // Relationship retrieval is a supplement to the primary source search.
    return undefined;
  }
}

async function readNodes(query: TextbookGraphQuery) {
  const rows = await readServerGraphRows(query);
  return rows === null ? null : z.array(z.object({ payload: z.string() })).parse(rows).map(({ payload }) => graphNode(payload));
}

function graphNode(payload: string) {
  const { id, title, kind, sourceId, source, keywords, reviewStatus } = evidenceCardSchema.parse(JSON.parse(payload));
  return { id, title, kind, sourceId, source, keywords, reviewStatus };
}

export async function recommendTextbookGraphStarts(textbookId?: string) {
  const rows = await readServerGraphRows({
    sql: `WITH published_edges AS (
      SELECT r.from_card_id AS origin, r.to_card_id AS target
      FROM textbook_relation r
      JOIN textbook_card a ON a.id=r.from_card_id JOIN textbook_card b ON b.id=r.to_card_id
      WHERE ${publicCard("a")} AND ${publicCard("b")}
    ), neighbors AS (
      SELECT origin AS card_id, target AS neighbor FROM published_edges
      UNION
      SELECT target, origin FROM published_edges
    ), degree AS (
      SELECT card_id, COUNT(*) AS connections FROM neighbors GROUP BY card_id
    )
    SELECT c.payload, degree.connections FROM degree
    JOIN textbook_card c ON c.id=degree.card_id JOIN textbook_section s ON s.id=c.section_id
    WHERE (?1='' OR s.textbook_id=?1)
    ORDER BY degree.connections DESC, c.id LIMIT 8`,
    params: [textbookId ?? ""],
  }).catch((error: unknown) => {
    if (isMissingTextbookRelations(error)) return null;
    throw error;
  });
  if (!rows) return null;
  return z.array(z.object({ payload: z.string(), connections: z.number().int().positive() })).parse(rows)
    .map(({ payload, connections }) => ({ ...graphNode(payload), connections }));
}

const nodeId = z.string().min(1).max(80);
export const textbookGraphSearchSchema = z.object({
  query: z.string().trim().min(1).max(120),
  textbookId: z.string().regex(serverTextbookId).optional(),
  limit: z.coerce.number().int().min(1).max(40).default(20),
});
export const textbookGraphFocusSchema = z.object({
  focus: nodeId,
  depth: z.enum(["1", "2"]).default("1").transform((value) => Number(value)),
});

export async function searchTextbookGraph({ query, textbookId, limit }: z.infer<typeof textbookGraphSearchSchema>) {
  const nodes = await readNodes({
    sql: `SELECT c.payload FROM textbook_card c
      JOIN textbook_section s ON s.id=c.section_id
      WHERE ${publicCard("c")} AND (?2='' OR s.textbook_id=?2)
      AND (instr(lower(json_extract(c.payload, '$.title')), lower(?1)) > 0
        OR EXISTS (SELECT 1 FROM json_each(c.payload, '$.keywords') WHERE instr(lower(value), lower(?1)) > 0))
      ORDER BY CASE WHEN lower(json_extract(c.payload, '$.title'))=lower(?1) THEN 0
        WHEN instr(lower(json_extract(c.payload, '$.title')), lower(?1)) > 0 THEN 1 ELSE 2 END,
        CASE c.category WHEN 'knowledge' THEN 0 WHEN 'example' THEN 1 ELSE 2 END,
        s.textbook_id, s.first_page, c.page_start, c.id LIMIT ?3`,
    params: [query, textbookId ?? "", limit + 1],
  });
  return nodes && { nodes: nodes.slice(0, limit), truncated: nodes.length > limit };
}

async function readNodesById(ids: readonly string[]) {
  return readNodes({
    sql: `SELECT c.payload FROM textbook_card c WHERE c.id IN (SELECT value FROM json_each(?)) AND ${publicCard("c")}`,
    params: [JSON.stringify(ids)],
  });
}

const maxGraphNodes = 40;
const maxGraphEdges = 80;

export async function readTextbookGraph({ focus, depth }: z.infer<typeof textbookGraphFocusSchema>) {
  const roots = await readNodesById([focus]);
  if (!roots) return { status: "unavailable" } as const;
  if (!roots.length) return { status: "not_found" } as const;

  const distances = new Map([[focus, 0]]);
  const edges = new Map<string, Edge>();
  let truncated = false;
  let frontier = [focus];
  for (let distance = 1; distance <= depth && frontier.length; distance++) {
    const neighbors = await readEdges(frontier, maxGraphEdges + 1, "both");
    if (!neighbors) return { status: "unavailable" } as const;
    const next: string[] = [];
    truncated ||= neighbors.length > maxGraphEdges;
    for (const edge of neighbors.slice(0, maxGraphEdges)) {
      const key = JSON.stringify([edge.from, edge.to, edge.relation]);
      if (edges.has(key)) continue;
      const neighbor = distances.has(edge.from) ? edge.to : edge.from;
      if (edges.size >= maxGraphEdges || (!distances.has(neighbor) && distances.size >= maxGraphNodes)) {
        truncated = true;
        continue;
      }
      if (!distances.has(neighbor)) {
        distances.set(neighbor, distance);
        next.push(neighbor);
      }
      edges.set(key, edge);
    }
    frontier = next;
  }

  const related = distances.size > 1 ? await readNodesById([...distances.keys()].slice(1)) : [];
  if (!related) return { status: "unavailable" } as const;
  const concepts = await readTextbookConceptLinks([...distances.keys()]).catch((error: unknown) => {
    console.error("Textbook concept links unavailable", error);
    return null;
  });
  const nodes = [...roots, ...related].map((node) => {
    const linked = concepts?.get(node.id);
    const practice = textbookPracticeForCard(node.id, linked);
    return { ...node, distance: distances.get(node.id)!, ...(linked ? { concepts: linked } : {}),
      ...(practice.length ? { practice } : {}) };
  })
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
  const nodeIds = new Set(nodes.map(({ id }) => id));
  return { status: "ok", data: { focus, depth, nodes, truncated,
    edges: [...edges.values()].filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to)),
  } } as const;
}

export type TextbookGraphData = Extract<Awaited<ReturnType<typeof readTextbookGraph>>, { status: "ok" }>["data"];
