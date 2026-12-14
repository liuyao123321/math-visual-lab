import { existsSync, readFileSync, statSync } from "node:fs";
import { cachePublicCards } from "./rag/card-cache";
import { dirname, join } from "node:path";
import { openTextbookDb, textbookDbPath } from "./textbook-db.mjs";
import { availableTextbooks } from "./textbooks";
import { publicTextbookCoverUrl, serverBookCardsSchema, serverBookListSql, serverBookSchema, serverCardsQuery } from "./server-textbooks";
import type { TextbookGraphQuery } from "./textbook-graph";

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
      .map((book) => ({
        ...book, hasCover: Boolean(publicTextbookCoverUrl(book.id)) || existsSync(coverPath(book.id)),
      }));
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

function textbookRevision() {
  const path = textbookDbPath();
  return [path, path + "-wal"].map((file) => {
    const stat = statSync(file, { throwIfNoEntry: false, bigint: true });
    return [file, stat?.ino, stat?.mtimeNs, stat?.size].join(":");
  }).join("|");
}

export const readServerCards = cachePublicCards(async (ids, evidenceOnly = false) => {
  if (ids && !ids.length) return [];
  const db = openTextbookDb();
  if (!db) return [];
  try {
    const { sql, params } = serverCardsQuery(ids, evidenceOnly);
    const rows = db.prepare(sql).all(...params);
    return serverBookCardsSchema.parse(rows.map((row) => JSON.parse(String(row.payload))));
  } finally { db.close(); }
}, textbookRevision);

export async function readServerGraphRows({ sql, params }: TextbookGraphQuery): Promise<unknown[] | null> {
  const db = openTextbookDb();
  if (!db) return null;
  try {
    return db.prepare(sql).all(...params);
  } finally { db.close(); }
}
