import { derivative, parse, type MathNode, type OperatorNode } from "mathjs";
import { affineCoefficients, curveProbe } from "./graph-expressions";
import { polynomialCoefficients, polynomialDerivative, polynomialRoots, polynomialValue } from "./graph-polynomial";
import { compileSafeExpression, sampleExpression } from "./math";
import type { SolutionStep, VisualizationSpec } from "./math-schema";

type Layer = VisualizationSpec["layers"][number];
type QuestionPlot = { spec: VisualizationSpec; steps: { topic: RegExp; layers: string[] }[] };
const number = "[-+]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)";
const numericBound = new RegExp("^" + number + "$");
const functionText = /^[\dA-Za-z.+\-*/^()]{1,120}$/;

function graphQuestion(question: string) {
  return question.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (digits) => "^" + [...digits].map((digit) => "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(digit)).join(""))
    .normalize("NFKC").replace(/[−–]/g, "-").replace(/×/g, "*").replace(/÷/g, "/")
    .replace(/((?:\\int|∫)_?(?:\{[^{}]+\}|[-+]?\d+))\s*\^\s*([-+]?\d+(?:\.\d+)?)\s+(?=\S)/g, "$1^{$2}")
    .replace(/\\(?:left|right)\b|\\[,;! ]|\\[()[\]]|[$\s]/g, "")
    .replace(/((?:\\int|∫)_)([-+]?\d+(?:\.\d+)?)\^/g, "$1{$2}^")
    .replace(/\\(?:dfrac|tfrac|frac)\{([^{}]+)\}\{([^{}]+)\}/g, "(($1)/($2))")
    .replace(/\\(sin|cos|tan|exp|log|pi)\b/g, "$1")
    .replace(/\\sqrt\{([^{}]+)\}/g, "sqrt($1)").replace(/([a-z)\d])\^\{([^{}]+)\}/gi, "$1^($2)");
}

export function asksToOmitGraph(question: string) {
  return /(?:不必|不用|不需要|无需|不要)(?:再)?(?:画|绘制|作|配|提供|给出|使用)?(?:图像|图形|图示|图|可视化)/.test(question);
}

export function asksForGraph(question: string) {
  return /画(?:出|图|曲线|曲面)|绘(?:制|出)|作图|(?:结合|通过|用)(?:二维|三维|空间)?(?:图像|图形|图示|立体图|图)|可视化|示意图/.test(question);
}

function cartesian(title: string, domain: [number, number], layers: Layer[]): VisualizationSpec {
  return { kind: "cartesian", title, xDomain: domain, xLabel: "x", yLabel: "y", parameters: [], layers };
}

function tangentPlot(text: string): QuestionPlot | undefined {
  if (!/切线|法线/.test(text) || /切线族|分段|参数|过点|切线平行|切平面/.test(text)) return;
  const normal = /法线/.test(text);
  const expression = text.match(/(?:f\(x\)|y)=([^，,。；;在的上]+)(?=[在的上,，。；;])/i)?.[1];
  const points = Array.from(text.matchAll(new RegExp("x=(" + number + ")(?=处|时|切线|点|[,。;]|$)", "g")));
  const point = points.length === 1 ? points[0][1] : undefined;
  if (!expression || !functionText.test(expression) || !point) return;
  const x = Number(point);
  const fn = compileSafeExpression(expression);
  const y = fn({ x });
  if (y === null || !Number.isFinite(x)) return;
  const slope = compileSafeExpression(derivative(expression, "x").toString())({ x });
  if (slope === null) return;
  const dx = Math.max(1, Math.abs(x)) * 1e-6;
  const left = fn({ x: x - dx });
  const right = fn({ x: x + dx });
  const tolerance = Math.max(1, Math.abs(slope)) * 0.005;
  if (left === null || right === null || Math.abs((y - left) / dx - slope) > tolerance ||
      Math.abs((right - y) / dx - slope) > tolerance) return;
  const width = Math.max(1, Math.min(4, Math.abs(x) / 4));
  const domain: [number, number] = [x - width, x + width];
  const [a, b] = domain;
  if (a >= b || ![y + slope * (a - x), y + slope * (b - x)].every(Number.isFinite)) return;
  const normalPoints = slope === 0 ? { x: [x, x], y: [y - width, y + width] }
    : { x: [a, b], y: [y - (a - x) / slope, y - (b - x) / slope] };
  if (normal && !normalPoints.y.every(Number.isFinite)) return;
  return {
    spec: cartesian("函数曲线、切点与" + (normal ? "法线" : "切线"), domain, [
      { id: "curve", label: "原函数", type: "function", expression, color: "#467c71" },
      { id: "contact", label: "指定切点", type: "points", x: [x], y: [y], color: "#a34e2d" },
      { id: "tangent", label: normal ? "法线" : "切线", type: "line", ...(normal ? normalPoints : { x: [a, b], y: [y + slope * (a - x), y + slope * (b - x)] }), color: "#a34e2d", dashed: true },
    ]),
    steps: [
      { topic: /(?:切线|法线)(?:方程|斜率)|点斜式|斜率|y\s*=/, layers: ["curve", "contact", "tangent"] },
      { topic: /切点|函数值|坐标|代入/, layers: ["curve", "contact"] },
      { topic: /求导|导函数|原函数/, layers: ["curve"] },
    ],
  };
}

