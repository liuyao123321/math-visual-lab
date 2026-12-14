declare module "@server-textbook-store" {
  export function listCatalogCoverIds(): string[];
  export function listServerBooks(): Promise<import("../lib/server-textbooks").ServerBook[]>;
  export function readServerBookCover(id: string): Promise<ArrayBuffer | null>;
  export function readServerCards(ids?: string[], evidenceOnly?: boolean): Promise<import("../lib/rag/schema").EvidenceCard[]>;
  export function readServerGraphRows(query: import("../lib/textbook-graph").TextbookGraphQuery): Promise<unknown[] | null>;
}
