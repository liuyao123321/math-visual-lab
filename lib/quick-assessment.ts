import type { QuestionAssessment, TutorRequest } from "./math-schema";

// Recognize only complete, self-contained tasks. No free-form text, diagrams,
// parameters, missing operands or arbitrary expressions enter this path.
export function quickAssessment(input: TutorRequest): QuestionAssessment | undefined {
  if (input.action !== "solve" || input.imageDataUrl || input.mode === "visual" || input.question.length > 96) return;
  if (/\d\s+\d/.test(input.question)) return;
  const text = input.question.trim().replace(/[。?？]$/, "").replace(/[ \t]+/g, "");
  const arithmetic = /^(?:计算|求值|求)?[-+]?\d+(?:\.\d+)?(?:[+\-×÷*/]\d+(?:\.\d+)?){1,8}(?:=|等于多少|是多少|等于几)?$/.test(text);
  const linear = /^(?:解方程|解|求解|求)?[+-]?(?:[1-9]\d*\*?)?x(?:[+-]\d+)?=[+-]?\d+$/.test(text);
  const power = /^(?:求|对)?(?:f\(x\)=|y=)?-?(?:[1-9]\d*\*?)?x(?:\^[1-9]\d?|²|³)(?:的导数|求导)$/.test(text);
  if (!arithmetic && !linear && !power) return;
  return {
    classification: "complete", normalizedQuestion: input.question, missingInformation: [],
    message: "题干完整。", recommendedMode: "concise", visualizationUseful: false,
    modeReason: "题目条件明确，可直接列出关键计算步骤。",
  };
}