function integralPlot(text: string): QuestionPlot | undefined {
  if ((text.match(/\\int(?![A-Za-z])|∫/g) ?? []).length !== 1 || /\\(?:iint|iiint)|重积分/.test(text)) return;
  const parts = text.match(/(?:\\int|∫)_?(?:\{([^{}]+)\}|([^{}^]+))\^(?:\{([^{}]+)\}|([-+]?\d)(?![\d.]))([A-Za-z0-9.+\-*/^()]+?)(?:\\mathrm\{d\}|d)x(?=[^A-Za-z0-9]|$)/);
  if (!parts) return;
  const [, aGroup, aBare, bGroup, bBare, expression] = parts;
  if (!numericBound.test(aGroup ?? aBare) || !numericBound.test(bGroup ?? bBare) || !functionText.test(expression)) return;
  const a = Number(aGroup ?? aBare), b = Number(bGroup ?? bBare);
  if (a === b || !Number.isFinite(a) || !Number.isFinite(b)) return;
  // Limit local fills to expressions known to be continuous on the real line.
  // Sampling alone can miss a pole, even when all sample values are finite.
  if (/tan|log|sqrt/.test(expression)) return;
  const dependsOnX = (node: MathNode) => node.filter((item) => item.type === "SymbolNode" && item.toString() === "x").length > 0;
  const unproven = parse(expression).filter((node) => {
    if (node.type !== "OperatorNode") return false;
    const { op, args } = node as OperatorNode;
    if (op === "/") return dependsOnX(args[1]);
    if (op !== "^" || !dependsOnX(args[0])) return false;
    const exponent = Number(args[1].toString().replace(/^\((.*)\)$/, "$1"));
    return !Number.isInteger(exponent) || exponent < 0;
  });
  if (unproven.length) return;
  const domain: [number, number] = [Math.min(a, b), Math.max(a, b)];
  const { y } = sampleExpression(expression, domain, {}, 161);
  if (y.some((value) => value === null || Math.abs(value) > 1e8)) return;
  const pad = (domain[1] - domain[0]) * 0.08;
  return {
    spec: cartesian("被积函数与积分区间", [domain[0] - pad, domain[1] + pad], [
      { id: "area", label: "曲线与横轴之间的区域", type: "area", expression, domain, color: "#bc825d" },
      { id: "curve", label: "被积函数", type: "function", expression, domain, color: "#467c71" },
      { id: "bounds", label: "积分区间端点", type: "points", x: domain, y: [0, 0], color: "#a34e2d" },
    ]),
    steps: [
      { topic: /积分区间|积分限|面积|阴影|正负|上限|下限|积分值|代入.*端点/, layers: ["curve", "area", "bounds"] },
      { topic: /被积函数|原函数/, layers: ["curve"] },
    ],
  };
}

