import { basename, dirname, join, resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { z } from "zod";
import { extractionHash, inputFile, json, loadBatch, save, verifyExtraction } from "./common.mjs";

const [outputArg, sectionsArg, ...batchArgs] = process.argv.slice(2);
if (!outputArg || !sectionsArg || !batchArgs.length) {
  throw new Error("用法：node tools/textbook-ingest/export-local-ocr.mjs <输出JSON> <章节定位JSON> <批次目录...>");
}

const sections = z.array(z.object({ page: z.number().int().positive(), title: z.string().min(1).max(150) })).min(1)
  .parse(await json(sectionsArg));
if (sections[0].page !== 1 || sections.some((section, index) => index > 0 && section.page <= sections[index - 1].page)) {
  throw new Error("章节定位须从 PDF 第 1 页开始，并按页码严格递增。");
}

const byPage = new Map();
const firstBatch = await loadBatch(batchArgs[0]);
const sourcePath = inputFile(firstBatch);
let fingerprint;
for (const directory of batchArgs) {
  const batch = await loadBatch(directory);
  if (batch.manifest.textbookId !== firstBatch.manifest.textbookId || inputFile(batch) !== sourcePath) throw new Error("批次须属于同一本教材。");
  const { state, pages } = await verifyExtraction(batch);
  const hash = extractionHash(state);
  if (fingerprint && fingerprint !== hash) throw new Error("批次 PDF 指纹不一致。");
  fingerprint = hash;
  for (const page of pages) {
    if (byPage.has(page.number)) throw new Error("重复页码 " + page.number);
    const text = page.blocks.map((block) => block.text).join("\n").trim();
    if (page.status !== "extracted" || text.length < 20) throw new Error("尚无可索引文字的 PDF 页 " + page.number);
    byPage.set(page.number, text);
  }
}
const pages = [];
let sectionIndex = 0;
for (let number = 1; number <= byPage.size; number++) {
  const text = byPage.get(number);
  if (text === undefined) throw new Error("批次缺少 PDF 页 " + number);
  while (sections[sectionIndex + 1]?.page <= number) sectionIndex++;
  pages.push({ pageNumber: number, section: sections[sectionIndex].title, text });
}
if (sections.at(-1).page > pages.length) throw new Error("章节超出导入页码。");

// Derive a stable UUID-shaped ID from the source hash without changing the local library format.
const hex = fingerprint.slice(0, 32);
const stableId = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
const output = resolve(outputArg);
await mkdir(dirname(output), { recursive: true });
await save(output, {
  id: "local-pdf-" + stableId,
  title: firstBatch.manifest.title,
  fileName: basename(sourcePath),
  subject: firstBatch.manifest.subject,
  fingerprint,
  createdAt: new Date().toISOString(),
  allowAiUse: false,
  ocrDraft: true,
  pages,
});
console.log("已生成本机 OCR 索引：" + join(dirname(output), basename(output)));
console.log(pages.length + " 页，" + sections.length + " 个目录分组");
