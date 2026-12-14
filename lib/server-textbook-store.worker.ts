import { env } from "cloudflare:workers";
import { cachePublicCards } from "./rag/card-cache";
import { publicTextbookCoverUrl, serverBookCardsSchema, serverBookListSql, serverBookSchema, serverCardsQuery } from "./server-textbooks";
import type { TextbookGraphQuery } from "./textbook-graph";

export function listCatalogCoverIds(): string[] {
  return [];
}

export async function listServerBooks() {
  const db = env.TEXTBOOK_DB;
  if (!db) return [];
  const { results } = await db.prepare(serverBookListSql).all();
  return serverBookSchema.array().parse(results).map((book) => ({
    ...book, hasCover: Boolean(publicTextbookCoverUrl(book.id)),
  }));
}

export async function readServerBookCover(): Promise<null> {
  return null;
}

export const readServerCards = cachePublicCards(async (ids, evidenceOnly = false) => {
  const db = env.TEXTBOOK_DB;
  if (!db || (ids && !ids.length)) return [];
  const { sql, params } = serverCardsQuery(ids, evidenceOnly);
  const { results } = await db.prepare(sql).bind(...params).all<{ payload: string }>();
  return serverBookCardsSchema.parse(results.map(({ payload }) => JSON.parse(payload)));
});

export async function readServerGraphRows({ sql, params }: TextbookGraphQuery): Promise<unknown[] | null> {
  const db = env.TEXTBOOK_DB;
  if (!db) return null;
  const { results } = await db.prepare(sql).bind(...params).all();
  return results;
}