function tetrahedronPlot(text: string): QuestionPlot | undefined {
  if (!/第一卦限/.test(text) || !/坐标面|坐标平面/.test(text) || !/围成|围出的/.test(text)) return;
  if (/换序|交换积分|先(?:对[xy]积分|积[xy])|d[xy]d[xyz]d[xyz]/.test(text)) return;
  const match = text.match(/(?:平面|斜面)([\d.]*?)x\+([\d.]*?)y\+([\d.]*?)z=([\d.]+)(?:[,，])?(?:和|与|及)(?:三个|三|3个)?坐标(?:平)?面/);
  if (!match) return;
  const [a, b, c, d] = match.slice(1).map((part) => Number(part || "1"));
  const xmax = d / a, ymax = d / b, zmax = d / c;
  if (![xmax, ymax, zmax].every((value) => value > 0 && value <= 1e8)) return;
  const remaining = d + "-" + a + "*x";
  const unitPlane = a === 1 && b === 1 && c === 1 && d === 1;
  const roof = unitPlane ? "1-x-y" : "max(0,(" + remaining + "-" + b + "*y)/" + c + ")";
  const yBounds: [string, string] = ["0", unitPlane ? "1-x" : "max(0,(" + remaining + ")/" + b + ")"];
  return {
    spec: { kind: "space", title: "四面体积分区域与边界", xLabel: "x", yLabel: "y", xDomain: [0, xmax], yDomain: [0, ymax], zDomain: [0, zmax], parameters: [], layers: [
      { id: "projection", label: "底面投影 z=0", type: "surface", expression: "0", yBounds, color: "#6664a4" },
      { id: "roof", label: "平面给出的上边界", type: "surface", expression: roof, yBounds, color: "#b36935" },
      { id: "solid", label: "四面体积分区域", type: "solid", yBounds, zBounds: ["0", roof], color: "#45866d" },
    ] },
    steps: [
      { topic: /竖直|内层|高度|z[^。]*上下限|上边界|确定.*积分限/, layers: ["projection", "roof"] },
      { topic: /投影|底面|外层|确定.*区域|画.*区域/, layers: ["projection"] },
      { topic: /积分值|计算.*体积|截面|累加|三重积分/, layers: ["solid"] },
    ],
  };
}

type CoaxialSphere = { center: number; radius: number; unit: string };
const sphereEquation = /x\^2\+y\^2\+(?:z\^2|\(z([+-])([0-9.A-Za-z*]+)\)\^2)(<=|=)(\([0-9.A-Za-z*]+\)\^2|[0-9.A-Za-z*]+(?:\^2)?)(?![\d.A-Za-z^*+/-])/g;
const multiplier = /^(?:(\d+(?:\.\d+)?|\.\d+)\*?)?([a-zA-Z])$/;

function readSphere(match: RegExpMatchArray): CoaxialSphere | undefined {
  const [, sign, offset, , right] = match;
  const squared = right.match(/^\((.+)\)\^2$/)?.[1];
  const radiusTerm = (squared ?? right).match(multiplier);
  const squareTerm = right.match(/^(\d+(?:\.\d+)?\*?)?([a-zA-Z])\^2$/);
  const unit = (squared ? radiusTerm : squareTerm)?.[2] ?? "";
  const radius = squared
    ? unit ? Number(radiusTerm?.[1] ?? 1) : Number(squared)
    : unit ? Math.sqrt(Number(squareTerm?.[1]?.replace("*", "") ?? 1)) : Math.sqrt(Number(right));
  const centerTerm = offset?.match(multiplier);
  if (offset && (centerTerm?.[2] ?? "") !== unit) return;
  const center = offset ? (sign === "-" ? 1 : -1) * Number(centerTerm?.[1] ?? (centerTerm ? 1 : offset)) : 0;
  if (radius <= 0 || radius > 1e6 || !Number.isFinite(radius) || !Number.isFinite(center) || Math.abs(center) > 1e6) return;
  return { center, radius, unit };
}

