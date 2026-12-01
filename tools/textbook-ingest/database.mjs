import { spawnSync } from "node:child_process";
import { readFile, mkdir, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { z } from "zod";
import { json, optionalJson, save, sha256, digest, root, manifestSchema, verifyExtraction } from "./common.mjs";
import { evidenceCardSchema, mathFormattingError } from "./project-schema.mjs";
import { openTextbookDb, textbookTransaction, textbookDbPath } from "../../lib/textbook-db.mjs";
import { formulaReview } from "./formula-review-report.mjs";

const line = (max) => z.string().trim().min(1).max(max);
const page = z.number().int().positive().safe();
const section = z.object({ page, title: line(150) }).strict();
const metadata = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
  title: line(180), subject: line(40), edition: line(150), permissionNote: line(300),
  sections: z.union([z.array(section).min(1), line(500)]).optional(),
  checkpoints: z.array(line(500)).min(1).optional(),
  ocr: z.boolean().default(false),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict();
const reviewSchema = z.object({
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/), reviewedBy: line(120),
  notes: z.object({ file: line(500), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict().optional(),
  cards: z.array(z.object({
    key: z.string().regex(/^[a-z0-9][a-z0-9-]{0,29}$/),
    sectionPage: page, pageNumber: page, pageEnd: page,
    category: z.enum(["knowledge", "example", "exercise"]),
    conditionState: z.enum(["specified", "none_verified"]),
    reviewNote: line(400),
    noteImages: z.array(page).min(1).max(16).optional(),
    card: z.object({
      title: line(120), kind: z.enum(["definition", "theorem", "method", "pitfall", "counterexample", "excerpt"]),
      statement: line(1800), keywords: z.array(line(60)).min(1).max(20),
      formulas: z.array(line(400)).max(4),
      conditions: z.array(z.object({ id: line(80), text: line(400) }).strict()).max(6),
      pitfalls: z.array(line(400)).max(4),
    }).strict(),
  }).strict()).min(1),
}).strict();

async function loadPdf(bytes) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, stopAtErrors: true });
  try { return (await task.promise).numPages; } finally { await task.destroy(); }
}

async function extract(input, config, cfgDir, job, count, hash) {
  if (config.checkpoints) {
    const pages = new Map();
    for (const folder of config.checkpoints) {
      const checkpoint = path.resolve(cfgDir, folder);
      const parsed = manifestSchema.parse(await json(path.join(checkpoint, "manifest.json")));
      const file = (name) => path.join(checkpoint, name);
      const state = await json(file("extraction.json"));
      if (state.pdfSha256 !== hash || state.manifestHash !== digest(parsed)) throw new Error("提取批次与原 PDF 或清单不一致。");
      for (let n = parsed.firstPage; n <= parsed.lastPage; n++) {
        const unit = await json(file("pages/" + n + ".json"));
        if (n > count || unit.number !== n || unit.pdfSha256 !== hash || pages.has(n)) throw new Error("检查点页码重复、越界或来源不匹配。");
        pages.set(n, unit);
      }
    }
    if (pages.size !== count) throw new Error("提取检查点没有覆盖整份 PDF。");
    return [...pages.values()].sort((a, b) => a.number - b.number);
  }
  const file = (name) => path.join(job, name);
  const manifest = manifestSchema.parse({
    batchId: config.slug, textbookId: config.slug, title: config.title, edition: config.edition,
    subject: config.subject, sourceId: config.slug, section: "全文", coverage: "全文件提取",
    // 旧提取脚本要求填 URL；数据库来源只使用 PDF 页码，不会写入此占位地址。
    sourceUrl: "https://example.invalid/", preparedBy: "后台提取工具", permissionNote: config.permissionNote,
    file: input, pdfSha256: hash, firstPage: 1, lastPage: count, ocr: config.ocr,
  });
  const existing = await optionalJson(file("manifest.json"));
  if (existing && digest(manifestSchema.parse(existing)) !== digest(manifest)) throw new Error("该作业的提取配置已变化，请使用新 slug 或归档旧作业后再运行。");
  if (!existing) await save(file("manifest.json"), manifest);
  const run = spawnSync(process.execPath, [fileURLToPath(new URL("./extract.mjs", import.meta.url)), job], {
    cwd: root, stdio: "inherit", windowsHide: true,
  });
  if (run.error || run.status !== 0) throw new Error(run.error?.message ?? "PDF 提取失败。");
  return (await verifyExtraction({ batch: job, manifest, file })).pages;
}

function findSections(pages) {
  return pages.flatMap((unit) => {
    const block = unit.blocks?.find(({ text }) => /^(?:第\s*[\d一二三四五六七八九十百]+\s*[章节]|chapter\s+\d+|§\s*\d)[\s：:·]/iu.test(text)
      && !/[…⋯]|\.{3,}|目录/.test(text));
    return block ? [{ page: unit.number, title: block.text.slice(0, 150) }] : [];
  });
}

