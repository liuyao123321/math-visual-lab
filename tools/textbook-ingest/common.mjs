import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { z } from "zod";

export const root = fileURLToPath(new URL("../../", import.meta.url));
export const targets = {
  "derivatives.json": path.join(root, "data/knowledge/derivatives.json"),
  "textbooks.json": path.join(root, "data/knowledge/textbooks.json"),
  "vectors.json": path.join(root, "data/rag-index/vectors.json"),
};
export const sha256 = (value) => createHash("sha256").update(value).digest("hex");
export const digest = (value) => sha256(JSON.stringify(value));
export const json = async (file) => JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/, ""));

export async function optionalJson(file) {
  try { return await json(file); } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

export async function atomicWrite(file, value) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, value, { flag: "wx" });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export const save = (file, value) => atomicWrite(file, `${JSON.stringify(value, null, 2)}\n`);
export const https = z.string().url().refine((value) => new URL(value).protocol === "https:");
const identifier = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/);
const nonempty = z.string().trim().min(1);
export const manifestSchema = z.object({
  batchId: identifier, textbookId: identifier, title: nonempty.max(180), edition: nonempty,
  subject: nonempty.max(40), sourceId: identifier, section: nonempty.max(150), sourceUrl: https,
  coverage: nonempty.max(300), permissionNote: nonempty, preparedBy: nonempty,
  topicIds: z.array(nonempty).default([]),
  pdfSha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  preparedAt: z.string().datetime({ offset: true }).optional(),
  scope: nonempty.max(300).optional(),
  sectionUrls: z.array(https).optional(),
  pdf: nonempty.optional(), file: nonempty.optional(), firstPage: z.number().int().positive(), lastPage: z.number().int().positive(),
  ocr: z.boolean().default(false), ocrLanguage: z.enum(["chi_sim+eng", "chi_sim", "eng"]).optional(),
  demo: z.boolean().default(false),
}).strict()
  .refine((value) => Boolean(value.file) !== Boolean(value.pdf), "请填写 file，旧版 PDF 批次可继续使用 pdf。")
  .refine((value) => value.lastPage >= value.firstPage, "结束单元不能早于起始单元");

export const inputFile = ({ batch, manifest }) => path.resolve(batch, manifest.file ?? manifest.pdf);
export const extractionHash = (record) => record.sourceSha256 ?? record.pdfSha256;
export const ragPython = () => path.join(root, ".rag-runtime", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
export function mergeCoverage(existing, incoming) {
  const parts = [...new Set([existing, incoming].filter(Boolean).flatMap((value) => value.split(/[；;]/)))]
    .map((value) => value.trim()).filter(Boolean);
  return parts.filter((value, index) => !parts.some((other, otherIndex) => otherIndex !== index && other.includes(value))).join("；");
}

export async function loadBatch(directory) {
  const batch = path.resolve(directory);
  const manifest = manifestSchema.parse(await json(path.join(batch, "manifest.json")));
  return { batch, manifest, file: (name) => path.join(batch, name) };
}

export async function verifyExtraction(context) {
  const { manifest, file } = context;
  const state = await json(file("extraction.json"));
  if (state.manifestHash !== digest(manifest)) throw new Error("清单已变化，请使用新批次重新提取。");
  const fingerprint = extractionHash(state);
  if (fingerprint !== sha256(await readFile(inputFile(context)))) throw new Error("原始教材文件已变化，请建立新批次。");
  const pages = [];
  for (let number = manifest.firstPage; number <= manifest.lastPage; number++) {
    const page = await json(file(`pages/${number}.json`));
    if (extractionHash(page) !== fingerprint || page.number !== number) throw new Error(`第 ${number} 个单元的提取记录不匹配。`);
    pages.push(page);
  }
  return { state, pages };
}

export async function main(stage, usage, run) {
  const [directory, ...args] = process.argv.slice(2);
  if (!directory || directory === "--help") {
    console.log(usage);
    if (!directory) process.exitCode = 1;
    return;
  }
  try {
    const context = await loadBatch(directory);
    const lock = context.file(".running");
    await mkdir(lock);
    try { await run(context, args); }
    finally { await rmdir(lock); }
  } catch (error) {
    console.error(`${stage}: ${error.code === "EEXIST" && error.path?.endsWith(".running") ? "此批次正在运行，或异常退出后锁尚未解除。" : error.message}`);
    process.exitCode = 1;
  }
}
