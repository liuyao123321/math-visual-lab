import { parse, type MathNode, type OperatorNode } from "mathjs";

const maxDegree = 6;

function multiply(a: number[], b: number[]) {
  const result = Array<number>(a.length + b.length - 1).fill(0);
  if (result.length > maxDegree + 1) throw new Error("多项式阶数超出自动配图范围");
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) result[i + j] += a[i] * b[j];
  return result;
}

export function polynomialCoefficients(expression: string) {
  function read(node: MathNode): number[] {
    if (node.type === "ParenthesisNode" && "content" in node) return read(node.content as MathNode);
    if (node.type === "ConstantNode") return [Number(node.toString())];
    if (node.type === "SymbolNode" && node.toString() === "x") return [0, 1];
    if (node.type === "OperatorNode") {
      const { op, args } = node as OperatorNode;
      const [a, b] = args.map(read);
      if (op === "+" || op === "-") {
        const sign = op === "+" ? 1 : -1;
        if (!b) return a.map((value) => value * sign);
        return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? 0) + sign * (b[i] ?? 0));
      }
      if (op === "*") return multiply(a, b);
      if (op === "/" && b.length === 1 && b[0]) return a.map((value) => value / b[0]);
      if (op === "^" && b.length === 1 && Number.isInteger(b[0]) && b[0] >= 0 && b[0] <= maxDegree) {
        let result = [1];
        for (let i = 0; i < b[0]; i++) result = multiply(result, a);
        return result;
      }
    }
    throw new Error("只支持给定系数的低阶多项式");
  }
  const coefficients = read(parse(expression));
  while (coefficients.length > 1 && coefficients.at(-1) === 0) coefficients.pop();
  if (coefficients.some((value) => !Number.isFinite(value))) throw new Error("无效系数");
  return coefficients;
}

export const polynomialDerivative = (values: number[]) => values.slice(1).map((value, i) => value * (i + 1));
export const polynomialValue = (values: number[], x: number) => values.reduceRight((value, coefficient) => value * x + coefficient, 0);

/** Split at derivative roots. Each open interval is monotone and contains at most one root. */
export function polynomialRoots(values: number[]): number[] {
  if (values.length < 2) return [];
  if (values.length === 2) return [-values[0] / values[1]];
  const leading = values.at(-1)!;
  const normalized = values.map((value) => value / leading);
  const bound = 1 + Math.max(...normalized.slice(0, -1).map(Math.abs));
  if (bound > 1e5) throw new Error("零点范围过大");
  const critical = polynomialRoots(polynomialDerivative(normalized)).filter((x) => Math.abs(x) < bound);
  const cuts = [-bound, ...critical, bound];
  const zero = (x: number, y: number) => Math.abs(y) <= 64 * Number.EPSILON * polynomialValue(normalized.map(Math.abs), Math.abs(x));
  const roots = critical.filter((x) => zero(x, polynomialValue(normalized, x)));
  for (let index = 1; index < cuts.length; index++) {
    let a = cuts[index - 1], b = cuts[index];
    let ya = polynomialValue(normalized, a);
    const yb = polynomialValue(normalized, b);
    if (zero(a, ya) || zero(b, yb) || Math.sign(ya) === Math.sign(yb)) continue;
    for (let i = 0; i < 80; i++) {
      const x = (a + b) / 2;
      const y = polynomialValue(normalized, x);
      if (y === 0 || x === a || x === b) { a = b = x; break; }
      if (Math.sign(y) === Math.sign(ya)) { a = x; ya = y; }
      else b = x;
    }
    roots.push((a + b) / 2);
  }
  return roots.sort((a, b) => a - b);
}
