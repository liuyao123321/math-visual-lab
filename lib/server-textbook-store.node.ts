import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { openTextbookDb, textbookDbPath } from "./textbook-db.mjs";
import { availableTextbooks } from "./textbooks";
import { serverBookCardsSchema, serverBookListSql, serverBookSchema, serverCardsQuery } from "./server-textbooks";

function coverPath(id: string) {
  return join(dirname(textbookDbPath()), "textbook-covers", `${id}.jpg`);
}

export function listCatalogCoverIds() {
  return availableTextbooks.filter(({ id }) => existsSync(coverPath(id))).map(({ id }) => id);
}

export async function listServerBooks() {
  const db = openTextbookDb();
  if (!db) return [];
  try {
    return serverBookSchema.array().parse(db.prepare(serverBookListSql).all())
      .map((book) => existsSync(coverPath(book.id)) ? { ...book, hasCover: true } : book);
  } finally { db.close(); }
}

export async function readServerBookCover(id: string): Promise<ArrayBuffer | null> {
  if (!availableTextbooks.some((book) => book.id === id)) {
    const books = await listServerBooks();
    if (!books.some((book) => book.id === id && book.hasCover)) return null;
  }
  try {
    return Uint8Array.from(readFileSync(coverPath(id))).buffer;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function readServerCards(ids?: string[], evidenceOnly = false) {
  if (ids && !ids.length) return [];
  const db = openTextbookDb();
  if (!db) return [];
  try {
    const { sql, params } = serverCardsQuery(ids, evidenceOnly);
    const rows = db.prepare(sql).all(...params);
    return serverBookCardsSchema.parse(rows.map((row) => JSON.parse(String(row.payload))));
  } finally { db.close(); }
}
