import { mkdir, readFile, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { atomicWrite, digest, json, main, root, save, sha256, targets, verifyExtraction } from "./common.mjs";
import { corpusSchema } from "./project-schema.mjs";

await main("publish", "node tools/textbook-ingest/publish.mjs <批次目录> [--apply]", async (context, args) => {
  if (args.length && !(args.length === 1 && args[0] === "--apply")) throw new Error("唯一可选参数是 --apply。");
  const { file, manifest } = context;
  const apply = args.includes("--apply");
  if (apply && manifest.demo) throw new Error("演示批次只允许验证交付包。");
  const receipt = await json(file("delivery/summary.json"));
  const review = await json(file("review.json"));
  if (receipt.demo !== manifest.demo || receipt.manifestHash !== digest(manifest) || receipt.reviewHash !== digest(review)
    || review.rawDraftHash !== digest(await json(file("draft.json"))) || review.extractionHash !== digest(await verifyExtraction(context))) {
    throw new Error("批次、候选、原文或审核已变化，请重新复核并生成交付包。");
  }
  const artifacts = {};
  for (const name of Object.keys(targets)) {
    artifacts[name] = await readFile(file(`delivery/${name}`));
    if (receipt.artifacts[name] !== sha256(artifacts[name])) throw new Error(`交付文件校验失败：${name}`);
  }
  const raw = JSON.parse(artifacts["derivatives.json"].toString("utf8"));
  const corpus = corpusSchema.parse(raw);
  const catalog = JSON.parse(artifacts["textbooks.json"].toString("utf8"));
  const index = JSON.parse(artifacts["vectors.json"].toString("utf8"));
  const eligible = new Set(corpus.cards.filter((card) => card.reviewStatus !== "draft").map((card) => card.id));
  if (receipt.version !== corpus.version || !index.ready || index.sourceHash !== digest(raw)
    || index.model !== "BAAI/bge-small-zh-v1.5" || index.dimensions !== 512 || !index.revision
    || index.queryInstruction !== "为这个句子生成表示以用于检索相关文章："
    || index.vectors.length !== eligible.size || !index.vectors.every(({ id, values }) =>
      eligible.delete(id) && Array.isArray(values) && values.length === 512 && values.every(Number.isFinite)
      && Math.abs(Math.hypot(...values) - 1) <= 0.02)) throw new Error("索引、语料版本或向量内容不匹配。");
  const currentBook = catalog.textbooks.find((book) => book.id === manifest.textbookId);
  if (catalog.version !== 1 || currentBook?.status !== "available" || !currentBook.sourceIds.includes(manifest.sourceId)
    || catalog.textbooks.some((book) => book.status === "available" && !book.sourceIds.every((id) => Object.hasOwn(corpus.sources, id)))) {
    throw new Error("教材目录与语料来源不匹配。");
  }

  const originals = {};
  for (const [name, target] of Object.entries(targets)) {
    originals[name] = await readFile(target);
    if (receipt.base[name] !== sha256(originals[name])) throw new Error(`项目文件在交付包生成后已变化：${name}。请重新暂存。`);
  }
  if (!apply) {
    console.log(`交付包校验通过：${corpus.version}，${corpus.cards.length} 张卡。`);
    return;
  }

  const work = path.join(root, "work/textbook-ingest");
  await mkdir(work, { recursive: true });
  const lock = path.join(work, ".publish-lock");
  await mkdir(lock);
  const backup = file(`backup-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  const written = [];
  try {
    await mkdir(backup);
    for (const [name, target] of Object.entries(targets)) {
      if (sha256(await readFile(target)) !== receipt.base[name]) throw new Error(`写入前发现 ${name} 已变化。`);
      await writeFile(path.join(backup, name), originals[name], { flag: "wx" });
    }
    await save(path.join(backup, "summary.json"), receipt);
    for (const [name, target] of Object.entries(targets)) {
      if (sha256(await readFile(target)) !== receipt.base[name]) throw new Error(`写入前发现 ${name} 已变化。`);
      await atomicWrite(target, artifacts[name]);
      written.push(name);
    }
    console.log(`已写入项目，备份位于 ${backup}`);
  } catch (error) {
    const failed = [];
    for (const name of written.reverse()) {
      try {
        if (sha256(await readFile(targets[name])) !== receipt.artifacts[name]) throw new Error("文件已被其他进程修改");
        await atomicWrite(targets[name], originals[name]);
      } catch { failed.push(name); }
    }
    if (failed.length) throw new Error(`${error.message}。请用 ${backup} 人工处理：${failed.join(", ")}`);
    throw error;
  } finally { await rmdir(lock); }
});
