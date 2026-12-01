import { spawnSync } from "node:child_process";
import { mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { digest, json, main, mergeCoverage, optionalJson, ragPython, root, save, sha256, targets, verifyExtraction } from "./common.mjs";
import { corpusSchema } from "./project-schema.mjs";

async function warnUnpublishedSiblings(context, corpus) {
  let entries;
  try { entries = await readdir(path.join(root, "work/textbook-ingest"), { withFileTypes: true }); } catch { return; }
  const current = path.resolve(context.batch);
  const ids = new Set(corpus.cards.map((card) => card.id));
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const directory = path.join(root, "work/textbook-ingest", entry.name);
    if (path.resolve(directory) === current) continue;
    let sibling;
    let review;
    try {
      sibling = await optionalJson(path.join(directory, "manifest.json"));
      review = await optionalJson(path.join(directory, "review.json"));
    } catch { continue; }
    if (!sibling || sibling.textbookId !== context.manifest.textbookId) continue;
    const missing = (review?.approved ?? []).map(({ card }) => card.id).filter((id) => !ids.has(id));
    if (missing.length) {
      console.warn(`警告：同教材批次 ${entry.name} 有 ${missing.length} 张卡尚未在当前语料中（如 ${missing.slice(0, 3).join("、")}）。本批交付包只基于当前项目语料；合并多批请按顺序发布。`);
    }
  }
}

await main("stage", "node tools/textbook-ingest/stage.mjs <批次目录> [--replace-cards]", async (context, args) => {
  if (args.length && !(args.length === 1 && args[0] === "--replace-cards")) throw new Error("唯一可选参数是 --replace-cards。");
  const { file, manifest } = context;
  const review = await json(file("review.json"));
  const extraction = await verifyExtraction(context);
  if (review.rawDraftHash !== digest(await json(file("draft.json"))) || review.extractionHash !== digest(extraction)) {
    throw new Error("复核后候选或原文已有修改，请重新复核。");
  }
  const base = {};
  const originals = {};
  for (const [name, target] of Object.entries(targets)) {
    const bytes = await readFile(target);
    base[name] = sha256(bytes);
    originals[name] = JSON.parse(bytes.toString("utf8"));
  }
  const corpus = originals["derivatives.json"];
  const catalog = originals["textbooks.json"];
  const source = { title: manifest.title, section: manifest.section, url: manifest.sourceUrl };
  if (Object.hasOwn(corpus.sources, manifest.sourceId) && digest(corpus.sources[manifest.sourceId]) !== digest(source)) {
    throw new Error("来源 ID 对应不同书名、章节或链接，请分配专用来源 ID。");
  }
  const owner = catalog.textbooks.find((book) => book.id !== manifest.textbookId && book.sourceIds.includes(manifest.sourceId));
  if (owner) throw new Error(`来源已归属 ${owner.id}。`);
  const cards = new Map(corpus.cards.map((card) => [card.id, card]));
  let added = 0;
  let replaced = 0;
  for (const { card } of review.approved) {
    const current = cards.get(card.id);
    if (current && digest(current) === digest(card)) continue;
    if (current && (!args.includes("--replace-cards") || current.sourceId !== card.sourceId)) {
      throw new Error(`卡片 ID ${card.id} 已存在。修订同来源卡片才可使用 --replace-cards。`);
    }
    cards.set(card.id, card);
    if (current) replaced++; else added++;
  }
  if (!added && !replaced) throw new Error("卡片已经入库，本批没有内容变化。");
  corpus.sources[manifest.sourceId] = source;
  corpus.cards = [...cards.values()];
  const currentBook = catalog.textbooks.find((book) => book.id === manifest.textbookId);
  if (currentBook && (currentBook.title !== manifest.title || currentBook.subject !== manifest.subject)) throw new Error("现有教材的书名或学科不匹配。");
  const coverage = mergeCoverage(currentBook?.coverage, manifest.coverage);
  const book = { id: manifest.textbookId, title: manifest.title, subject: manifest.subject, status: "available",
    coverage, sourceIds: [...new Set([...(currentBook?.sourceIds ?? []), manifest.sourceId])] };
  if (book.sourceIds.length > 100 || (!currentBook && catalog.textbooks.length >= 100)) throw new Error("已超出教材目录容量。");
  catalog.textbooks = catalog.textbooks.filter((item) => item.id !== book.id);
  catalog.textbooks.push(book);
  corpus.version = `textbook-${digest({ base, manifest, approved: review.approved }).slice(0, 16)}`;
  corpus.scope = catalog.textbooks.filter((item) => item.status === "available").map((item) => `${item.title}：${item.coverage}`).join("；");
  corpusSchema.parse(corpus);
  await warnUnpublishedSiblings(context, corpus);
  await mkdir(file("delivery"), { recursive: true });
  await save(file("delivery/derivatives.json"), corpus);
  await save(file("delivery/textbooks.json"), catalog);
  const python = ragPython();
  const index = spawnSync(python, ["scripts/build-rag-index.py", "--offline", "--corpus", file("delivery/derivatives.json"),
    "--output", file("delivery/vectors.json")], { cwd: root, stdio: "inherit", windowsHide: true });
  if (index.error || index.status !== 0) throw new Error(`索引构建失败。请先按 RAG.md 准备本地环境。${index.error?.message ?? ""}`);
  const artifacts = {};
  for (const name of Object.keys(targets)) artifacts[name] = sha256(await readFile(file(`delivery/${name}`)));
  await save(file("delivery/summary.json"), { manifestHash: digest(manifest), reviewHash: digest(review), demo: manifest.demo,
    version: corpus.version, added, replaced, unresolved: review.unresolved.length, base, artifacts });
  console.log(`交付包已生成，新增 ${added} 张，修订 ${replaced} 张。`);
});
