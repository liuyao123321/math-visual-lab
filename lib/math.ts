import { compile } from "mathjs";
import type { VisualizationSpec } from "@/lib/math-schema";

const SAFE_EXPRESSION = /^[0-9a-zA-Z_+\-*/^().,\s]+$/;
const SAFE_BUILT_INS = new Set(["x", "pi", "e", "sin", "cos", "tan", "exp", "log", "sqrt", "abs", "min", "max", "ceil", "floor", "round"]);

export function compileSafeExpression(expression: string, allowedVariables: string[] = []) {
  const allowed = new Set([...SAFE_BUILT_INS, ...allowedVariables]);
  const identifiers = expression.replace(/\b(?:\d+\.?\d*|\.\d+)[eE][+-]?\d+\b/g, "0").match(/[a-zA-Z_][a-zA-Z0-9_]*/g) ?? [];
  if (!SAFE_EXPRESSION.test(expression) || expression.length > 200 || identifiers.some((name) => !allowed.has(name))) {
    throw new Error("表达式包含不支持的内容");
  }
  const compiled = compile(expression);
  return (scope: Record<string, number>, sqrtOverride?: (value: number) => number) => {
    const value = compiled.evaluate(sqrtOverride ? { ...scope, sqrt: sqrtOverride } : scope);
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    return value;
  };
}

export function sampleExpression(expression: string, domain: [number, number], parameters: Record<string, number>, points = 161) {
  const fn = compileSafeExpression(expression, Object.keys(parameters));
  const x: number[] = [];
  const y: Array<number | null> = [];
  const [min, max] = domain;
  for (let index = 0; index < points; index += 1) {
    const value = min + (index / (points - 1)) * (max - min);
    x.push(value);
    try { y.push(fn({ ...parameters, x: value })); } catch { y.push(null); }
  }
  return { x, y };
}

export function evaluateExpression(expression: string, parameters: Record<string, number>) {
  try {
    return compileSafeExpression(expression, Object.keys(parameters))(parameters);
  } catch {
    return null;
  }
}

export function defaultParameterValues(spec?: VisualizationSpec) {
  return Object.fromEntries((spec?.parameters ?? []).map((item) => [item.key, item.defaultValue]));
}

export { reportSummary } from "./study-report";
