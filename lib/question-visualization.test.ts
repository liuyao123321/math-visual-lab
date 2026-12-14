import { describe, expect, it } from "vitest";
import { plotFromQuestion, questionPlotLayers } from "./question-visualization";
import { createSpatialTraces, spatialSolidBounds } from "./spatial-plot";
import { spatialLessonForStep } from "./step-visualization";
import papers from "@/data/practice/papers.json";

const questions = papers.flatMap(({ paper }) => paper.questions.map(({ question }) => question));

describe("figures computed from the question", () => {
  it("uses the given integrand and bounds and reveals shading only for the steps that use it", () => {
    const plot = plotFromQuestion("计算 \\(\\int_{-1}^{2} (2x-x^{2})\\,dx\\)。")!;
    expect(plot.spec.layers.find(({ id }) => id === "area")).toMatchObject({ domain: [-1, 2], expression: "(2x-x^(2))" });
    const step = { id: "s1", title: "求一个原函数", explanation: "逐项积分。", basis: "", formulas: [], visualLayerIds: [] };
    expect(questionPlotLayers(plot, step)).toEqual(["curve"]);
    expect(questionPlotLayers(plot, { ...step, title: "代入积分上下限" })).toEqual(["curve", "area", "bounds"]);
    expect(plotFromQuestion("计算 \\int_0^1 2x\\,dx")?.spec.layers[0]).toMatchObject({ domain: [0, 1], expression: "2x" });
    expect(plotFromQuestion("计算 \\int_0^1 \\frac{1}{x-0.2}\\,dx")).toBeUndefined();
  });

  it("marks a repeated root and the stationary points of a fixed polynomial", () => {
    const plot = plotFromQuestion("求 f(x)=(x-1)^2*(x+2) 的零点和驻点。")!;
    expect(plot.spec.kind).toBe("cartesian");
    expect(plot.spec.layers.find(({ id }) => id === "zeros")?.x).toEqual([-2, 1]);
    expect(plot.spec.layers.find(({ id }) => id === "stationary")?.x).toEqual([-1, 1]);
    expect(plotFromQuestion("求 f(x)=ax^2+3 的顶点。")).toBeUndefined();
  });

  it("fills between the actual curves and preserves a vertical normal", () => {
    const plot = plotFromQuestion("求两条曲线 y=x^2 与 y=2x 所围成的面积。")!;
    expect(plot.spec.layers.find(({ type }) => type === "area")).toMatchObject({ domain: [0, 2], expression: "2x", lowerExpression: "x^2" });
    const normal = plotFromQuestion("求 f(x)=x^2 在 x=0 处的法线方程。")!;
    expect(normal.spec.layers.find(({ label }) => label === "法线")).toMatchObject({ x: [0, 0], y: [-1, 1] });
  });

  it("constructs the tangent plane and verifies the stated contact point", () => {
    const spec = plotFromQuestion("求曲面 z=x^2-y^2 在点 P(1,2,-3) 处的切平面和法向量。")!.spec;
    expect(spec.layers.find(({ id }) => id === "plane")).toMatchObject({ plane: [-2, 4, 1, 3] });
    expect(createSpatialTraces(spec, [] )).toHaveLength(4);
    expect(plotFromQuestion("求曲面 z=x^2-y^2 在点 P(1,2,9) 处的切平面。")).toBeUndefined();
  });

  it("renders the given cylinder as a surface and supports fixed-space vectors", () => {
    const spec = plotFromQuestion("画出圆柱面 x²+y²=9。")!.spec;
    expect(spec.kind).toBe("space");
    const [cylinder] = createSpatialTraces(spec, []);
    expect(cylinder.x.every((x, index) => Math.abs(x*x + cylinder.y[index]**2 - 9) < 1e-10)).toBe(true);
    expect(plotFromQuestion("作图说明向量a=(1,2,3)的方向。")?.spec.layers[0]).toMatchObject({ type: "vector3d", x: [0, 1], z: [0, 3] });
  });

  it("computes a non-unit tetrahedron and shows its actual projection, height and slice", () => {
    const plot = plotFromQuestion("求第一卦限内由平面 2x+y+3z=6 与三个坐标平面围成的四面体体积。")!;
    expect(plot.spec).toMatchObject({ xDomain: [0, 3], yDomain: [0, 6], zDomain: [0, 2] });
    expect(createSpatialTraces(plot.spec, []).length).toBe(3);
    const solid = plot.spec.layers.find(({ id }) => id === "solid")!;
    expect(spatialSolidBounds(plot.spec, solid).heightAt(1, 1)).toMatchObject({ lower: 0, upper: 1 });
    const focus = (title: string) => {
      const step = { id: "test", title, explanation: title, basis: "", formulas: [], visualLayerIds: [] };
      return spatialLessonForStep(plot.spec, { ...step, visualLayerIds: questionPlotLayers(plot, step) })?.mode;
    };
    expect(["求底面投影", "确定竖直上下限", "计算四面体体积"].map(focus)).toEqual(["projection", "height", "section"]);
  });

  it("does not draw an invented tangent through a cusp or assume missing bounds", () => {
    expect(plotFromQuestion("求函数 f(x)=abs(x) 在 x=0 处的切线。")).toBeUndefined();
    expect(plotFromQuestion("计算不定积分 \\int x dx。")).toBeUndefined();
    expect(plotFromQuestion("求由平面 x+y+z=1 围成的体积。")).toBeUndefined();
  });

  it("draws the shared volume for the existing symbolic two-sphere question", () => {
    const question = questions.find((item) => item.includes("(z-2R)^2"))!;
    const spec = plotFromQuestion(question)!.spec;
    expect(spec.title).toContain("按 R = 1 等比显示");
    expect(spec.xDomain[1]).toBeCloseTo(Math.sqrt(3));
    expect(spec.zDomain).toEqual([0, 2]);
    expect(createSpatialTraces(spec, [])).toHaveLength(1);
    const geometry = spatialSolidBounds(spec, spec.layers[0]);
    expect(geometry.heightAt(0, 0)).toMatchObject({ lower: 0, upper: 2 });
    const edge = geometry.heightAt(Math.sqrt(3), 0);
    expect(edge.upper).toBeCloseTo(1);
    expect(edge.lower).toBeCloseTo(1);
  });

  it("keeps a numeric hemisphere at its stated scale and skips unknown intersections", () => {
    const spec = plotFromQuestion("计算球体 x²+y²+z²≤9 在 z≥0 的部分体积。")!.spec;
    expect(spec.xDomain).toEqual([-3, 3]);
    expect(spec.zDomain).toEqual([0, 3]);
    expect(createSpatialTraces(spec, [])).toHaveLength(1);
    expect(plotFromQuestion("计算球体 x²+y²+z²≤9 与锥面围成的部分体积。")).toBeUndefined();
    expect(plotFromQuestion("计算球体 x²+y²+z²≤9 且 z≥0.5 的部分体积。")).toBeUndefined();
  });

  it("builds the existing cone and plane question, and labels the symbolic cone example", () => {
    const planeQuestion = questions.find((item) => item.includes("锥面 $z=\\sqrt{x^2+y^2}$ 和 $z=1$"))!;
    const plane = plotFromQuestion(planeQuestion)!.spec;
    expect(createSpatialTraces(plane, [])).toHaveLength(1);
    expect(spatialSolidBounds(plane, plane.layers[0]).heightAt(0.25, 0)).toMatchObject({ lower: 0.25, upper: 1 });
    const ballQuestion = questions.find((item) => item.includes("球面 $r=2a\\cos\\varphi$ 与内接锥面"))!;
    const ball = plotFromQuestion(ballQuestion)!.spec;
    expect(ball.title).toContain("示意取 a = 1，α = π/4");
    expect(createSpatialTraces(ball, [])).toHaveLength(1);
    expect(spatialSolidBounds(ball, ball.layers[0]).heightAt(0, 0)).toMatchObject({ lower: 0, upper: 2 });
  });
});
