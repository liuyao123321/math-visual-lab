import { env } from "cloudflare:workers";
import { serverBookCardsSchema, serverBookListSql, serverBookSchema, serverCardsQuery } from "./server-textbooks";

export function listCatalogCoverIds(): string[] {
  return [];
}

export async function listServerBooks() {
  const db = env.TEXTBOOK_DB;
  if (!db) return [];
  const { results } = await db.prepare(serverBookListSql).all();
  return serverBookSchema.array().parse(results);
}

export async function readServerBookCover(): Promise<null> {
  return null;
}

export async function readServerCards(ids?: string[], evidenceOnly = false) {
  const db = env.TEXTBOOK_DB;
  if (!db || (ids && !ids.length)) return [];
  const { sql, params } = serverCardsQuery(ids, evidenceOnly);
  const { results } = await db.prepare(sql).bind(...params).all<{ payload: string }>();
  return serverBookCardsSchema.parse(results.map(({ payload }) => JSON.parse(payload)));
}
