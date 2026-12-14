import { readFileSync, writeFileSync } from "node:fs";
import { openTextbookDb, textbookDbPath, textbookTransaction } from "../../lib/textbook-db.mjs";
import { textbookRelationBases, textbookRelationsDdl, textbookRelationTypes, textbookRelationUpsert } from "../../lib/textbook-relations-ddl.mjs";

const [operation, filename, ...extra] = process.argv.slice(2);
if (extra.length || !["check", "import", "export"].includes(operation) ||
    (operation === "export" && !filename?.toLowerCase().endsWith(".sql"))) {
  throw new Error("Usage: node tools/textbook-ingest/textbook-relations.mjs check|import [audit.json] | export <output.sql>");
}

const columns = "from_card_id, to_card_id, relation, basis, rationale";
const legacyTypes = new Map([["prerequisite", "requires"], ["justification", "uses"],
  ["alternative", "alternative_to"], ["contrast", "contrasts_with"]]);

function loadRelations() {
  const audit = JSON.parse(readFileSync(filename ?? new URL("../../docs/textbook-graph/relationships.json", import.meta.url), "utf8"));
  if (audit.schemaVersion !== 1 || !Array.isArray(audit.edges)) throw new Error("无效的教材关系审计文件。");
  const relations = new Map();
  for (const edge of audit.edges) {
    if (!textbookRelationBases.includes(edge.basis)) continue;
    const { from, to, basis } = edge;
    const relation = legacyTypes.get(edge.relation) ?? edge.relation;
    const rationale = edge.rationale ?? null;
    if (!from || !to || from === to || !textbookRelationTypes.includes(relation) ||
        (rationale !== null && (typeof rationale !== "string" || !rationale.trim() || rationale.length > 1000)) ||
        (basis === "checked_card_content" && rationale === null)) {
      throw new Error(`无效的教材关系：${from} → ${to} (${relation})`);
    }
    const key = JSON.stringify([from, to, relation]);
    const previous = relations.get(key);
    if (previous && previous.basis === basis && previous.rationale !== rationale) throw new Error(`关系依据冲突：${key}`);
    if (!previous || basis === "checked_card_content" || (basis === "existing_tutor" && previous.basis === "existing_reader")) {
      relations.set(key, { from, to, relation, basis, rationale });
    }
  }
  if (!relations.size) throw new Error("审计文件没有可入库的教材关系。");
  return [...relations.values()];
}

function importRelations(db, relations) {
  const cards = new Map(db.prepare(`
    SELECT c.id, s.textbook_id AS textbookId FROM textbook_card c JOIN textbook_section s ON s.id=c.section_id
    WHERE json_extract(c.payload, '$.reviewStatus') IN ('source_checked', 'teacher_reviewed')
      AND json_extract(c.payload, '$.source.kind') IN ('textbook_pdf', 'textbook_docx')
  `).all().map(({ id, textbookId }) => [id, textbookId]));
  const missing = new Set(relations.flatMap(({ from, to }) => [from, to]).filter((id) => !cards.has(id)));
  if (missing.size) throw new Error(`关系端点缺失或未核对：${[...missing].join("、")}`);
  const crossBook = relations.filter(({ from, to }) => cards.get(from) !== cards.get(to)).length;
  let changed = 0;
  if (operation === "import") {
    const insert = db.prepare(`INSERT INTO textbook_relation (${columns}) VALUES (?, ?, ?, ?, ?) ${textbookRelationUpsert}`);
    for (const { from, to, relation, basis, rationale } of relations) {
      changed += Number(insert.run(from, to, relation, basis, rationale).changes);
    }
  }
  return { operation, publishedCards: cards.size, relations: relations.length, crossBook, changed };
}

const relations = operation === "export" ? null : loadRelations();
const path = textbookDbPath();
const existing = openTextbookDb(path);
if (!existing) throw new Error(`找不到教材数据库：${path}`);
if (operation === "import") existing.close();
const db = operation === "import" ? openTextbookDb(path, true) : existing;
try {
  if (operation === "export") {
    const rows = db.prepare(`SELECT ${columns} FROM textbook_relation ORDER BY from_card_id, to_card_id, relation`).all();
    const sqlValue = (value) => value === null ? "NULL" : `'${value.replaceAll("'", "''")}'`;
    const inserts = rows.map((row) => `INSERT INTO textbook_relation (${columns}) VALUES (${Object.values(row).map(sqlValue).join(", ")}) ${textbookRelationUpsert};`);
    writeFileSync(filename, [textbookRelationsDdl, ...inserts, ""].join("\n"), { flag: "wx" });
    console.log(JSON.stringify({ operation, output: filename, relations: rows.length }));
  } else if (operation === "import") {
    let result;
    textbookTransaction(db, () => { result = importRelations(db, relations); });
    console.log(JSON.stringify(result));
  } else {
    console.log(JSON.stringify(importRelations(db, relations)));
  }
} finally {
  db.close();
}
