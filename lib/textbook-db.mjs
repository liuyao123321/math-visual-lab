import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { textbookRelationsDdl } from "./textbook-relations-ddl.mjs";
import { textbookConceptsDdl } from "./textbook-concepts-ddl.mjs";

export function textbookDbPath() {
  return resolve(process.env.MATHLAB_TEXTBOOK_DB || ".local-server/textbooks.sqlite");
}

const ddl = `
CREATE TABLE IF NOT EXISTS textbook (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL, edition TEXT NOT NULL,
  file_name TEXT NOT NULL, sha256 TEXT NOT NULL, page_count INTEGER NOT NULL,
  permission_note TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS textbook_section (
  id TEXT PRIMARY KEY, textbook_id TEXT NOT NULL REFERENCES textbook(id),
  title TEXT NOT NULL, first_page INTEGER NOT NULL, last_page INTEGER NOT NULL,
  UNIQUE(textbook_id, first_page)
) STRICT;
CREATE TABLE IF NOT EXISTS textbook_candidate (
  id TEXT PRIMARY KEY, section_id TEXT NOT NULL REFERENCES textbook_section(id),
  page_start INTEGER NOT NULL, page_end INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload))
) STRICT;
CREATE TABLE IF NOT EXISTS textbook_card (
  id TEXT PRIMARY KEY, section_id TEXT NOT NULL REFERENCES textbook_section(id),
  page_start INTEGER NOT NULL, page_end INTEGER NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('knowledge','example','exercise')),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  reviewed_at TEXT NOT NULL, reviewer TEXT NOT NULL, review_note TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS textbook_card_section ON textbook_card(section_id, page_start, id);
${textbookRelationsDdl}
${textbookConceptsDdl}
`;

export function openTextbookDb(filename = textbookDbPath(), writable = false) {
  if (!writable && !existsSync(filename)) return null;
  if (writable) mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename, { readOnly: !writable, enableForeignKeyConstraints: true });
  try {
    db.exec("PRAGMA busy_timeout=3000;");
    if (writable) {
      db.exec("PRAGMA journal_mode=WAL;");
      db.exec(ddl);
    }
    return db;
  } catch (error) { db.close(); throw error; }
}

/** @param {import("node:sqlite").DatabaseSync} db @param {() => void} run */
export function textbookTransaction(db, run) {
  db.exec("BEGIN IMMEDIATE");
  try { run(); db.exec("COMMIT"); }
  catch (error) { db.exec("ROLLBACK"); throw error; }
}
