import type { PaperSession } from "@/lib/learning-schema";

const retiredTitle = "导数与极值 · 导入示例卷";
const retiredSource = "知数实验室自编示例";
const retiredQuestions = [
  ["求函数 $f(x)=x^3-2x$ 在 $x=2$ 处的切线方程。"],
  ["求 $f(x)=x^2-4x+1$ 在闭区间 $[0,3]$ 上的最大值和最小值，并写出取得这些值的位置。"],
  ["函数 $f(x)=x^3$ 在 $x=0$ 处的导数为零。以下哪项判断和理由正确？",
    "函数 $f(x)=x^3$ 在 $x=0$ 处的导数为零。判断该点是否为局部极值点，并说明理由。"],
];

export function isRetiredPracticeDemo({ origin, source, paper }: Pick<PaperSession, "origin" | "source" | "paper">) {
  if (origin !== "imported" || paper.title !== retiredTitle || (source && source !== retiredSource) ||
      paper.questions.length !== retiredQuestions.length) return false;
  const stems = new Set(paper.questions.map(({ question }) => question));
  return retiredQuestions.every((versions) => versions.some((stem) => stems.has(stem)));
}
