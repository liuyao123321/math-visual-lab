import { mkdir, rmdir } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { digest, json, main, root, save, verifyExtraction } from "./common.mjs";
import { importedMultipleChoicePracticeSchema, importedPracticeSchema } from "./project-schema.mjs";

const reviewSchema = z.object({
  pdfSha256: z.string().regex(/^[0-9a-f]{64}$/),
  reviewedBy: z.string().trim().min(1),
  questions: z.array(z.unknown()).min(1).max(500),
}).strict();

await main("import-practice", "node tools/textbook-ingest/import-practice.mjs <批次目录> [--apply]", async (context, args) => {
  if (args.length && !(args.length === 1 && args[0] === "--apply")) throw new Error("唯一可选参数是 --apply。");
  const { manifest, file } = context;
  const apply = args.includes("--apply");
  if (apply && manifest.demo) throw new Error("演示批次只允许预检。");
  const { state, pages } = await verifyExtraction(context);
  if (!state.pdfSha256) throw new Error("试卷专项模拟入库目前使用 PDF 原卷及页码。");
  const review = reviewSchema.parse(await json(file("reviewed-practice.json")));
  if (review.pdfSha256 !== state.pdfSha256) throw new Error("复核记录与原始 PDF 指纹不一致。");
  if (review.reviewedBy === manifest.preparedBy) throw new Error("请由另一位同学复核试题。");
  const [entry] = importedMultipleChoicePracticeSchema.parse([{
    id: manifest.batchId,
    source: `${manifest.title} · ${manifest.section}`.slice(0, 200),
    paper: { title: manifest.title.slice(0, 100), rationale: manifest.coverage, questions: review.questions },
  }]);
  const availablePages = new Set(pages.map((page) => page.number));
  for (const question of entry.paper.questions) {
    if (question.subject !== manifest.subject) throw new Error(`题号 ${question.id} 的学科与批次清单不一致。`);
    if (!question.sourcePages || new Set(question.sourcePages).size !== question.sourcePages.length
      || question.sourcePages.some((page) => !availablePages.has(page))) throw new Error(`题号 ${question.id} 的 PDF 页码缺失、重复或超出批次范围。`);
  }
  await save(file("practice-entry.json"), entry);
  if (!apply) { console.log(`已校验 ${entry.paper.questions.length} 道题，预检结果保存为 practice-entry.json。`); return; }

  const catalog = path.join(root, "data/practice/papers.json");
  const lock = `${catalog}.lock`;
  await mkdir(lock);
  try {
    const entries = importedPracticeSchema.parse(await json(catalog));
    const existing = entries.find(({ id }) => id === entry.id);
    if (existing) {
      if (digest(existing) !== digest(entry)) throw new Error("已有同批次编号的不同内容，请分配新的批次编号。");
      console.log("该批次已入库。");
      return;
    }
    await save(catalog, [...entries, entry]);
    console.log(`已向项目题库写入 ${entry.paper.questions.length} 道题。`);
  } finally { await rmdir(lock); }
});
