import { compileSafeExpression, sampleExpression } from "./math";
import type { VisualizationSpec } from "./math-schema";
import { createSpatialTraces } from "./spatial-plot";
import { affineCoefficients, expressionVariables, implicitSegments, type XY, type XYZ } from "./graph-expressions";

export type { XY } from "./graph-expressions";
type Coordinate = XY | XYZ;
type Bounds = [XY, XY];
export const drawingColors = ["#336eaa", "#a14d32", "#665492", "#267567", "#845a21"];
export const drawingLabels = {
  point: "点", segment: "线段", line: "直线", ray: "射线", vector: "向量",
  circle: "圆", polygon: "多边形", function: "函数", surface: "曲面", box: "长方体",
  plane: "平面", sphere: "球面", implicit: "隐式曲线",
};
const commandNames = { segment: "Segment", line: "Line", ray: "Ray", vector: "Vector", circle: "Circle", polygon: "Polygon", box: "Box" };
type Command = keyof typeof commandNames;
export type DrawingTool = "point" | Exclude<Command, "box">;
type Shape = { type: Command | "point"; points: Coordinate[] }
  | { type: "function" | "implicit" | "surface"; expression: string; parameters: Record<string, number> }
  | { type: "plane"; coefficients: [number, number, number, number] }
  | { type: "sphere"; center: XYZ; radius: number };
export type Drawing = Shape & { id: string; input: string; name: string; color: string };
const coordinateText = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i;
const extent = 1e5;

export function toolInput(type: DrawingTool, points: readonly XY[]) {
  const values = points.map((point) => "(" + point.join(", ") + ")");
  return type === "point" ? values[0] : commandNames[type] + "(" + values.join(", ") + ")";
}

