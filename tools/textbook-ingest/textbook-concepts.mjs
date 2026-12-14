import { readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { openTextbookDb, textbookDbPath, textbookTransaction } from "../../lib/textbook-db.mjs";
import { normalizeConceptTerm, textbookConceptId, textbookConceptRoles, textbookConceptRelationTypes, textbookConceptsDdl } from "../../lib/textbook-concepts-ddl.mjs";
import { publishedTextbookCard } from "../../lib/textbook-relations-ddl.mjs";
import { evidenceCardSchema } from "./project-schema.mjs";

const [operation, filename, ...extra] = process.argv.slice(2);
if (extra.length || !["check", "import", "export"].includes(operation) ||
    (operation === "export" && !filename?.toLowerCase().endsWith(".sql"))) {
  throw new Error("Usage: node tools/textbook-ingest/textbook-concepts.mjs check|import [concepts.json] | export <output.sql>");
}

const nonempty = (max) => z.string().trim().min(1).max(max);
const conceptId = nonempty(80).regex(textbookConceptId);
const manifestSchema = z.object({ schemaVersion: z.literal(1), concepts: z.array(z.object({
  id: conceptId, name: nonempty(100), scope: nonempty(600),
  aliases: z.array(nonempty(120)), cards: z.array(z.object({
    cardId: nonempty(80), role: z.enum(textbookConceptRoles), rationale: nonempty(400),
  }).strict()).nonempty(),
}).strict()).nonempty(), relations: z.array(z.object({ from: conceptId, to: conceptId,
  relation: z.enum(textbookConceptRelationTypes), rationale: nonempty(400),
}).strict()).default([]) }).strict();

function loadManifest() {
  const path = filename ?? new URL("../../docs/textbook-graph/concepts.json", import.meta.url);
  const { concepts, relations } = manifestSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  const outgoing = new Map();
  const relationKeys = new Set();
  const declared = new Set(concepts.map(({ id }) => id));
  for (const { from, to, relation, rationale } of relations) {
    const key = JSON.stringify([from, to, relation]);
    if (from === to || !declared.has(from) || !declared.has(to) || relationKeys.has(key)) throw new Error(`概念关系重复或端点无效：${key}`);
    relationKeys.add(key);
    if (!outgoing.has(from)) outgoing.set(from, []);
    outgoing.get(from).push({ to, relation, rationale });
  }
  const ids = new Set();
  return concepts.map(({ id, name, scope, aliases, cards }) => {
    if (ids.has(id)) throw new Error(`概念编号重复：${id}`);
    ids.add(id);
    const terms = new Map();
    for (const term of [name, ...aliases]) {
      const key = normalizeConceptTerm(term);
      if (!key || key.length > 120 || terms.has(key)) throw new Error(`概念 ${id} 的别名重复或无效：${term}`);
      terms.set(key, term);
    }
    if (new Set(cards.map(({ cardId }) => cardId)).size !== cards.length) throw new Error(`概念 ${id} 的教材卡片重复。`);
    if (!cards.some(({ role }) => role === "definition" || role === "treatment")) throw new Error(`概念 ${id} 缺少定义或讲解卡片。`);
    return { id, name, scope, terms: [...terms], cards, relations: outgoing.get(id) ?? [] };
  });
}

function verifyCards(db, concepts) {
  const ids = [...new Set(concepts.flatMap(({ cards }) => cards.map(({ cardId }) => cardId)))];
  const available = new Map(db.prepare(`SELECT c.id, c.payload FROM textbook_card c
    WHERE c.id IN (SELECT value FROM json_each(?)) AND ${publishedTextbookCard("c")}`).all(JSON.stringify(ids))
    .map(({ id, payload }) => [id, evidenceCardSchema.parse(JSON.parse(payload))]));
  for (const concept of concepts) for (const { cardId, role } of concept.cards) {
    const card = available.get(cardId);
    if (!card || card.id !== cardId || !("category" in card.source)) throw new Error(`概念 ${concept.id} 的教材卡片缺失或未核对：${cardId}`);
    const knowledge = card.source.category === "knowledge";
    if ((!knowledge && ["definition", "treatment"].includes(role)) || (knowledge && role === "example")) {
      throw new Error(`概念 ${concept.id} 的教材卡片类型不符合 ${role}：${cardId}`);
    }
  }
  return available.size;
}

const conceptInsert = "INSERT INTO textbook_concept (id, name, scope) VALUES";
const conceptUpdate = `ON CONFLICT(id) DO UPDATE SET name=excluded.name, scope=excluded.scope
  WHERE textbook_concept.name IS NOT excluded.name OR textbook_concept.scope IS NOT excluded.scope`;
const termInsert = "INSERT INTO textbook_concept_alias (concept_id, term_key, term) VALUES";
const termUpdate = `ON CONFLICT(concept_id, term_key) DO UPDATE SET term=excluded.term
  WHERE textbook_concept_alias.term IS NOT excluded.term`;
const cardInsert = "INSERT INTO textbook_concept_card (concept_id, card_id, role, rationale) VALUES";
const cardUpdate = `ON CONFLICT(concept_id, card_id) DO UPDATE SET role=excluded.role, rationale=excluded.rationale
  WHERE textbook_concept_card.role IS NOT excluded.role OR textbook_concept_card.rationale IS NOT excluded.rationale`;
const relationInsert = "INSERT INTO textbook_concept_relation (from_id, to_id, relation, rationale) VALUES";
const relationUpdate = `ON CONFLICT(from_id, to_id, relation) DO UPDATE SET rationale=excluded.rationale
  WHERE textbook_concept_relation.rationale IS NOT excluded.rationale`;

function importConcepts(db, concepts) {
  const writeConcept = db.prepare(`${conceptInsert} (?,?,?) ${conceptUpdate}`);
  const writeTerm = db.prepare(`${termInsert} (?,?,?) ${termUpdate}`);
  const writeCard = db.prepare(`${cardInsert} (?,?,?,?) ${cardUpdate}`);
  const writeRelation = db.prepare(`${relationInsert} (?,?,?,?) ${relationUpdate}`);
  const removeOldTerms = db.prepare("DELETE FROM textbook_concept_alias WHERE concept_id=? AND term_key NOT IN (SELECT value FROM json_each(?))");
  const removeOldCards = db.prepare("DELETE FROM textbook_concept_card WHERE concept_id=? AND card_id NOT IN (SELECT value FROM json_each(?))");
  const removeOldRelations = db.prepare("DELETE FROM textbook_concept_relation WHERE from_id=? AND json_array(to_id, relation) NOT IN (SELECT json(value) FROM json_each(?))");
  for (const { id, name, scope, terms, cards } of concepts) {
    writeConcept.run(id, name, scope);
    for (const [key, term] of terms) writeTerm.run(id, key, term);
    for (const { cardId, role, rationale } of cards) writeCard.run(id, cardId, role, rationale);
    removeOldTerms.run(id, JSON.stringify(terms.map(([key]) => key)));
    removeOldCards.run(id, JSON.stringify(cards.map(({ cardId }) => cardId)));
  }
  for (const { id, relations } of concepts) {
    for (const { to, relation, rationale } of relations) writeRelation.run(id, to, relation, rationale);
    removeOldRelations.run(id, JSON.stringify(relations.map(({ to, relation }) => [to, relation])));
  }
}

const sqlValue = (value) => `'${value.replaceAll("'", "''")}'`;

function exportConcepts(concepts) {
  const lines = [textbookConceptsDdl];
  const insert = (prefix, values, suffix) => `${prefix} (${values.map(sqlValue).join(",")}) ${suffix};`;
  for (const { id, name, scope, terms, cards } of concepts) {
    lines.push(insert(conceptInsert, [id, name, scope], conceptUpdate));
    for (const [key, term] of terms) lines.push(insert(termInsert, [id, key, term], termUpdate));
    for (const { cardId, role, rationale } of cards) lines.push(insert(cardInsert, [id, cardId, role, rationale], cardUpdate));
    lines.push(`DELETE FROM textbook_concept_alias WHERE concept_id=${sqlValue(id)} AND term_key NOT IN (${terms.map(([key]) => sqlValue(key)).join(",")});`);
    lines.push(`DELETE FROM textbook_concept_card WHERE concept_id=${sqlValue(id)} AND card_id NOT IN (${cards.map(({ cardId }) => sqlValue(cardId)).join(",")});`);
  }
  for (const { id, relations } of concepts) {
    for (const { to, relation, rationale } of relations) lines.push(insert(relationInsert, [id, to, relation, rationale], relationUpdate));
    const keys = sqlValue(JSON.stringify(relations.map(({ to, relation }) => [to, relation])));
    lines.push(`DELETE FROM textbook_concept_relation WHERE from_id=${sqlValue(id)} AND json_array(to_id, relation) NOT IN (SELECT json(value) FROM json_each(${keys}));`);
  }
  writeFileSync(filename, [...lines, ""].join("\n"), { flag: "wx" });
}

function readConcepts(db) {
  const terms = db.prepare("SELECT term_key, term FROM textbook_concept_alias WHERE concept_id=? ORDER BY term_key");
  const cards = db.prepare("SELECT card_id AS cardId, role, rationale FROM textbook_concept_card WHERE concept_id=? ORDER BY card_id");
  const relations = db.prepare("SELECT to_id AS \"to\", relation, rationale FROM textbook_concept_relation WHERE from_id=? ORDER BY to_id, relation");
  return db.prepare("SELECT id, name, scope FROM textbook_concept ORDER BY id").all().map((concept) => ({ ...concept,
    terms: terms.all(concept.id).map(({ term_key, term }) => [term_key, term]), cards: cards.all(concept.id), relations: relations.all(concept.id),
  }));
}

const path = textbookDbPath();
const existing = openTextbookDb(path);
if (!existing) throw new Error(`找不到教材数据库：${path}`);
if (operation === "import") existing.close();
const db = operation === "import" ? openTextbookDb(path, true) : existing;
try {
  const concepts = operation === "export" ? readConcepts(db) : loadManifest();
  let sourceCards;
  let changed;
  if (operation === "import") {
    textbookTransaction(db, () => {
      sourceCards = verifyCards(db, concepts);
      const before = db.prepare("SELECT total_changes() AS n").get().n;
      importConcepts(db, concepts);
      changed = db.prepare("SELECT total_changes() AS n").get().n - before;
    });
  } else {
    sourceCards = verifyCards(db, concepts);
    if (operation === "export") exportConcepts(concepts);
  }
  console.log(JSON.stringify({ operation, concepts: concepts.length, terms: concepts.reduce((count, concept) => count + concept.terms.length, 0),
    mappings: concepts.reduce((count, concept) => count + concept.cards.length, 0), sourceCards,
    relations: concepts.reduce((count, concept) => count + concept.relations.length, 0), changed }));
} finally {
  db.close();
}