function buildDraft(pages, sections) {
  const candidates = [];
  let active = null;
  let sectionIndex = 0;
  for (const unit of pages) {
    if (sections[sectionIndex + 1]?.page === unit.number) { sectionIndex++; active = null; }
    if (unit.status !== "extracted" || /^(封面|目录|二维码|部分习题答案)/.test(sections[sectionIndex].title)) { active = null; continue; }
    for (const { id, text } of unit.blocks) {
      const heading = /^(定义|定理|引理|推论|命题|性质|方法|反例|易错点|例题|例|练习|习题|课后题|definition|theorem|lemma|example|exercise)(?=\s*[\d：:一二三四五六七八九十]|\s)/iu.exec(text);
      if (heading) {
        const label = heading[1].toLowerCase();
        active = { key: id, sectionPage: sections[sectionIndex].page, pageNumber: unit.number, pageEnd: unit.number,
          category: /^(例|例题|example)$/.test(label) ? "example" : /^(练习|习题|课后题|exercise)$/.test(label) ? "exercise" : "knowledge",
          title: text.slice(0, 120), blockIds: [], unreviewedText: "", methods: [], needsSplit: false };
        candidates.push(active);
      }
      if (!active) continue;
      if (active.unreviewedText.length + text.length > 3000 || unit.number > active.pageNumber + 1) { active.needsSplit = true; active = null; continue; }
      active.blockIds.push(id);
      active.pageEnd = unit.number;
      active.unreviewedText += (active.unreviewedText ? "\n" : "") + text;
      if (!active.methods.includes(unit.method)) active.methods.push(unit.method);
    }
  }
  return candidates;
}