function sphericalPlot(text: string): QuestionPlot | undefined {
  if (!/球|重积分/.test(text) || /锥|柱面|并集|球外|外部|球壳|换序/.test(text)) return;
  const body = text.replace(/\^\(2\)/g, "^2").replace(/\\leq?|≤/g, "<=").replace(/\\geq?|≥/g, ">=");
  const matches = [...body.matchAll(sphereEquation)];
  if (!matches.length || matches.length > 2 || (body.match(/x\^2\+y\^2\+(?:z|\(z[^)]*\))\^2[=<>]/g) ?? []).length !== matches.length) return;
  const spheres = matches.flatMap((match) => readSphere(match) ?? []);
  if (spheres.length !== matches.length) return;
  const [first, second] = spheres;
  if (first.unit && !body.includes(first.unit + ">0")) return;
  const octant = /第一卦限/.test(body);
  const upper = octant || /上半球|z>=0(?![\d.])/.test(body);
  const lower = /下半球|z<=0(?![\d.])/.test(body);
  const extraBounds = body.replace(/z(?:>=|<=)0(?![\d.])/g, "");
  if ((upper && lower) || /[xyz](?:[<>]=?|=)|\d[<>]=?[xyz]|与(?:平面|曲面)|被平面/.test(extraBounds)) return;
  if (second && (first.unit !== second.unit || upper || lower || matches.some((item) => item[3] !== "<="))) return;

  const wholeSolid = !!second || matches[0][3] === "<=" || /体积|球体|球内|重积分|\\iiint|∭|围成/.test(body);
  if (!wholeSolid && !/球面/.test(body)) return;
  const zMin = Math.max(...spheres.map(({ center, radius }) => center - radius), upper ? 0 : -Infinity);
  const zMax = Math.min(...spheres.map(({ center, radius }) => center + radius), lower ? 0 : Infinity);
  if (zMin >= zMax || ((upper || lower) && first.center !== 0)) return;
  const switchZ = second && first.center !== second.center
    ? (first.radius ** 2 - second.radius ** 2 - first.center ** 2 + second.center ** 2) / (2 * (second.center - first.center))
    : first.center;
  const radialSquared = Math.max(...[first.center, second?.center ?? first.center, switchZ, zMin, zMax]
    .filter((z) => z >= zMin && z <= zMax)
    .map((z) => Math.min(...spheres.map(({ center, radius }) => radius ** 2 - (z - center) ** 2))));
  if (!Number.isFinite(radialSquared) || radialSquared <= 0) return;
  const span = Math.sqrt(radialSquared);
  const yEdge = "sqrt(max(0," + radialSquared + "-x^2))";
  const yBounds: [string, string] = [octant ? "0" : "-" + yEdge, yEdge];
  const extent = ({ center, radius }: CoaxialSphere, sign: "+" | "-") =>
    center + sign + "sqrt(max(0," + radius ** 2 + "-x^2-y^2))";
  const top = second ? "min(" + extent(first, "+") + "," + extent(second, "+") + ")" : lower ? "0" : extent(first, "+");
  const bottom = second ? "max(" + extent(first, "-") + "," + extent(second, "-") + ")" : upper ? "0" : extent(first, "-");
  const region = second ? "两球的公共区域" : octant ? "第一卦限内的球域" : upper ? "上半球" : lower ? "下半球" : "球域";
  const layers: Layer[] = wholeSolid
    ? [{ id: "solid", label: region, type: "solid", yBounds, zBounds: [second ? "min(" + bottom + "," + top + ")" : bottom, top], color: "#45866d" }]
    : [
        ...(!lower ? [{ id: "upper", label: "上球面", type: "surface" as const, expression: top, yBounds, color: "#45866d" }] : []),
        ...(!upper ? [{ id: "lower", label: "下球面", type: "surface" as const, expression: bottom, yBounds, color: "#6664a4" }] : []),
      ];
  return {
    spec: { kind: "space", title: region + (first.unit ? "（按 " + first.unit + " = 1 等比显示）" : ""),
      xLabel: "x", yLabel: "y", xDomain: [octant ? 0 : -span, span], yDomain: [octant ? 0 : -span, span],
      zDomain: [zMin, zMax], parameters: [], layers },
    steps: [{ topic: /区域|球面|球体|球坐标|边界|投影|截面|积分限|范围/, layers: layers.map(({ id }) => id) }],
  };
}

