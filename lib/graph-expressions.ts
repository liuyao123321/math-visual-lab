import { parse, type MathNode } from "mathjs";
import { compileSafeExpression } from "./math";

export type XY = [number, number];
export type XYZ = [number, number, number];
type Sample = number | null;
type Evaluator = ReturnType<typeof compileSafeExpression>;
export type Segment = [XY, XY];

export function evaluateSafely(fn: Evaluator, scope: Record<string, number>) {
  try { return fn(scope); } catch { return null; }
}

/** Inspect the parsed tree so function names and scientific notation aren't sliders. */
export function expressionVariables(expression: string, independent: string[]) {
  const free = new Set<string>();
  parse(expression).traverse((node, property, parent) => {
    if (node.type !== "SymbolNode" || parent?.type === "FunctionNode" && property === "fn") return;
    const key = node.toString();
    if (independent.includes(key) || key === "pi" || key === "e") return;
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,11}$/.test(key) || ["x", "y", "z", "t", "constructor", "prototype"].includes(key)) {
      throw new Error("表达式包含无效的变量。");
    }
    free.add(key);
  });
  if (free.size > 4) throw new Error("每个表达式最多使用 4 个自由参数。");
  return [...free];
}

export function affineCoefficients(expression: string, variables: string[]) {
  // Accept only sums of numeric constants and constant multiples of variables.
  // A numeric check at a few points could misclassify a nonlinear equation.
  type Affine = { constant: number; coefficients: number[] };
  function visit(node: MathNode): Affine {
    const zero = variables.map(() => 0);
    const invalid = () => { throw new Error("请输入一次方程，例如 x + 2y + 3z = 4。"); };
    if (node.type === "ParenthesisNode" && "content" in node) return visit(node.content as MathNode);
    if (node.type === "ConstantNode") return { constant: Number(node.toString()), coefficients: zero };
    if (node.type === "SymbolNode") {
      const index = variables.indexOf(node.toString());
      if (index < 0) return invalid();
      zero[index] = 1;
      return { constant: 0, coefficients: zero };
    }
    if (node.type !== "OperatorNode" || !("args" in node) || !("op" in node)) return invalid();
    const [a, b] = (node.args as MathNode[]).map(visit);
    const scale = (item: Affine, factor: number): Affine => ({
      constant: item.constant * factor, coefficients: item.coefficients.map((coefficient) => coefficient * factor),
    });
    if (!b) return node.op === "-" ? scale(a, -1) : node.op === "+" ? a : invalid();
    if (node.op === "+" || node.op === "-") {
      const rhs = scale(b, node.op === "-" ? -1 : 1);
      return { constant: a.constant + rhs.constant, coefficients: a.coefficients.map((value, index) => value + rhs.coefficients[index]) };
    }
    if (node.op === "*") {
      if (a.coefficients.every((value) => value === 0)) return scale(b, a.constant);
      if (b.coefficients.every((value) => value === 0)) return scale(a, b.constant);
    }
    if (node.op === "/" && b.constant && b.coefficients.every((value) => value === 0)) return scale(a, 1 / b.constant);
    return invalid();
  }
  const result = visit(parse(expression));
  if (![result.constant, ...result.coefficients].every(Number.isFinite) || result.coefficients.every((value) => value === 0)) {
    throw new Error("方程需要至少一个非零坐标系数。");
  }
  return [...result.coefficients, -result.constant];
}

export function curveProbe(fn: Evaluator, x: number, scope: Record<string, number>) {
  const y = evaluateSafely(fn, { ...scope, x });
  if (y === null) return;
  const h = Math.max(1, Math.abs(x)) * 1e-5;
  const left = evaluateSafely(fn, { ...scope, x: x - h });
  const right = evaluateSafely(fn, { ...scope, x: x + h });
  let slope: number | undefined;
  if (left !== null && right !== null) {
    const a = (y - left) / h, b = (right - y) / h;
    if (Number.isFinite(a + b) && Math.abs(a - b) <= 0.002 * Math.max(1, Math.abs(a), Math.abs(b))) slope = (a + b) / 2;
  }
  return { x, y, slope };
}

/** Sample the zero set in the visible window using bounded marching triangles. */
export function implicitSegments(fn: Evaluator, [x, y]: [XY, XY], scope: Record<string, number>, size = 88) {
  const xs = Array.from({ length: size + 1 }, (_, i) => x[0] + i * (x[1] - x[0]) / size);
  const ys = Array.from({ length: size + 1 }, (_, i) => y[0] + i * (y[1] - y[0]) / size);
  const samples = ys.map((y) => xs.map((x) => evaluateSafely(fn, { ...scope, x, y })));
  const segments: Segment[] = [];
  function triangle(vertices: XY[], values: Sample[]) {
    if (values.some((value) => value === null) || values.every((value) => value === 0)) return;
    const crossings: XY[] = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      const a = values[i]!, b = values[j]!;
      if (a === 0) crossings.push(vertices[i]);
      if (a !== 0 && b !== 0 && Math.sign(a) !== Math.sign(b)) {
        const [x, y] = vertices[i], [u, v] = vertices[j];
        const tolerance = Math.min(Math.abs(a), Math.abs(b)) * 0.25;
        let lo = 0, hi = 1, lowValue = a, highValue = b;
        // A pole also changes sign. Require the residual to approach zero.
        for (let attempt = 0; attempt < 8; attempt++) {
          const t = attempt % 2 === 0 ? lo + (hi - lo) * lowValue / (lowValue - highValue) : (lo + hi) / 2;
          const point: XY = [x + (u - x) * t, y + (v - y) * t];
          const value = evaluateSafely(fn, { ...scope, x: point[0], y: point[1] });
          if (value === null) break;
          if (Math.abs(value) <= tolerance) { crossings.push(point); break; }
          if (Math.sign(value) === Math.sign(a)) { lo = t; lowValue = value; }
          else { hi = t; highValue = value; }
        }
      }
    }
    if (crossings.length === 2) segments.push([crossings[0], crossings[1]]);
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const a: XY = [xs[c], ys[r]], b: XY = [xs[c + 1], ys[r]], d: XY = [xs[c], ys[r + 1]], e: XY = [xs[c + 1], ys[r + 1]];
      const lo = samples[r], hi = samples[r + 1];
      triangle([a, b, e], [lo[c], lo[c + 1], hi[c + 1]]);
      triangle([a, e, d], [lo[c], hi[c + 1], hi[c]]);
    }
  }
  return segments;
}
