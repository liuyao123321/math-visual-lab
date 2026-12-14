import { KnowledgeSearch } from "@/components/knowledge-search";
import { listCatalogCoverIds, listServerBooks } from "@server-textbook-store";
import { listPracticeArchives } from "@practice-archive-store";
import { textbookCardId } from "@/lib/textbook-links";
import { serverTextbookId } from "@/lib/rag/schema";

export const dynamic = "force-dynamic";

export default async function KnowledgePage({ searchParams }: { searchParams: Promise<{ preview?: string | string[]; book?: string; entry?: string }> }) {
  const catalogCoverIds = listCatalogCoverIds();
  const [books, archives, params] = await Promise.allSettled([listServerBooks(), listPracticeArchives(), searchParams]);
  const requested = params.status === "fulfilled" ? params.value : undefined;
  const initialBookId = typeof requested?.book === "string" && serverTextbookId.test(requested.book) ? requested.book : undefined;
  const entry = textbookCardId(requested?.entry);
  return <KnowledgeSearch key={entry ?? initialBookId} catalogCoverIds={catalogCoverIds}
    serverBooks={books.status === "fulfilled" ? books.value : []} serverCatalogError={books.status === "rejected"}
    openChapterPreview={requested?.preview === "chapter-5"} initialBookId={initialBookId}
    initialEntryId={initialBookId && entry?.startsWith(initialBookId + ":") ? entry : undefined}
    practiceArchives={archives.status === "fulfilled" ? archives.value : []} practiceArchiveError={archives.status === "rejected"} />;
}