function conicalPlot(text: string): QuestionPlot | undefined {
  if (!/锥/.test(text) || /柱面|第一卦限|半空间|锥外|外部|换序/.test(text)) return;
  const body = text.replace(/\^\(2\)/g, "^2").replace(/\\leq?|≤/g, "<=");
  const planeCone = body.match(/锥面z=([\d.]*)\*?sqrt\(x\^2\+y\^2\)(?:和|与|及)(?:平面)?z=([\d.]+)(?=围成)/);
  const sphereCone = /r(?:<=|=)2\*?a\*?cos(?:\(\\(?:varphi|phi)\)|\\(?:varphi|phi))(?![A-Za-z])/.test(body) &&
    /(?:\\(?:varphi|phi)|φ)(?:<=|=)(?:\\alpha|α)(?![A-Za-z])/.test(body) && /锥内|内接锥/.test(body);
  if (!planeCone && !sphereCone) return;
  // Use an explicitly labeled representative angle for the symbolic family.
  // A specified numeric angle must be honored by the model-generated graph.
  if (sphereCone && /(?:\\alpha|α)=/.test(body)) return;
  const slope = planeCone ? Number(planeCone[1] || 1) : 1;
  const height = planeCone ? Number(planeCone[2]) : 2;
  if (![slope, height].every((value) => Number.isFinite(value) && value > 0 && value <= 1e6)) return;
  const span = planeCone ? height / slope : 1;
  if (span > 1e6 || span < 1e-6) return;
  const yEdge = "sqrt(max(0," + span ** 2 + "-x^2))";
  const yBounds: [string, string] = ["-" + yEdge, yEdge];
  const cone = slope + "*sqrt(x^2+y^2)";
  const top = planeCone ? String(height) : "1+sqrt(max(0,1-x^2-y^2))";
  const label = planeCone ? "锥面与平面围成的立体" : "球内锥内的立体";
  return {
    spec: { kind: "space", title: label + (planeCone ? "" : "（示意取 a = 1，α = π/4）"), xLabel: "x", yLabel: "y",
      xDomain: [-span, span], yDomain: [-span, span], zDomain: [0, height], parameters: [], layers: [
        { id: "solid", label, type: "solid", yBounds, zBounds: ["min(" + cone + "," + top + ")", top], color: "#45866d" },
      ] },
    steps: [{ topic: /区域|球坐标|边界|锥面|投影|截面|积分限|范围/, layers: ["solid"] }],
  };
}

function explicitFunctions(text: string) {
  return [...text.matchAll(/(?:f\(x\)|y)=([A-Za-z0-9.+\-*/^()]+)/g)].map((match) => match[1]);
}

function polynomialPlot(text: string): QuestionPlot | undefined {
  if (!/极值|最大值|最小值|顶点|零点|驻点|单调|二次函数|多项式|画.*(?:函数|图像)/.test(text) ||
      /[<>≤≥]|区间|参数|切线|法线|积分|面积|复合|分段/.test(text)) return;
  const expressions = explicitFunctions(text);
  if (expressions.length !== 1 || !functionText.test(expressions[0])) return;
  const [expression] = expressions;
  const coefficients = polynomialCoefficients(expression);
  if (coefficients.length < 3) return;
  const roots = polynomialRoots(coefficients);
  const stationary = polynomialRoots(polynomialDerivative(coefficients));
  const center = [...roots, ...stationary, 0];
  const min = Math.min(...center), max = Math.max(...center);
  const pad = Math.max(1.5, (max - min) / 5);
  const fn = compileSafeExpression(expression);
  const title = "多项式曲线与关键点";
  const layers: Layer[] = [{ id: "curve", label: "原函数", type: "function", expression, color: "#467c71" }];
  if (stationary.length && /极值|最大值|最小值|顶点|驻点|单调|二次函数/.test(text)) {
    const y = stationary.map((x) => fn({ x }));
    if (y.every((value) => value !== null)) layers.push({ id: "stationary", label: coefficients.length === 3 ? "顶点" : "驻点（近似）",
      type: "points", x: stationary, y, color: "#a34e2d" });
  }
  if (roots.length && /零点|根|二次函数/.test(text)) layers.push({ id: "zeros", label: "与横轴的交点（近似）", type: "points", x: roots, y: roots.map(() => 0), color: "#585996" });
  const has = (id: string) => layers.some((layer) => layer.id === id) ? ["curve", id] : ["curve"];
  return { spec: cartesian(title, [min - pad, max + pad], layers), steps: [
    { topic: /零点|方程的根|横轴|因式分解/, layers: has("zeros") },
    { topic: /顶点|驻点|极值|最大值|最小值|单调|配方/, layers: has("stationary") },
    { topic: /函数|曲线|求导/, layers: ["curve"] },
  ] };
}

