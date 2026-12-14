import type { QuestionAssessment, SolveResult } from "./math-schema";

const radialIntegral = /^(?:设)?([A-Z])(?:是|为)从([A-Z])\(([+-]?\d{1,4}),([+-]?\d{1,4})\)到([A-Z])\(([+-]?\d{1,4}),([+-]?\d{1,4})\)的不(?:经过|通过)原点的光滑曲线[,;。](?:求|计算)\\int_(?:([A-Z])|\{([A-Z])\})\\frac\{xdx\+ydy\}\{\\sqrt\{x\^2\+y\^2\}\}[。.?]?$/;

export function calculateRadialLineIntegral(question: string) {
  if (/\d\s+\d/.test(question)) return;
  const input = question.normalize("NFKC").replace(/−/g, "-")
    .replace(/\\(?:[()[\],;!]|left\b|right\b)|[$\s]/g, "")
    .replace(/\^\{2\}/g, "^2");
  const match = radialIntegral.exec(input);
  if (!match) return;
  const [, curve, start, ax, ay, end, bx, by, path, bracedPath] = match;
  if (curve !== (path ?? bracedPath)) return;

  const startSquared = Number(ax) ** 2 + Number(ay) ** 2;
  const endSquared = Number(bx) ** 2 + Number(by) ** 2;
  if (!startSquared || !endSquared) return;

  const startRadius = Math.sqrt(startSquared);
  const endRadius = Math.sqrt(endSquared);
  const startLatex = Number.isInteger(startRadius) ? String(startRadius) : "\\sqrt{" + startSquared + "}";
  const endLatex = Number.isInteger(endRadius) ? String(endRadius) : "\\sqrt{" + endSquared + "}";
  const difference = endLatex + "-" + startLatex;
  let answer = difference;
  if (startSquared === endSquared) answer = "0";
  else if (Number.isInteger(startRadius) && Number.isInteger(endRadius)) answer = String(endRadius - startRadius);

  const assessment: QuestionAssessment = {
    classification: "complete", normalizedQuestion: question, message: "题干完整。", missingInformation: [],
    recommendedMode: "concise", visualizationUseful: false, modeReason: "用全微分公式计算两端点的距离差。",
  };
  const solution: Pick<SolveResult, "normalizedQuestion" | "subject" | "questionType" | "topics" | "difficulty" | "status" | "finalAnswerLatex">
    & { steps: Array<Omit<SolveResult["steps"][number], "visualLayerIds">> } = {
    normalizedQuestion: question,
    subject: "高等数学", questionType: "第二型曲线积分", topics: ["全微分", "曲线积分的路径无关性"],
    difficulty: "基础", status: "solved", finalAnswerLatex: answer,
    steps: [
      {
        id: "radial-differential", title: "识别被积式的原函数",
        explanation: "曲线不经过原点，因此到原点的距离函数沿整条曲线可微。求它的全微分，正好得到被积式。",
        formulas: ["r(x,y)=\\sqrt{x^2+y^2}", "dr=\\frac{x\\,dx+y\\,dy}{\\sqrt{x^2+y^2}}"],
        basis: "多元函数的链式法则。",
      },
      {
        id: "radial-endpoints", title: "计算终点与起点的距离差",
        explanation: "沿曲线对全微分积分，得到终点到原点的距离减去起点到原点的距离。",
        formulas: [
          "r(" + start + ")=\\sqrt{" + startSquared + "}" + (Number.isInteger(startRadius) ? "=" + startLatex : ""),
          "r(" + end + ")=\\sqrt{" + endSquared + "}" + (Number.isInteger(endRadius) ? "=" + endLatex : ""),
          "\\int_" + curve + " dr=r(" + end + ")-r(" + start + ")=" + difference + (answer !== difference ? "=" + answer : ""),
        ],
        basis: "沿曲线应用微积分基本定理。",
      },
    ],
  };
  return { assessment, solution };
}