const [pdfArg, configArg, ...args] = process.argv.slice(2);
if (!pdfArg || pdfArg === "--help" || !configArg || (args.length && (args.length !== 2 || args[0] !== "--review"))) {
  console.log("node tools/textbook-ingest/database.mjs <教材.pdf> <教材配置.json> [--review <复核卡片.json>]");
  if (pdfArg !== "--help") process.exitCode = 1;
} else try {
  const input = path.resolve(pdfArg), cfg = path.resolve(configArg);
  const config = metadata.parse(await json(cfg));
  const cfgDir = path.dirname(cfg);
  const fileName = path.basename(input);
  if (!/\.pdf$/i.test(fileName) || fileName.length > 200 || (await stat(input)).size > 100 * 1024 * 1024) throw new Error("请输入文件名不超过200字、体积不超过100 MB的PDF。");
  const bytes = await readFile(input);
  if (!bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"))) throw new Error("不是有效的 PDF 文件。");
  const hash = sha256(bytes);
  if (config.sourceSha256 && config.sourceSha256 !== hash) throw new Error("PDF 指纹与配置不同。");
  const count = await loadPdf(bytes);
  const bookId = "db-book-" + config.slug;
  const job = path.join(path.dirname(textbookDbPath()), "textbook-jobs", config.slug);
  await mkdir(job, { recursive: true });
  const pages = await extract(input, config, cfgDir, job, count, hash);
  const sections = (typeof config.sections === "string" ? section.array().min(1).parse(await json(path.resolve(cfgDir, config.sections)))
    : config.sections ?? findSections(pages)).sort((a, b) => a.page - b.page);
  if (sections[0]?.page !== 1) sections.unshift({ page: 1, title: sections.length ? "前置内容" : "正文（未提取到章节）" });
  if (new Set(sections.map((item) => item.page)).size !== sections.length || sections.at(-1).page > count) throw new Error("章节页码重复或越界。");
  const ranges = sections.map((item, index) => ({ ...item, id: bookId + ":s" + item.page, end: (sections[index + 1]?.page ?? count + 1) - 1 }));
  const candidates = buildDraft(pages, ranges);
  const units = new Map(ranges.map((item) => [item.page, item]));
  const approved = [];
  const reviewPath = args.length ? path.resolve(args[1]) : undefined;
  const review = reviewPath ? reviewSchema.parse(await json(reviewPath)) : null;
  if (review && review.sourceSha256 !== hash) throw new Error("复核文件不属于这份 PDF。");
  let notes;
  if (review?.notes) {
    const notePath = path.resolve(path.dirname(reviewPath), review.notes.file);
    if (!/\.docx$/i.test(notePath) || (await stat(notePath)).size > 100 * 1024 * 1024 ||
      sha256(await readFile(notePath)) !== review.notes.sha256) throw new Error("补充笔记的格式或文件指纹与复核记录不一致。");
    notes = { fileName: path.basename(notePath), sha256: review.notes.sha256 };
  }
  for (const entry of review?.cards ?? []) {
    const unit = units.get(entry.sectionPage);
    if (!unit || entry.pageNumber < unit.page || entry.pageEnd > unit.end || entry.pageEnd < entry.pageNumber) throw new Error(entry.key + "：原文页码未落在该节。");
    if ((entry.conditionState === "specified") !== !!entry.card.conditions.length) throw new Error(entry.key + "：适用条件记录不符。");
    if ((entry.category !== "knowledge" && entry.card.kind !== "excerpt") || (entry.category === "knowledge" && entry.card.kind === "excerpt")) throw new Error(entry.key + "：条目类别与知识卡类型不符。");
    if (entry.noteImages && (!notes || entry.pageNumber !== unit.page || entry.pageEnd !== unit.page)) {
      throw new Error(entry.key + "：补充笔记须有来源文件，且数据库排序位置为对应教材章节的起始页。");
    }
    const provenance = entry.noteImages
      ? { kind: "textbook_docx", ...notes, images: entry.noteImages }
      : { kind: "textbook_pdf", fileName, pageNumber: entry.pageNumber, pageEnd: entry.pageEnd };
    const card = evidenceCardSchema.parse({ ...entry.card, id: bookId + ":" + entry.key, sourceId: unit.id,
      reviewStatus: "source_checked", source: { ...provenance, textbookId: bookId, title: config.title, section: unit.title,
        category: entry.category } });
    const fields = [card.title, card.statement, ...card.keywords, ...card.conditions.map((item) => item.text), ...card.pitfalls];
    if (new Set(card.conditions.map(({ id }) => id)).size !== card.conditions.length ||
      [...fields, ...card.formulas].some((value) => value.includes("�")) ||
      fields.some((value) => mathFormattingError(value)) || card.formulas.some((value) => mathFormattingError(value, true))) {
      throw new Error(entry.key + "：知识卡仍有重复条件、乱码或公式格式错误。");
    }
    approved.push({ card, entry, unit });
  }
  if (new Set(approved.map(({ card }) => card.id)).size !== approved.length) throw new Error("复核文件的知识卡编号不能重复。");
  const db = openTextbookDb(textbookDbPath(), true);
  try {
    textbookTransaction(db, () => {
      const existing = db.prepare("SELECT * FROM textbook WHERE id=?").get(bookId);
      if (existing) {
        if (existing.sha256 !== hash || existing.title !== config.title || existing.subject !== config.subject ||
          existing.edition !== config.edition || existing.file_name !== fileName || existing.permission_note !== config.permissionNote ||
          JSON.stringify(db.prepare("SELECT id,title,first_page AS page,last_page AS end FROM textbook_section WHERE textbook_id=? ORDER BY first_page").all(bookId))
          !== JSON.stringify(ranges.map(({ id, title, page, end }) => ({ id, title, page, end })))) throw new Error("已有同编号的教材版本或目录不同，请使用新 slug。");
      } else {
        if (db.prepare("SELECT id FROM textbook WHERE sha256=?").get(hash)) throw new Error("同一 PDF 已有教材编号，请沿用原编号。");
        db.prepare("INSERT INTO textbook VALUES (?,?,?,?,?,?,?,?)").run(bookId, config.title, config.subject, config.edition, fileName, hash, count, config.permissionNote);
        const addSection = db.prepare("INSERT INTO textbook_section VALUES (?,?,?,?,?)");
        for (const range of ranges) addSection.run(range.id, bookId, range.title, range.page, range.end);
      }
      const addDraft = db.prepare("INSERT INTO textbook_candidate VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, section_id=excluded.section_id, page_start=excluded.page_start, page_end=excluded.page_end");
      for (const draft of candidates) addDraft.run(bookId + ":" + draft.key, units.get(draft.sectionPage).id, draft.pageNumber, draft.pageEnd, JSON.stringify(draft));
      const lookup = db.prepare("SELECT payload FROM textbook_card WHERE id=?");
      const addCard = db.prepare("INSERT INTO textbook_card VALUES (?,?,?,?,?,?,?,?,?)");
      for (const { card, entry, unit } of approved) {
        const payload = JSON.stringify(card);
        const previous = lookup.get(card.id);
        if (previous && previous.payload !== payload) throw new Error(card.id + "：已发布内容不同，请用新条目编号保留已有引用。");
        if (!previous) addCard.run(card.id, unit.id, entry.pageNumber, entry.pageEnd, entry.category, payload, new Date().toISOString(), review.reviewedBy, entry.reviewNote);
      }
    });
    const publishedCount = db.prepare("SELECT COUNT(*) AS total FROM textbook_card c JOIN textbook_section s ON c.section_id=s.id WHERE s.textbook_id=?").get(bookId).total;
    const formulaReport = formulaReview(pages, candidates);
    const report = { bookId, fileSha256: hash, pageCount: count, extractedPages: pages.filter((unit) => unit.status === "extracted").length,
      ocrPages: pages.filter((unit) => unit.method === "ocr").length, sections: ranges.length, draftCandidates: candidates.length,
      reviewedInRun: approved.length, publishedCount, database: textbookDbPath(), formulaReview: formulaReport.summary };
    await save(path.join(job, "formula-review.json"), { ...formulaReport, pdfSha256: hash });
    await save(path.join(job, "candidates.json"), { ...report, candidates });
    console.log(JSON.stringify(report, null, 2));
  } finally { db.close(); }
} catch (error) {
  console.error("教材数据库入库失败：" + error.message);
  process.exitCode = 1;
}
