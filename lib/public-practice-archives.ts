import data from "@/data/practice/public-archives.json";
import { practiceArchiveCatalogSchema } from "./practice-archive";

export const publicPracticeArchives = practiceArchiveCatalogSchema.parse(data);
const publishedPdfIds = new Set(publicPracticeArchives.flatMap(({ files }) => files.map(({ id }) => id)));

export function publicPracticePdfUrl(id: string) {
  return publishedPdfIds.has(id) ? `/practice-archive/${id}.pdf` : undefined;
}
