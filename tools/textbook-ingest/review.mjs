import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { digest, json, main, ragPython, root, save, verifyExtraction } from "./common.mjs";
import { knowledgeCardSchema, mathFormattingError } from "./project-schema.mjs";

const draftSchema = z.object({ extractionHash: z.string(), candidates: z.array(z.object({
  candidateId: z.string().trim().min(1), blockIds: z.array(z.string()).min(1), topicIds: z.array(z.string()),
  conditionState: z.enum(["specified", "none_verified", "unknown"]),
  disposition: z.enum(["pending", "approve", "skip"]), reason: z.string(),
  card: z.record(z.unknown()),
})) });

async function checkEncoderLimits(cards) {
  const python = ragPython();
  if (!existsSync(python)) {
    console.warn("未找到 .rag-runtime 编码环境，跳过 512 token 预检。");
    return;
  }
  let revision;
  try {
    const index = JSON.parse(readFileSync(path.join(root, "data/rag-index/vectors.json"), "utf8"));
    revision = index.revision;
  } catch {}
  if (!revision) {
    console.warn("索引中没有已固定的编码器版本，跳过 512 token 预检。");
    return;
  }
  const script = [
    "import json, sys",
    "sys.path.insert(0, \"services/embedding\")",
    "from runtime import load_encoder, search_text",
    "model = load_encoder(sys.argv[1], download=False)",
    "cards = json.load(sys.stdin)",
    "print(json.dumps([{\"id\": c[\"id\"], \"tokens\": len(model.tokenizer.encode(search_text(c)))} for c in cards], ensure_ascii=False))",
  ].join("\n");
  const result = spawnSync(python, ["-c", script, revision], {
    cwd: root, input: JSON.stringify(cards), encoding: "utf8", timeout: 180_000, maxBuffer: 8 * 1024 * 1024,
    windowsHide: true, env: { ...process.env, PYTHONUTF8: "1" },
  });
  if (result.error || result.status !== 0) {
    const detail = (result.stderr || result.error?.message || "").trim().split(/\r?\n/).filter(Boolean).slice(-1)[0];
    console.warn(`512 token 预检未执行：${detail || "编码器不可用"}。`);
    return;
  }
  const over = JSON.parse(result.stdout).filter(({ tokens }) => tokens > 512);
  if (over.length) {
    throw new Error(`以下卡片超过编码器上限 512 token：${over.map(({ id, tokens }) => `${id}(${tokens})`).join("、")}。请缩短 statement/formulas 后重新复核。`);
  }
}

await main("review", "node tools/textbook-ingest/review.mjs <批次目录> <复核人> [--allow-partial] [--allow-automated-review]", async (context, args) => {
  const [reviewer, ...flags] = args;
  const allowedFlags = new Set(["--allow-partial", "--allow-automated-review"]);
  if (!reviewer?.trim() || reviewer.startsWith("--") || flags.some((flag) => !allowedFlags.has(flag))) {
    throw new Error("请提供复核人，可附加 --allow-partial 或 --allow-automated-review。");
  }
  const allowPartial = flags.includes("--allow-partial");
  const { file, manifest } = context;
  if (reviewer.trim() === manifest.preparedBy) throw new Error("请由另一位同学复核。");
  if (/自动复核|非人工|脚本|机器人|AI\s*复核/i.test(reviewer) && !flags.includes("--allow-automated-review")) {
    throw new Error("复核人看起来不是人工。正式入库请由另一位同学复核；仅流程演练时加 --allow-automated-review。");
  }
  const rawDraft = await json(file("draft.json"));
  const draft = draftSchema.parse(rawDraft);
  const { state, pages } = await verifyExtraction(context);
  if (draft.extractionHash !== digest({ state, pages })) throw new Error("候选与提取记录不一致。");
  const blockPages = new Map(pages.flatMap((page) => page.blocks.map((block) => [block.id, page.number])));
  const used = new Set();
  const candidateIds = new Set();
  const cardIds = new Set();
  const approved = [];
  const unresolved = pages.filter((page) => page.status !== "extracted")
    .map((page) => ({ unit: `page-${page.number}`, reason: page.issue }));
  for (const candidate of draft.candidates) {
    const { candidateId, blockIds, disposition, reason } = candidate;
    if (candidateIds.has(candidateId) || blockIds.some((id) => !blockPages.has(id))) throw new Error(`${candidateId} 编号重复或原文块不存在。`);
    candidateIds.add(candidateId);
    for (const id of blockIds) used.add(id);
    if (disposition === "pending") { unresolved.push({ unit: candidateId, reason: reason || "尚未复核" }); continue; }
    if (disposition === "skip") {
      if (!reason.trim()) throw new Error(`${candidateId} 跳过时须填写原因。`);
      continue;
    }
    if (!reason.trim()) throw new Error(`${candidateId} 请在 reason 记录对照原文的复核结论。`);
    const card = knowledgeCardSchema.strict().parse({ ...candidate.card, sourceId: manifest.sourceId, reviewStatus: "source_checked" });
    if (cardIds.has(card.id)) throw new Error(`卡片 ID 重复：${card.id}`);
    cardIds.add(card.id);
    if (candidate.conditionState === "unknown" || (candidate.conditionState === "specified") !== Boolean(card.conditions.length)) {
      throw new Error(`${candidateId} 适用条件未知，或与 conditionState 不一致。`);
    }
    const fields = [card.title, ...card.keywords, card.statement, ...card.pitfalls, ...card.conditions.map(({ text }) => text)];
    const mathError = card.formulas.map((formula) => mathFormattingError(formula, true)).find(Boolean)
      ?? fields.map((field) => mathFormattingError(field)).find(Boolean);
    if (mathError || [...fields, ...card.formulas].some((text) => !text.trim() || text.includes("�"))) {
      throw new Error(`${candidateId} 有空字段、乱码或公式异常：${mathError ?? "请对照原文"}`);
    }
    const pageNumbers = [...new Set(blockIds.map((id) => blockPages.get(id)))].sort((a, b) => a - b);
    approved.push({ candidateId, blockIds, pageNumbers, topicIds: candidate.topicIds, reason, card });
  }
  for (const id of blockPages.keys()) if (!used.has(id)) unresolved.push({ unit: id, reason: "未归入候选或跳过清单" });
  await save(file("unresolved.json"), unresolved);
  if (unresolved.length && !allowPartial) throw new Error(`${unresolved.length} 项待处理，详见 unresolved.json。`);
  if (!approved.length) throw new Error("至少需要一张通过复核的卡片。");
  await checkEncoderLimits(approved.map(({ card }) => card));
  await save(file("review.json"), { rawDraftHash: digest(rawDraft),
    extractionHash: draft.extractionHash, reviewer: reviewer.trim(), reviewedAt: new Date().toISOString(), approved, unresolved });
  console.log(`通过 ${approved.length} 张，待处理 ${unresolved.length} 项。`);
});
