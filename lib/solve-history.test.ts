import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { examples } from "./examples";
import { readSolveHistory, recordSolveHistory, updateHistoryGraph } from "./solve-history";

const solution = { ...examples[0], id: "history-fixture" };

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it("retains the latest explanation for a question and excludes retired demos and incomplete answers", () => {
  vi.spyOn(Date, "now").mockReturnValueOnce(10).mockReturnValueOnce(20).mockReturnValueOnce(30);
  recordSolveHistory("题目一", solution, "concise");
  recordSolveHistory("题目二", solution, "detailed");
  recordSolveHistory("题目一", solution, "visual");
  recordSolveHistory("演示", examples[0], "visual");
  recordSolveHistory("未完成", { ...solution, status: "needs_more_info" }, "detailed");
  expect(readSolveHistory()).toMatchObject([
    { question: "题目一", savedAt: 30, mode: "visual" },
    { question: "题目二", savedAt: 20, mode: "detailed" },
  ]);
});

it("updates only the matching historical diagram without moving or recreating it", () => {
  recordSolveHistory("题目一", { ...solution, visualization: undefined }, "detailed");
  recordSolveHistory("题目二", { ...solution, id: "later" }, "concise");
  updateHistoryGraph(solution);
  expect(readSolveHistory()).toMatchObject([{ question: "题目二" }, { question: "题目一", solution: { visualization: solution.visualization } }]);
  localStorage.clear();
  updateHistoryGraph(solution);
  expect(readSolveHistory()).toEqual([]);
});

it("keeps the previous history if the browser denies a new write", () => {
  expect(recordSolveHistory("保留的题目", solution, "concise")).toBe(true);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
  expect(recordSolveHistory("新题目", solution, "detailed")).toBe(false);
  expect(readSolveHistory()).toMatchObject([{ question: "保留的题目" }]);
});
