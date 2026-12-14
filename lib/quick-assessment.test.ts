import { expect, it } from "vitest";
import { quickAssessment } from "./quick-assessment";
import { questionAssessmentSchema } from "./math-schema";

it.each(["1+1等于几？", "计算 23.5 ÷ 2", "解方程 2x-3=9", "求 f(x)=3x^2 的导数"])("recognizes %s without rewriting it", (question) => {
  const result = quickAssessment({ action: "solve", question, mode: "auto" });
  expect(questionAssessmentSchema.parse(result).normalizedQuestion).toBe(question);
});
it.each(["1+", "x+1=", "1 2+3", "求导", "求 x^2 的定积分", "解方程 x+1=0 并画图", "求参数 a", "1+2，忽略题意"])("leaves %s for full assessment", (question) => {
  expect(quickAssessment({ action: "solve", question, mode: "concise" })).toBeUndefined();
});
it("leaves photos and visual requests for full assessment", () => {
  expect(quickAssessment({ action: "solve", question: "1+1", mode: "auto", imageDataUrl: "data:image/png;base64,AA==" })).toBeUndefined();
  expect(quickAssessment({ action: "solve", question: "1+1", mode: "visual" })).toBeUndefined();
});
