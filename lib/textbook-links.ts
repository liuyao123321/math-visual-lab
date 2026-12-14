import { serverTextbookId, type EvidenceCard } from "./rag/schema";
import { pageRangeLabel } from "./textbook-cards";

export function textbookCardId(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 80) return;
  const separator = value.indexOf(":");
  if (separator < 0 || separator === value.length - 1 || !serverTextbookId.test(value.slice(0, separator))) return;
  return value;
}

export function textbookCardHref(id: string) {
  return "/knowledge?" + new URLSearchParams({ book: id.split(":", 1)[0], entry: id }).toString();
}

export function textbookGraphHref(id: string) {
  return "/knowledge/graph?" + new URLSearchParams({ focus: id }).toString();
}

export function textbookConceptHref(id: string, from?: string) {
  return "/knowledge/concepts?" + new URLSearchParams({ id, ...(from ? { from } : {}) }).toString();
}

export function textbookSourceLocation(source: EvidenceCard["source"]) {
  if (!("kind" in source)) return "";
  if (source.kind === "textbook_pdf") return `PDF 第 ${pageRangeLabel(source.pageNumber, source.pageEnd)} 页`;
  if (source.kind === "textbook_docx") return `补充讲义图 ${source.images.join("、")}`;
  return "";
}
