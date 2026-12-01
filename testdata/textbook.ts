import type { EvidenceCard } from "@/lib/rag/schema";

export const testTextbook = {
  id: "db-book-test-calculus",
  title: "测试教材",
  subject: "高等数学",
  count: 1,
  pageCount: 10,
};

export const testTextbookCard: EvidenceCard = {
  id: "db-book-test-calculus:fermat",
  sourceId: "db-book-test-calculus:s1",
  title: "费马定理与导数为零的条件",
  kind: "theorem",
  keywords: ["费马定理", "导数", "极值", "驻点"],
  statement: "函数在定义域内点可导且取到局部极值，则该点导数为零。",
  formulas: ["f'(x_0)=0"],
  conditions: [{ id: "differentiable", text: "内点可导。" }],
  pitfalls: ["导数为零并不足以推出极值。"],
  reviewStatus: "source_checked",
  source: { kind: "textbook_pdf", textbookId: testTextbook.id, title: testTextbook.title,
    section: "导数与极值", fileName: "test-calculus.pdf", pageNumber: 1, pageEnd: 1, category: "knowledge" },
};

export const graphTextbook = { ...testTextbook, id: "db-book-probability-statistics-5", title: "概率论测试教材", count: 3 };
const graphSource = { ...testTextbookCard.source, kind: "textbook_pdf" as const, textbookId: graphTextbook.id,
  title: graphTextbook.title, section: "条件概率", fileName: "test-probability.pdf", pageNumber: 1, pageEnd: 1, category: "knowledge" as const };
export const graphQuestion = "贝叶斯";
export const graphCards: EvidenceCard[] = [
  { ...testTextbookCard, id: `${graphTextbook.id}:bayes-rule`, sourceId: `${graphTextbook.id}:s1`, source: graphSource,
    title: "贝叶斯公式", keywords: ["贝叶斯"], statement: "利用观察结果更新对来源的判断。", formulas: [], pitfalls: [], conditions: [] },
  { ...testTextbookCard, id: `${graphTextbook.id}:total-probability`, sourceId: `${graphTextbook.id}:s1`, source: graphSource,
    title: "全概率公式", keywords: ["全概率"], statement: "对互不重叠且穷尽的来源分别计算，再相加。", formulas: [], pitfalls: [],
    conditions: [{ id: "partition", text: "各来源须互斥且穷尽。" }] },
  { ...testTextbookCard, id: `${graphTextbook.id}:conditional-prob`, sourceId: `${graphTextbook.id}:s1`, source: graphSource,
    title: "条件概率", keywords: ["条件概率"], statement: "已知某个事件发生后，计算另一个事件发生的概率。", formulas: [], pitfalls: [], conditions: [] },
];