function enclosedAreaPlot(text: string): QuestionPlot | undefined {
  if (!/围成|所围/.test(text) || !/面积/.test(text) || /[<>≤≥]|[xyz]=.*[间内]|坐标轴|参数|分段|直线x=/.test(text)) return;
  const expressions = explicitFunctions(text);
  if (expressions.length !== 2 || expressions.some((value) => !functionText.test(value))) return;
  const [a, b] = expressions;
  const difference = polynomialCoefficients("(" + a + ")-(" + b + ")");
  const roots = polynomialRoots(difference);
  if (roots.length < 2) return;
  const start = roots[0], end = roots.at(-1)!;
  const margin = (end - start) * 0.2;
  const fn = compileSafeExpression(a);
  const y = roots.map((x) => fn({ x }));
  if (y.some((value) => value === null)) return;
  const fills: Layer[] = roots.slice(1).map((x, index) => {
    const left = roots[index];
    const above = polynomialValue(difference, (x + left) / 2) > 0;
    return { id: "area-" + index, label: "曲线间区域" + (roots.length > 2 ? " " + (index + 1) : ""), type: "area",
      expression: above ? a : b, lowerExpression: above ? b : a, domain: [left, x], color: "#bc825d" };
  });
  const curveIds = ["curve-a", "curve-b"];
  return { spec: cartesian("两曲线交点与所围区域", [start - margin, end + margin], [
    { id: curveIds[0], label: "第一条曲线", type: "function", expression: a, color: "#467c71" },
    { id: curveIds[1], label: "第二条曲线", type: "function", expression: b, color: "#585996" },
    { id: "intersections", label: "两曲线交点（近似）", type: "points", x: roots, y: y as number[], color: "#a34e2d" },
    ...fills,
  ]), steps: [
    { topic: /面积|积分|上下界|上方|下方/, layers: [...curveIds, "intersections", ...fills.map(({ id }) => id)] },
    { topic: /交点|交于|联立/, layers: [...curveIds, "intersections"] },
    { topic: /函数|曲线|图像/, layers: curveIds },
  ] };
}

function space(title: string, xy: [number, number], layers: Layer[], yDomain = xy, zDomain?: [number, number]): VisualizationSpec {
  return { kind: "space", title, xLabel: "x", yLabel: "y", xDomain: xy, yDomain, zDomain, parameters: [], layers };
}

