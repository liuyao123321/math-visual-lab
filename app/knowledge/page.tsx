import { KnowledgeSearch } from "@/components/knowledge-search";
import { listCatalogCoverIds, listServerBooks } from "@server-textbook-store";
import { listPracticeArchives } from "@practice-archive-store";

export const dynamic = "force-dynamic";

export default async function KnowledgePage({ searchParams }: { searchParams: Promise<{ preview?: string | string[] }> }) {
  const catalogCoverIds = listCatalogCoverIds();
  const [books, archives, params] = await Promise.allSettled([listServerBooks(), listPracticeArchives(), searchParams]);
  return <KnowledgeSearch catalogCoverIds={catalogCoverIds}
    serverBooks={books.status === "fulfilled" ? books.value : []} serverCatalogError={books.status === "rejected"}
    openChapterPreview={params.status === "fulfilled" && params.value.preview === "chapter-5"}
    practiceArchives={archives.status === "fulfilled" ? archives.value : []} practiceArchiveError={archives.status === "rejected"} />;
}