export function readDrawing(input: string, spec: VisualizationSpec, id: string, color: string): Drawing {
  if (!input.trim() || input.length > 400) throw new Error("请输入 400 字以内的公式或坐标。");
  const text = input.trim().replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, digits: string) => "^" + [...digits].map((digit) => "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(digit)).join(""))
    .normalize("NFKC").replace(/[−–]/g, "-").replace(/×/g, "*").replace(/÷/g, "/").replace(/π/g, "pi").trim();
  const space = spec.kind === "space";
  const named = text.match(/^([a-zA-Z][a-zA-Z0-9_]{0,15})\s*=\s*(?=\()/);
  const body = named ? text.slice(named[0].length) : text;
  const command = body.match(/^([a-z]+)\s*\((.*)\)$/i);
  const type = command && (Object.keys(commandNames) as Command[]).find((key) => command[1].toLowerCase() === key);
  const metadata = { id, input: input.trim(), color };
  const sphere = space && body.match(/^sphere\s*\(\s*\(([^()]+)\)\s*,\s*([^(),]+)\)$/i);
  if (sphere) {
    const center = sphere[1].split(",").map((value) => value.trim());
    const radius = Number(sphere[2]);
    if (center.length !== 3 || center.some((value) => !coordinateText.test(value) || Math.abs(Number(value)) > extent) ||
        !coordinateText.test(sphere[2].trim()) || !(radius > 0 && radius <= extent)) {
      throw new Error("球面需要三个球心坐标和正半径，例如 Sphere((0, 0, 0), 2)。");
    }
    return { ...metadata, type: "sphere", center: center.map(Number) as XYZ, radius, name: named?.[1] ?? drawingLabels.sphere };
  }
  if (type || /^\(\s*[-+.\d]+(?:e[-+]?\d+)?\s*,/i.test(body)) {
    const coordinates = type ? command![2] : body;
    const tokens = coordinates.match(/\([^()]+\)/g) ?? [];
    if (coordinates.trim().replace(/\([^()]+\)/g, "@").replace(/\s/g, "") !== tokens.map(() => "@").join(",")) {
      throw new Error("坐标请写成 (x, y) 或 (x, y, z)，多点用逗号分隔。");
    }
    const points = tokens.map((token) => {
      const parts = token.slice(1, -1).split(",").map((value) => value.trim());
      if (parts.length !== (space ? 3 : 2) || parts.some((value) => !coordinateText.test(value) || Math.abs(Number(value)) > extent)) {
        throw new Error(space ? "请输入三个有效坐标 (x, y, z)。" : "请输入两个有效坐标 (x, y)。");
      }
      return parts.map(Number) as Coordinate;
    });
    const shape = type || "point";
    if (shape === "box" && !space || space && (["circle", "polygon", "ray"] as string[]).includes(shape)) {
      throw new Error(space ? "此工具适用于二维画布。三维可以添加点、线段、直线、向量、平面、曲面、球面和长方体。" : "长方体请在三维画布中添加。");
    }
    const validCount = shape === "point" ? points.length === 1 : shape === "polygon" ? points.length >= 3 && points.length <= 12 : points.length === 2;
    if (!validCount) throw new Error(shape === "polygon" ? "多边形需要 3 到 12 个顶点。" : "这个工具需要 " + (shape === "point" ? "1" : "2") + " 个点。");
    if (new Set(points.map((point) => point.join(","))).size !== points.length) throw new Error("请输入不同的点。");
    if (shape === "box" && points[0].some((value, axis) => value === points[1][axis])) throw new Error("长方体在三个方向上都需要有长度。");
    if (shape === "polygon" && !points.slice(2).some(([x, y]) =>
      (points[1][0] - points[0][0]) * (y - points[0][1]) !== (points[1][1] - points[0][1]) * (x - points[0][0]))) {
      throw new Error("多边形至少需要三个不共线的顶点。");
    }
    return { ...metadata, type: shape, points, name: named?.[1] ?? drawingLabels[shape] };
  }
  const sides = text.split("=").map((part) => part.trim());
  if (sides.length > 2 || sides.some((part) => !part)) throw new Error("请输入一个完整方程。");
  const [left, right] = sides;
  const namedFunction = left.match(/^([a-zA-Z][a-zA-Z0-9_]{0,15})\(\s*x\s*(,\s*y\s*)?\)$/);
  const explicit = right && (left === (space ? "z" : "y") || namedFunction && Boolean(namedFunction[2]) === space);
  const equality = right ? "(" + left + ")-(" + right + ")" : "";
  if (space && !explicit) {
    if (!equality) throw new Error("请输入 z = f(x, y)、平面方程或空间坐标。");
    const coefficients = affineCoefficients(equality, ["x", "y", "z"]) as [number, number, number, number];
    return { ...metadata, type: "plane", coefficients, name: drawingLabels.plane };
  }
  if (!space && equality && !explicit) {
    try {
      const [a, b, c] = affineCoefficients(equality, ["x", "y"]);
      const point: XY = Math.abs(a) > Math.abs(b) ? [c / a, 0] : [0, c / b];
      const norm = Math.hypot(a, b);
      const points: XY[] = [point, [point[0] - b / norm, point[1] + a / norm]];
      if (points.flat().some((value) => Math.abs(value) > extent)) throw new Error("直线坐标超出范围。");
      return { ...metadata, type: "line", name: drawingLabels.line, points };
    } catch { /* A nonlinear equation is sampled as an implicit curve. */ }
  }
  const shape = space ? "surface" : equality && !explicit ? "implicit" : "function";
  const expression = explicit ? right : equality || left;
  const independent = shape === "function" ? ["x"] : ["x", "y"];
  try {
    const variables = expressionVariables(expression, independent);
    if (space && variables.length) throw new Error("曲面需要已知的常数和坐标 x、y。");
    compileSafeExpression(expression, [...independent, ...variables]);
    const drawing: Drawing = { ...metadata, type: shape, name: namedFunction?.[1] ?? drawingLabels[shape], expression,
      parameters: Object.fromEntries(variables.map((key) => [key, 1])) };
    if (space) spaceDrawingTraces([drawing], spec);
    return drawing;
  } catch (error) {
    throw new Error(space ? "在当前范围无法绘制该曲面，请检查公式和定义域。" :
      error instanceof Error && error.message.includes("自由参数") ? error.message : "无法识别公式。可用 x、y、sin、cos、sqrt 和基本运算。");
  }
}

function traceLabel(drawing: Drawing) {
  return { uid: drawing.id, name: drawing.name, showlegend: false,
    hovertemplate: "%{x:.5g}, %{y:.5g}<extra>%{fullData.name}</extra>" };
}

function linePoints([a, b]: Coordinate[], kind: "line" | "ray", bounds: XY[]): Coordinate[] {
  let low = kind === "ray" ? 0 : -Infinity, high = Infinity;
  const deltas = a.map((value, axis) => b[axis]! - value);
  for (let axis = 0; axis < a.length; axis++) {
    const delta = deltas[axis];
    const [min, max] = bounds[axis];
    if (!delta) {
      if (a[axis]! < min || a[axis]! > max) return [];
      continue;
    }
    const t1 = (min - a[axis]!) / delta, t2 = (max - a[axis]!) / delta;
    low = Math.max(low, Math.min(t1, t2));
    high = Math.min(high, Math.max(t1, t2));
  }
  if (low > high) return [];
  return [low, high].map((t) => a.map((value, axis) => value + t * deltas[axis]) as Coordinate);
}

export function cartesianDrawingTraces(drawings: Drawing[], bounds: Bounds) {
  return drawings.flatMap((drawing): Record<string, unknown>[] => {
    const { type, color } = drawing;
    const trace = { ...traceLabel(drawing), type: "scatter", line: { color, width: 2 }, marker: { color, size: 8 } };
    if (type === "function") return [{ ...trace, ...sampleExpression(drawing.expression, bounds[0], drawing.parameters, 241), mode: "lines", connectgaps: false }];
    if (type === "implicit") {
      const fn = compileSafeExpression(drawing.expression, ["y", ...Object.keys(drawing.parameters)]);
      const segments = implicitSegments(fn, bounds, drawing.parameters);
      return [{ ...trace, x: segments.flatMap(([a, b]) => [a[0], b[0], null]), y: segments.flatMap(([a, b]) => [a[1], b[1], null]), mode: "lines", connectgaps: false }];
    }
    if (!("points" in drawing)) return [];
    let points = drawing.points;
    if (type === "line" || type === "ray") points = linePoints(points, type, bounds);
    if (type === "circle") {
      const [[a, b], [p, q]] = points;
      const r = Math.hypot(p - a, q - b);
      points = Array.from({ length: 121 }, (_, index) => {
        const angle = 2 * Math.PI * index / 120;
        return [a + r * Math.cos(angle), b + r * Math.sin(angle)];
      });
    }
    if (type === "polygon") points = [...points, points[0]];
    return [{
      ...trace, x: points.map(([x]) => x), y: points.map(([, y]) => y),
      mode: type === "point" ? "markers+text" : type === "vector" ? "lines+markers" : "lines",
      ...(type === "point" ? { text: [drawing.name === "点" ? drawing.input : drawing.name], textposition: "top center" } : {}),
      ...(type === "vector" ? { marker: { color, size: [0, 13], symbol: ["circle", "arrow"], angleref: "previous" } } : {}),
      ...(type === "polygon" ? { fill: "toself", fillcolor: color + "24" } : {}),
    }];
  });
}

export function spatialDrawingLayer(drawing: Drawing, spec: VisualizationSpec): VisualizationSpec["layers"][number] | undefined {
  const { id, name: label, color, type } = drawing;
  const common = { id, label, color };
  if (type === "surface") return { ...common, type, expression: drawing.expression };
  if (type === "plane") return { ...common, type, plane: drawing.coefficients };
  if (type === "sphere") {
    const { center: [x, y, z], radius } = drawing;
    const edge = "sqrt(max(0," + radius ** 2 + "-(x-(" + x + "))^2))";
    const height = "sqrt(max(0," + radius ** 2 + "-(x-(" + x + "))^2-(y-(" + y + "))^2))";
    return { ...common, type: "solid", domain: [x - radius, x + radius], yBounds: [y + "-" + edge, y + "+" + edge],
      zBounds: [z + "-" + height, z + "+" + height] };
  }
  if (!("points" in drawing)) return;
  const points = drawing.points as XYZ[];
  if (type === "box") {
    const range = (axis: number): XY => [Math.min(points[0][axis], points[1][axis]), Math.max(points[0][axis], points[1][axis])];
    const [a, b] = range(2);
    return { ...common, type: "solid", domain: range(0), yBounds: range(1).map(String) as [string, string], zBounds: [String(a), String(b)] };
  }
  const spaceBounds = [spec.xDomain, spec.yDomain ?? spec.xDomain, spec.zDomain ?? spec.xDomain].map(([min, max], axis): XY =>
    [Math.min(min, ...points.map((point) => point[axis])), Math.max(max, ...points.map((point) => point[axis]))]);
  const coordinates = type === "line" ? linePoints(points, type, spaceBounds) : points;
  return { ...common, type: type === "point" ? "points3d" : type === "vector" ? "vector3d" : "line3d",
    x: coordinates.map(([x]) => x), y: coordinates.map(([, y]) => y), z: coordinates.map(([, , z]) => z!) };
}

export function spaceDrawingTraces(drawings: Drawing[], spec: VisualizationSpec) {
  return drawings.flatMap((drawing) => {
    const layer = spatialDrawingLayer(drawing, spec);
    if (!layer) return [];
    return createSpatialTraces({ ...spec, layers: [layer] }, []).map((trace) => ({ ...trace, ...traceLabel(drawing),
      hovertemplate: "%{x:.5g}, %{y:.5g}, %{z:.5g}<extra>%{fullData.name}</extra>",
      opacity: trace.type === "mesh3d" ? (layer.type === "solid" ? 0.45 : 0.6) : 1 }));
  });
}
