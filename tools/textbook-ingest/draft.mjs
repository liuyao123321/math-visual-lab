import { digest, main, optionalJson, save, verifyExtraction } from "./common.mjs";

const headings = [
  [/^(?:定义|Definition)\s*(?:\d+(?:\.\d+)*|[一二三四五六七八九十]+)?\s*[:：.\s]+/i, "definition"],
  [/^(?:定理|引理|推论|性质|Theorem|Lemma|Corollary)\s*(?:\d+(?:\.\d+)*|[一二三四五六七八九十]+)?\s*[:：.\s]+/i, "theorem"],
  [/^(?:方法|Method)\s*[:：]/i, "method"],
  [/^(?:反例|Counterexample)\s*[:：\s]/i, "counterexample"],
  [/^(?:易错点|Pitfall)\s*[:：]/i, "pitfall"],
  [/^(?:例题?|Example)\s*(?:\d+(?:\.\d+)*|[一二三四五六七八九十]+)?\s*[:：.\s]+/i, "example"],
  [/^(?:课后题|练习|习题|Exercise)(?:\s|[:：.\d]|$)/i, "exercise"],
  [/^(?:第[一二三四五六七八九十\d]+节|\d+\.\d+(?:\.\d+)?)\s+[一-鿿A-Za-z]/, "unknown"],
  [/^[一二三四五六七八九十]+、\s*/, "unknown"],
];
const fields = [
  [/^(?:公式|Formula)\s*[:：]\s*/i, "formulas"],
  [/^(?:条件|Condition)\s*[:：]\s*/i, "conditions"],
  [/^(?:关键词|Keywords)\s*[:：]\s*/i, "keywords"],
];

await main("draft", "node tools/textbook-ingest/draft.mjs <批次目录>", async (context, args) => {
  if (args.length) throw new Error("不支持额外参数。");
  const { file, manifest } = context;
  const { state, pages } = await verifyExtraction(context);
  const extractionHash = digest({ state, pages });
  const previous = await optionalJson(file("draft.json"));
  if (previous) {
    if (previous.extractionHash !== extractionHash) throw new Error("提取记录已变化。先备份并移出旧 draft.json、review.json、delivery，再重建候选。");
    console.log("候选已存在，保留人工编辑。");
    return;
  }
  const candidates = [];
  let current;
  for (const page of pages) {
    if (page.status !== "extracted") { current = undefined; continue; }
    for (const block of page.blocks) {
      const heading = headings.find(([pattern]) => pattern.test(block.text));
      if (!current || heading) {
        const title = (heading ? block.text.replace(heading[0], "") : block.text).slice(0, 120) || block.text.slice(0, 120);
        current = { candidateId: block.id, blockIds: [block.id], topicIds: manifest.topicIds, conditionState: "unknown",
          disposition: "pending", reason: "", card: { id: `${manifest.sourceId.slice(0, 56)}-${block.id}`,
            kind: heading?.[1] ?? "unknown", title, keywords: [title.slice(0, 60)], statement: heading ? "" : block.text,
            formulas: [], conditions: [], pitfalls: [] } };
        candidates.push(current);
        continue;
      }
      current.blockIds.push(block.id);
      const field = fields.find(([pattern]) => pattern.test(block.text));
      if (!field) {
        current.card.statement = [current.card.statement, block.text].filter(Boolean).join("\n");
        continue;
      }
      const value = block.text.replace(field[0], "");
      if (field[1] === "conditions") {
        current.card.conditions.push({ id: `c${current.card.conditions.length + 1}`, text: value });
        current.conditionState = "specified";
      } else if (field[1] === "keywords") current.card.keywords = value.split(/[,，、]/).map((word) => word.trim()).filter(Boolean);
      else current.card.formulas.push(value);
    }
  }
  await save(file("draft.json"), { extractionHash, candidates });
  const largest = candidates.reduce((best, item) => item.blockIds.length > best.blockIds.length ? item : best, candidates[0]);
  const blockCount = pages.reduce((count, page) => count + page.blocks.length, 0);
  console.log(`生成 ${candidates.length} 张候选，覆盖 ${blockCount} 个原文块。请对照 pages/ 和原教材编辑 draft.json。`);
  if (largest && largest.blockIds.length > 80) {
    console.log(`提示：候选 ${largest.candidateId} 含 ${largest.blockIds.length} 个原文块，可能切分过粗，请优先拆分。`);
  }
});
