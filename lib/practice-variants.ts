import { practiceOptionIds, type practiceMultipleChoiceQuestionSchema } from "./practice-schema";
import { practiceNumbers, practiceTextKey, validVariantStem, type PracticeVariantSource } from "./practice-training";
import type { z } from "zod";

type PracticeQuestion = z.infer<typeof practiceMultipleChoiceQuestionSchema>;
type CalculatedVariant = {
  question: string;
  hint: string;
  answer: string;
  distractors: [string, string, string];
  concept: string;
};

function calculatedVariant(original: string, n: number): CalculatedVariant | null {
  const text = practiceTextKey(original).replace(/[−–]/g, "-").replace(/\\[()[\]]/g, "");
  if (/f\(x\)=x(?:3|\^3|\^\{3\})-\d+x/.test(text) && /极值点/.test(text)) {
    const coefficient = 3 * n ** 2;
    const height = 2 * n ** 3;
    return {
      question: `求 $f(x)=x^3-${coefficient}x$ 的极大值点和极小值点。`,
      hint: "令导数为零，再比较各驻点左右的导数符号。",
      answer: `\\text{极大值点 }(-${n},${height}),\\quad\\text{极小值点 }(${n},-${height})`,
      distractors: [
        `\\text{极大值点 }(${n},-${height}),\\quad\\text{极小值点 }(-${n},${height})`,
        `\\text{极大值点 }(-${n},0),\\quad\\text{极小值点 }(${n},0)`,
        `\\text{极大值点 }(-${n},${n ** 3}),\\quad\\text{极小值点 }(${n},-${n ** 3})`,
      ],
      concept: "一阶导数的符号变化",
    };
  }
  if (/f\(x\)=x(?:2|\^2|\^\{2\})[+-]\d+x[+-]\d+/.test(text) && /零点/.test(text) && /顶点/.test(text)) {
    return {
      question: `求 $f(x)=x^2-${2 * n}x+${n * n - 4}$ 的零点和顶点。`,
      hint: "配方后，分别令函数值为零与平方项为零。",
      answer: `x_1=${n - 2},\\ x_2=${n + 2},\\ V=(${n},-4)`,
      distractors: [
        `x_1=${n - 1},\\ x_2=${n + 1},\\ V=(${n},-4)`,
        `x_1=${n - 2},\\ x_2=${n + 2},\\ V=(-${n},-4)`,
        `x_1=${n - 2},\\ x_2=${n + 2},\\ V=(${n},4)`,
      ],
      concept: "配方法、二次函数零点",
    };
  }
  const tangent = text.match(/f\(x\)=x(?:3|\^3|\^\{3\})-(\d+)x在x=(\d+)处的切线/);
  if (tangent) {
    const coefficient = Number(tangent[1]) + n;
    const at = Number(tangent[2]) + 1;
    if (coefficient <= 1000 && at <= 100) {
      const slope = 3 * at ** 2 - coefficient;
      const height = at ** 3 - coefficient * at;
      const line = (m: number, y: number) => `y-\\left(${y}\\right)=${m}(x-${at})`;
      return {
        question: `求 $f(x)=x^3-${coefficient}x$ 在 $x=${at}$ 处的切线方程。`,
        hint: "求切点的函数值，再计算导数作为切线斜率。",
        answer: line(slope, height),
        distractors: [line(slope + 1, height), line(slope, height + 1), line(slope - 1, height)],
        concept: "导数与切线斜率",
      };
    }
  }
  if (/旋度/.test(text) && /=\(yzx\)/.test(text)) {
    return {
      question: `求向量场 $\\mathbf A=(${n}y,${n + 1}z,${n + 2}x)$ 的旋度。`,
      hint: "按旋度的三个分量分别计算交叉偏导之差。",
      answer: `(-${n + 1},-${n + 2},-${n})`,
      distractors: [`(${n + 1},${n + 2},${n})`, `(-${n},-${n + 1},-${n + 2})`, "(0,0,0)"],
      concept: "旋度的分量公式",
    };
  }
  if (/z=f\(4x\^2-2y\)/.test(text) && /dz/.test(text) && /f'\(0\)/.test(text)) {
    return {
      question: `设 $z=f(${2 * n}x^2-${n}y)$，$f$ 可微且 $f'(0)=1/3$。求 $(1,2)$ 处的 $dz$。`,
      hint: "先确定内层函数在给定点的值，再算内层的全微分。",
      answer: `\\frac{${4 * n}}3\\,dx-\\frac{${n}}3\\,dy`,
      distractors: [
        `${4 * n}\\,dx-${n}\\,dy`,
        `\\frac{${2 * n}}3\\,dx-\\frac{${n}}3\\,dy`,
        `\\frac{${4 * n}}3\\,dx+\\frac{${n}}3\\,dy`,
      ],
      concept: "复合函数的链式法则",
    };
  }
  if (/第一卦限/.test(text) && /x\+y\+z=\d+/.test(text) && /四面体体积/.test(text)) {
    return {
      question: `求第一卦限内由平面 $x+y+z=${n}$ 与三个坐标平面围成的四面体体积。`,
      hint: "用坐标轴上的截距求三角形底面积，再乘以高的三分之一。",
      answer: `\\frac{${n ** 3}}6`,
      distractors: [`\\frac{${n ** 3}}2`, `\\frac{${n ** 3}}3`, `${n ** 3}`],
      concept: "四面体体积与三重积分",
    };
  }
  if (/定积分/.test(text) && /∫02\(2x-x2\)dx/.test(text)) {
    return {
      question: `求定积分 $\\int_0^{${n}}(${n}x-x^2)\\,dx$。`,
      hint: "分别积分两项，再代入两个端点。",
      answer: `\\frac{${n ** 3}}6`,
      distractors: [`\\frac{${n ** 3}}2`, `\\frac{${n ** 3}}3`, `-\\frac{${n ** 3}}6`],
      concept: "定积分的基本公式",
    };
  }
  return null;
}

export function buildCalculatedVariant(source: PracticeVariantSource, seed: number): PracticeQuestion | null {
  let variant = calculatedVariant(source.question, 3 + seed % 5);
  if (variant && practiceNumbers(source.question) === practiceNumbers(variant.question)) {
    variant = calculatedVariant(source.question, 3 + (seed + 1) % 5);
  }
  if (!variant || !validVariantStem(source, variant.question)) return null;
  const correctPosition = seed % 4;
  const options = variant.distractors.map((option) => "$" + option + "$");
  options.splice(correctPosition, 0, "$" + variant.answer + "$");
  return {
    id: source.id,
    question: variant.question,
    hint: variant.hint,
    answerLatex: variant.answer,
    choices: { options: [options[0], options[1], options[2], options[3]], correct: practiceOptionIds[correctPosition] },
    expectedConcepts: [variant.concept],
    topics: source.topics,
    difficulty: "中等",
    variantOf: source.kind,
  };
}
