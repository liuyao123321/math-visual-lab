import { describe, expect, it } from "vitest";
import { examples } from "./examples";
import { cartesianDrawingTraces, readDrawing, spaceDrawingTraces, toolInput } from "./graph-construction";
import { plotCoordinates } from "./plot-point-control";

const plane = examples[0].visualization!;
const space = examples.find(({ id }) => id === "example-triple-integral")!.visualization!;
const color = "#336eaa";

describe("user graph constructions", () => {
  it("converts canvas selections to the correct geometric objects", () => {
    const view = { xaxis: { range: [-2, 2], _offset: 40, _length: 200 }, yaxis: { range: [-1, 3], _offset: 20, _length: 200 } };
    const center = plotCoordinates(view, 140, 120)!;
    const edge = plotCoordinates(view, 190, 120)!;
    expect(center).toEqual([0, 1]);
    expect(edge).toEqual([1, 1]);
    expect(plotCoordinates(view, 15, 80)).toBeUndefined();
    const circle = readDrawing(toolInput("circle", [center, edge]), plane, "c1", color);
    const [trace] = cartesianDrawingTraces([circle], [[-2, 2], [-1, 3]]);
    expect(trace).toMatchObject({ uid: "c1", mode: "lines" });
    expect((trace.x as number[])[0]).toBeCloseTo(1);
    expect((trace.y as number[])[30]).toBeCloseTo(2);
  });

  it("draws named coordinates, polygons, vertical lines and formulas on their own domains", () => {
    const commands = ["A = (1, 2)", "Polygon((0, 0), (1, 0), (0, 1))", "x = 3", "f(x) = x²"];
    const traces = cartesianDrawingTraces(commands.map((input, index) => readDrawing(input, plane, String(index), color)), [[-4, 4], [-2, 2]]);
    expect(traces[0]).toMatchObject({ x: [1], y: [2], text: ["A"] });
    expect(traces[1]).toMatchObject({ fill: "toself", x: [0, 1, 0, 0], y: [0, 0, 1, 0] });
    expect(traces[2]).toMatchObject({ x: [3, 3], y: [-2, 2] });
    expect((traces[3].y as number[])[0]).toBe(16);
  });

  it("creates local space coordinates, a plane and a box from the entered values", () => {
    const drawings = ["P = (1, 2, 3)", "z = 1 - x - y", "Box((0, 0, 0), (2, 3, 4))"].map((input, index) => readDrawing(input, space, String(index), color));
    const [point, surface, box] = spaceDrawingTraces(drawings, space);
    expect(point).toMatchObject({ type: "scatter3d", x: [1], y: [2], z: [3] });
    expect(surface.z[0]).toBe(1);
    expect(Math.max(...box.x)).toBe(2);
    expect(Math.max(...box.y)).toBe(3);
    expect(Math.max(...box.z)).toBe(4);
  });

  it("keeps independent parameters off the problem specification and redraws authored formulas", () => {
    const drawing = readDrawing("y = a*x + b", plane, "line", color);
    expect(drawing).toMatchObject({ type: "function", parameters: { a: 1, b: 1 } });
    if (drawing.type !== "function") throw new Error("Expected a function");
    const [trace] = cartesianDrawingTraces([{ ...drawing, parameters: { a: 3, b: -2 } }], [[-2, 2], [-2, 2]]);
    expect((trace.y as number[]).at(-1)).toBe(4);
    expect(plane.parameters).toEqual([]);
    expect(() => readDrawing("y = a+b+c+d+e1", plane, "many", color)).toThrow("最多使用 4 个");
  });

  it("draws sampled implicit ellipses and solves general linear equations directly", () => {
    const bounds: [[number, number], [number, number]] = [[-3, 3], [-3, 3]];
    const ellipse = readDrawing("x^2/4 + y^2 = 1", plane, "ellipse", color);
    const line = readDrawing("2x+3y=6", plane, "line", color);
    const [a, b] = cartesianDrawingTraces([ellipse, line], bounds);
    const xs = a.x as (number | null)[], ys = a.y as (number | null)[];
    expect(xs.length).toBeGreaterThan(50);
    expect(xs.every((x, index) => x === null || Math.abs(x*x/4 + ys[index]!**2 - 1) < 0.01)).toBe(true);
    expect((b.x as number[]).every((x, index) => Math.abs(2*x + 3*(b.y as number[])[index] - 6) < 1e-10)).toBe(true);
    const pole = readDrawing("1/(x-0.01)=0", plane, "pole", color);
    expect(cartesianDrawingTraces([pole], bounds)[0].x).toEqual([]);
  });

  it("renders an arbitrary plane, line, vector and sphere in space", () => {
    const drawings = ["x + 2y = 4", "Line((0,0,0),(1,1,1))", "Vector((0,0,0),(1,2,3))", "Sphere((1,-2,3),2)"]
      .map((source, index) => readDrawing(source, space, String(index), color));
    const [planeTrace, line, vector, sphere] = spaceDrawingTraces(drawings, space);
    expect(planeTrace.type).toBe("mesh3d");
    expect(planeTrace.x.every((x, index) => Math.abs(x + 2*planeTrace.y[index] - 4) < 1e-10)).toBe(true);
    expect(line.x).toEqual(line.y);
    expect(line.y).toEqual(line.z);
    expect(vector).toHaveProperty("arrow.type", "scatter3d");
    expect(sphere.x.every((x, index) => Math.abs((x - 1)**2 + (sphere.y[index] + 2)**2 + (sphere.z[index] - 3)**2 - 4) < 1e-10)).toBe(true);
    expect(() => readDrawing("Sphere((0,0,0),-1)", space, "bad", color)).toThrow();
  });

  it("rejects dimensions and degenerate objects instead of replacing the figure", () => {
    for (const input of ["A = (0, 1, 2)", "x=2=3", "Circle((1, 1), (1, 1))", "Polygon((0, 0), (1, 1), (2, 2))"]) {
      expect(() => readDrawing(input, plane, "invalid", color)).toThrow();
    }
    expect(() => readDrawing("Box((0, 1, 2), (1, 1, 3))", space, "invalid", color)).toThrow();
  });
});
