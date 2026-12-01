import { z } from "zod";

export const practicePdfId = /^[a-f0-9]{64}$/;

export const practiceArchiveCatalogSchema = z.array(z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/),
  title: z.string().min(1).max(160),
  subject: z.string().min(1).max(60),
  academicYear: z.string().regex(/^\d{4}-\d{4}$/),
  examType: z.enum(["期中", "期末"]),
  files: z.array(z.object({
    id: z.string().regex(practicePdfId),
    name: z.string().min(1).max(240),
    label: z.string().min(1).max(50),
    pageCount: z.number().int().positive(),
  })).length(1),
})).refine((papers) => new Set(papers.map(({ id }) => id)).size === papers.length, "试卷档案编号不能重复")
  .refine((papers) => new Set(papers.map(({ files }) => files[0]?.id)).size === papers.length, "同一份 PDF 只能收录一次");

export type PracticeArchive = z.infer<typeof practiceArchiveCatalogSchema>[number];

export function practicePdfUrl(id: string) {
  return `/api/knowledge/practice-pdf?id=${encodeURIComponent(id)}`;
}
