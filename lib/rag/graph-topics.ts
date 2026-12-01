import { normalizeQuery } from "./tokenize";
import type { EvidenceCard } from "./schema";

const genericLabels = new Set(["例题", "习题", "课后题", "综合练习", "基本概念", "定义", "性质", "公式", "定理", "方法", "例子", "应用", "计算", "证明"]);

export const normalizeGraphText = (text: string) => normalizeQuery(text).replace(/\s+/g, "");

export function graphTopics(keywords: readonly string[]) {
  return [...new Set(keywords.map(normalizeGraphText).filter((label) =>
    (/\p{Script=Han}{2}/u.test(label) || /[a-z]{3}/.test(label)) && !genericLabels.has(label)))];
}

export function textbookChapter(source: EvidenceCard["source"]) {
  if (!("kind" in source) || source.kind === "local_pdf") return;
  const title = /^第[一二三四五六七八九十百零〇\d]+章/u.exec(source.section)?.[0];
  if (title) return { textbookId: source.textbookId, title };
}