function spatialAnalyticPlot(text: string): QuestionPlot | undefined {
  if (/积分|围成|截得|第一卦限|[<>≤≥]|分段/.test(text)) return;
  const surface = text.match(/(?:z|f\(x,y\))=([A-Za-z0-9.+\-*/^(),]+)/)?.[1]?.replace(/,+$/, "");
  if (surface && /曲面|二元函数|抛物面|马鞍面|切平面|锥面/.test(text)) {
    if (surface.length > 120 || /[xyz]=/.test(text.split(surface).slice(1).join(""))) return;
    const f = compileSafeExpression(surface, ["y"]);
    const layer: Layer = { id: "surface", label: "原曲面", type: "surface", expression: surface, color: "#467c71" };
    if (!/切平面/.test(text)) {
      return { spec: space("曲面在所示坐标窗口内的形状", [-2, 2], [layer]),
        steps: [{ topic: /曲面|二元函数|抛物面|马鞍面|锥面|图像/, layers: ["surface"] }] };
    }
    const point = text.match(new RegExp("(?:点(?:[A-Z][A-Za-z0-9_]*)?|P)\\((" + number + "),(" + number + ")(?:,(" + number + "))?\\)"));
    if (!point) return;
    const [, a, b, statedZ] = point;
    const x = Number(a), y = Number(b), z = f({ x, y });
    if (z === null || statedZ && Math.abs(z - Number(statedZ)) > 16 * Number.EPSILON * Math.max(1, Math.abs(z))) return;
    const dx = compileSafeExpression(derivative(surface, "x").toString(), ["y"])({ x, y });
    const dy = compileSafeExpression(derivative(surface, "y").toString(), ["y"])({ x, y });
    if (dx === null || dy === null || curveProbe(f, x, { y })?.slope === undefined ||
        curveProbe(({ x: swapped }) => f({ x, y: swapped }), y, {})?.slope === undefined) return;
    const d = z - dx * x - dy * y;
    const length = Math.hypot(dx, dy, 1);
    const layers: Layer[] = [layer,
      { id: "contact", label: "指定切点", type: "points3d", x: [x], y: [y], z: [z], color: "#a34e2d" },
      { id: "plane", label: "切平面", type: "plane", plane: [-dx, -dy, 1, d], color: "#a34e2d" },
      { id: "normal", label: "单位法向量", type: "vector3d", x: [x, x - dx / length], y: [y, y - dy / length], z: [z, z + 1 / length], color: "#585996" },
    ];
    return { spec: space("曲面、切点与切平面", [x - 2, x + 2], layers, [y - 2, y + 2]), steps: [
      { topic: /法向量|梯度/, layers: ["surface", "contact", "normal"] },
      { topic: /切平面|平面方程/, layers: ["surface", "contact", "plane"] },
      { topic: /偏导|切点|代入|曲面/, layers: ["surface", "contact"] },
    ] };
  }
  const cylinder = /柱面/.test(text) && text.match(new RegExp("x\\^2\\+y\\^2=(" + number + ")(?![\\d.A-Za-z+*/^-])"));
  if (cylinder && Number(cylinder[1]) > 0 && !/交线|球|锥|平面|截面/.test(text)) {
    const r = Math.sqrt(Number(cylinder[1]));
    const extent: [number, number] = [-r, r];
    return { spec: space("圆柱面（沿 z 轴截取显示窗口）", extent, [
      { id: "cylinder", label: "圆柱面", type: "parametric-surface", coordinates: [r + "*cos(u)", r + "*sin(u)", "v"],
        domain: [0, 2 * Math.PI], vDomain: extent, color: "#467c71" },
    ], extent, extent), steps: [{ topic: /柱面|圆|母线|轴|方程|图像/, layers: ["cylinder"] }] };
  }
  if (/平面/.test(text) && !/距离|交线|垂足|平行|夹角|两平面|曲面|法线/.test(text)) {
    const equation = text.match(/平面([0-9.xyz+*/()\-]+=[0-9.+*/()\-]+)(?![.0-9A-Za-z+*/^=-])/);
    if (equation && /法向量|绘|画|图像|图示/.test(text)) {
      const [lhs, rhs] = equation[1].split("=");
      const plane = affineCoefficients("(" + lhs + ")-(" + rhs + ")", ["x", "y", "z"]) as [number, number, number, number];
      const [a, b, c, d] = plane;
      const length = Math.hypot(a, b, c);
      const normal = [a / length, b / length, c / length];
      const point = normal.map((value) => value * (d / length));
      const span = Math.max(2, ...point.map((value) => Math.abs(value) + 1));
      const layers: Layer[] = [{ id: "plane", label: "给定平面", type: "plane", plane, color: "#467c71" }];
      if (/法向量/.test(text)) layers.push({ id: "normal", label: "单位法向量", type: "vector3d",
        x: [point[0], point[0] + normal[0]], y: [point[1], point[1] + normal[1]], z: [point[2], point[2] + normal[2]], color: "#a34e2d" });
      return { spec: space("给定平面与法向关系", [-span, span], layers),
        steps: [{ topic: /法向量|垂直/, layers: layers.map(({ id }) => id) }, { topic: /平面|方程|图像/, layers: ["plane"] }] };
    }
  }
  const vectors = [...text.matchAll(new RegExp("向量([A-Za-z])=?\\((" + number + "),(" + number + "),(" + number + ")\\)", "g"))];
  if (vectors.length && vectors.length <= 4 && !/参数|曲线|平面/.test(text)) {
    const axes = vectors.map(([, id, x, y, z]): Layer => ({ id: "vector-" + id, label: "向量 " + id, type: "vector3d",
      x: [0, Number(x)], y: [0, Number(y)], z: [0, Number(z)] }));
    const span = Math.max(1, ...vectors.flatMap((item) => item.slice(2).map((value) => Math.abs(Number(value))))) * 1.15;
    return { spec: space("空间向量", [-span, span], axes) , steps: [{ topic: /向量|坐标|方向|分量|点积|叉积/, layers: axes.map(({ id }) => id) }] };
  }
}

export function plotFromQuestion(question: string) {
  const text = graphQuestion(question);
  for (const match of [tetrahedronPlot, conicalPlot, sphericalPlot, tangentPlot, integralPlot, enclosedAreaPlot, polynomialPlot, spatialAnalyticPlot]) {
    try {
      const result = match(text);
      if (result) return result;
    } catch { /* Unverified expressions do not produce a local figure. */ }
  }
}

export function questionPlotLayers(plot: QuestionPlot, step: SolutionStep) {
  const title = plot.steps.find(({ topic }) => topic.test(step.title));
  const evidence = [step.goal, step.summary, ...step.formulas, step.explanation].join(" ");
  return (title ?? plot.steps.find(({ topic }) => topic.test(evidence)))?.layers ?? [];
}
