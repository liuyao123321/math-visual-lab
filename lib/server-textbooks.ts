import { z } from "zod";
import { evidenceCardSchema, serverTextbookId } from "./rag/schema";

export const serverBookSchema = z.object({
  id: z.string().regex(serverTextbookId),
  title: z.string().min(1).max(180), subject: z.string().min(1).max(40),
  count: z.number().int().positive(), pageCount: z.number().int().positive(),
  hasCover: z.boolean().optional(),
});
export type ServerBook = z.infer<typeof serverBookSchema>;
export const serverBookCardsSchema = z.array(evidenceCardSchema);

const publicTextbookCovers = new Set([
  "db-book-engineering-analysis-1",
  "db-book-engineering-analysis-2",
  "db-book-linear-algebra-geometry",
  "db-book-probability-statistics-5",
]);

export function publicTextbookCoverUrl(id: string) {
  return publicTextbookCovers.has(id) ? `/textbook-covers/${id}.jpg` : undefined;
}

export function textbookCoverUrl(id: string) {
  return publicTextbookCoverUrl(id) ?? `/api/knowledge/textbook/cover?id=${encodeURIComponent(id)}`;
}

export const serverBookListSql = `
  SELECT b.id, b.title, b.subject, b.page_count AS pageCount, COUNT(c.id) AS count
  FROM textbook b JOIN textbook_section s ON s.textbook_id=b.id
  JOIN textbook_card c ON c.section_id=s.id GROUP BY b.id ORDER BY b.title, b.id
`;

export function serverCardsQuery(ids: string[] | undefined, evidenceOnly: boolean) {
  return {
    sql: `
      SELECT c.payload FROM textbook_card c JOIN textbook_section s ON s.id=c.section_id
      WHERE (?=0 OR c.category!='exercise')
      ${ids ? `AND s.textbook_id IN (${ids.map(() => "?").join(",")})` : ""}
      ORDER BY s.textbook_id, s.first_page, c.page_start, c.id
    `,
    params: [evidenceOnly ? 1 : 0, ...(ids ?? [])],
  };
}
