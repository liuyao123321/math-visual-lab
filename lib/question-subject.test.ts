import { beforeEach, describe, expect, it } from "vitest";
import { inferQuestionSubject, correctMistakeSubject } from "./question-subject";
import { readMistakes, STORAGE_KEYS } from "./storage";
import { useMathLabStore } from "./store";
import { mistakeFixture } from "@/testdata/mistake-view";
import { examples } from "./examples";

const screenshotQuestion = "1.计算行列式的值。2.已知二次型 f(x_1,x_2,x_3)，是否存在正交变换将 f 化成 g？3.设 H=E-3uu^T，求 H^n 的迹。";

describe("question subject correction", () => {
  beforeEach(() => { localStorage.clear(); useMathLabStore.setState({ mistakes: [] }); });

  it.each([
    [screenshotQuestion, "线性代数"],
    ["求二次型的标准形及其正定条件。", "线性代数"],
    ["求矩阵乘法 AB。", "线性代数"],
    ["计算 \\det(A)，其中 A=\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}", "线性代数"],
    ["Find the eigenvalues of A.", "线性代数"],
    ["求随机变量 X 的分布函数及方差。", "概率统计"],
    ["求正态分布 N(0,1) 的概率。", "概率统计"],
    ["求导数 f'(x)。", "高等数学"],
    ["求三重积分。", "高等数学"],
    ["计算换元积分的雅可比行列式。", "高等数学"],
    ["求函数极限并计算 Jacobian determinant。", "高等数学"],
    ["求向量场沿曲线的积分。", "高等数学"],
  ])("classifies the actual mathematical topic in %s", (question, subject) => {
    expect(inferQuestionSubject(question)).toBe(subject);
  });

  it.each([
    "求概率密度函数的积分。",
    "求正交矩阵值函数的导数。",
    "通过特征值判断随机变量的协方差。",
    "求二次函数的顶点。",
    "题目图片模糊。",
  ])("retains model judgment when topics cross or evidence is insufficient in %s", (question) => {
    const record = mistakeFixture("ambiguous", { question, subject: "其他", solution: { ...examples[0], subject: "其他" } });
    expect(inferQuestionSubject(question)).toBeUndefined();
    expect(correctMistakeSubject(record)).toBe(record);
  });

  it("corrects a legacy misfiled question and its snapshot while preserving the stored original", () => {
    const record = mistakeFixture("legacy-linear", { question: screenshotQuestion, note: "保留我的笔记", attempts: 4, mastery: "reviewing" });
    const raw = JSON.stringify([record]);
    localStorage.setItem(STORAGE_KEYS.mistakes, raw);
    const [corrected] = readMistakes();
    expect(corrected).toEqual({ ...record, subject: "线性代数", solution: { ...record.solution, subject: "线性代数" } });
    expect(localStorage.getItem(STORAGE_KEYS.mistakes)).toBe(raw);
    expect(record.subject).toBe("高等数学");
  });

  it("saves new mistakes with the same corrected subject in the record and solution", () => {
    const saved = useMathLabStore.getState().addMistake({
      solution: { ...examples[0], normalizedQuestion: screenshotQuestion },
      errorReason: "计算错误", note: "测试用笔记",
    });
    expect(saved.subject).toBe("线性代数");
    expect(saved.solution.subject).toBe("线性代数");
    expect(readMistakes()[0].id).toBe(saved.id);
  });
});
