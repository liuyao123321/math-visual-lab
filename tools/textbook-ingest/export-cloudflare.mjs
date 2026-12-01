import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { openTextbookDb, textbookDbPath } from "../../lib/textbook-db.mjs";
import { evidenceCardSchema } from "./project-schema.mjs";

const [bookId, outputPath] = process.argv.slice(2);
if (!bookId || !outputPath || !outputPath.toLowerCase().endsWith(".sql") || process.argv.length !== 4) {
  throw new Error("Usage: node tools/textbook-ingest/export-cloudflare.mjs <textbook ID> <output.sql>");
}

const db = openTextbookDb();
if (!db) throw new Error("Textbook database not found: " + textbookDbPath());

function upsert(table, rows) {
  return rows.map((row) => {
    const columns = Object.keys(row);
    const values = Object.values(row).map((value) =>
      typeof value === "number" ? String(value) : "'" + value.replaceAll("'", "''") + "'");
    const update = columns.slice(1).map((column) => `${column}=excluded.${column}`).join(", ");
    return `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${values.join(", ")}) ON CONFLICT(id) DO UPDATE SET ${update};`;
  }).join("\n");
}

try {
  db.exec("BEGIN");
  const book = db.prepare("SELECT id, title, subject, page_count FROM textbook WHERE id=?").get(bookId);
  if (!book) throw new Error("Unknown textbook: " + bookId);
  const sections = db.prepare(`
    SELECT s.id, s.textbook_id, s.title, s.first_page, s.last_page FROM textbook_section s
    WHERE s.textbook_id=? AND EXISTS (SELECT 1 FROM textbook_card c WHERE c.section_id=s.id)
    ORDER BY s.first_page
  `).all(bookId);
  const sectionsById = new Map(sections.map((section) => [section.id, section]));
  const cards = db.prepare(`
    SELECT c.id, c.section_id, c.page_start, c.page_end, c.category, c.payload
    FROM textbook_card c JOIN textbook_section s ON s.id=c.section_id
    WHERE s.textbook_id=? ORDER BY s.first_page, c.page_start, c.id
  `).all(bookId);
  if (!cards.length) throw new Error("Textbook has no reviewed cards: " + bookId);
  for (const row of cards) {
    const card = evidenceCardSchema.parse(JSON.parse(row.payload));
    const section = sectionsById.get(row.section_id);
    const source = card.source;
    const anchored = source.kind === "textbook_pdf" ? source.pageNumber === row.page_start && source.pageEnd === row.page_end
      : source.kind === "textbook_docx" && row.page_start === section.first_page && row.page_end === section.first_page;
    if (card.id !== row.id || card.sourceId !== section.id || !anchored ||
      card.source.textbookId !== bookId || card.source.title !== book.title || card.source.section !== section.title ||
      card.source.category !== row.category ||
      row.page_start < section.first_page || row.page_end > section.last_page) {
      throw new Error("Inconsistent textbook provenance: " + row.id);
    }
    // The parsed shape excludes any fields outside the public evidence schema.
    row.payload = JSON.stringify(card);
  }
  db.exec("COMMIT");
  const schema = readFileSync(new URL("./cloudflare-schema.sql", import.meta.url), "utf8");
  const output = resolve(outputPath);
  writeFileSync(output, [
    schema, upsert("textbook", [book]), upsert("textbook_section", sections), upsert("textbook_card", cards), "",
  ].join("\n"), { flag: "wx" });
  console.log(JSON.stringify({ output, bookId, sections: sections.length, cards: cards.length }));
} finally {
  db.close();
}
