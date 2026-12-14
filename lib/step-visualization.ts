import type { SolutionStep, VisualizationSpec } from "./math-schema";

export type SpatialLessonFocus = {
  key: string;
  title: string;
  layerIds: string[];
  mode: "observe" | "projection" | "height" | "section";
  targetId?: string;
  boundary?: VisualizationSpec["layers"][number];
  fullView?: boolean;
};

/** Use only layers released for the current step. */
export function spatialLessonForStep(spec: VisualizationSpec, step: SolutionStep): SpatialLessonFocus | undefined {
  if (spec.kind !== "space") return;
  const layers = spec.layers.filter((layer) => step.visualLayerIds.includes(layer.id));
  if (!layers.length) return;
  const focus: SpatialLessonFocus = { key: step.id, title: step.title, layerIds: layers.map(({ id }) => id), mode: "observe" };
  const projection = layers.find((layer) => layer.type === "surface" && layer.id === "projection" && layer.expression === "0");
  const roof = layers.find((layer) => layer.type === "surface" && layer.id === "roof");
  if (projection && layers.length === 1) {
    return { ...focus, mode: "projection", targetId: "projection" };
  }
  const boundary = roof && spec.layers.find((layer) =>
    layer.id === "solid" && layer.type === "solid" && layer.zBounds?.[0] === "0" && layer.zBounds[1] === roof.expression);
  if (projection && boundary) return { ...focus, mode: "height", targetId: boundary.id, boundary };
  const solids = layers.filter((layer) => layer.type === "solid");
  const showsSection = /截面|切片|积分值|计算.*(?:体积|积分)|累加|积分求值/.test(step.title);
  return solids.length === 1 && showsSection ? { ...focus, mode: "section", targetId: solids[0].id } : focus;
}

/** Do not expose later steps' points, shaded regions or parameter controls. */
export function visualizationForStep(spec: VisualizationSpec | undefined, step: SolutionStep): VisualizationSpec | undefined {
  if (!spec) return;
  const layers = spec.layers.filter((layer) => step.visualLayerIds.includes(layer.id));
  if (!layers.length) return;
  const expressions = layers.map((layer) => JSON.stringify(layer)).join(" ");
  const parameters = spec.parameters.filter((parameter) => new RegExp(`\\b${parameter.key}\\b`).test(expressions));
  return { ...spec, title: step.title + " · 图像", layers, parameters };
}

export function progressiveVisualization(spec: VisualizationSpec, steps: SolutionStep[], index: number, full: boolean) {
  const step = steps[index];
  const prior = new Set(steps.slice(0, Math.max(0, index)).flatMap((item) => item.visualLayerIds));
  const current = spec.layers.filter((layer) => step?.visualLayerIds.includes(layer.id));
  const added = current.filter((layer) => !prior.has(layer.id));
  const highlighted = added.length ? added : current;
  const released = spec.layers.filter((layer) => prior.has(layer.id) || current.includes(layer));
  const linked = steps.some((item) => item.visualLayerIds.some((id) => spec.layers.some((layer) => layer.id === id)));
  const base = spec.layers.filter((layer) => layer.type === "function");
  const layers = full || !linked ? spec.layers : released.length ? released : base;
  const ids = new Set(layers.map((layer) => layer.id));
  const used = JSON.stringify(layers);
  const lesson = step ? spatialLessonForStep(spec, step) : undefined;
  return { spec: { ...spec, layers,
    parameters: spec.parameters.filter(({ key }) => new RegExp("\\b" + key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b").test(used)) },
    highlighted, added, context: released.filter((layer) => !highlighted.includes(layer)),
    lesson: lesson && { ...lesson, fullView: full },
    activeIds: highlighted.map(({ id }) => id).filter((id) => ids.has(id)) };
}

export function graphLayerColor(color?: string) {
  return !color || ["#22d3ee", "#06b6d4", "#67e8f9"].includes(color.toLowerCase()) ? "#66876e" : color;
}

export function layerFormula(layer: VisualizationSpec["layers"][number], spatial = false) {
  if (layer.zBounds) return layer.zBounds[0] + " ≤ z ≤ " + layer.zBounds[1];
  if (layer.yBounds && layer.expression === "0") return layer.yBounds[0] + " ≤ y ≤ " + layer.yBounds[1] + "，z = 0";
  if (layer.plane) {
    const [a, b, c, d] = layer.plane;
    return a + "x + (" + b + ")y + (" + c + ")z = " + d;
  }
  if (layer.coordinates) return (layer.type === "parametric-surface" ? "r(u, v) = (" : "r(t) = (") + layer.coordinates.join(", ") + ")";
  if (layer.expression) {
    if (layer.type === "area") {
      const [a, b] = layer.domain ?? layer.domainExpressions ?? ["", ""];
      return (a !== "" ? a + " ≤ x ≤ " + b + "，" : "") + "边界 y = " + (layer.lowerExpression ?? "0") + " 与 y = " + layer.expression;
    }
    return (spatial ? "z = " : "y = ") + layer.expression;
  }
  if ((layer.x || layer.xExpressions) && (layer.y || layer.yExpressions)) {
    const y = layer.yExpressions ?? layer.y!;
    return (layer.xExpressions ?? layer.x!).map((x, index) => "(" + [x, y[index], layer.z?.[index]].filter((value) => value !== undefined).join(", ") + ")").join("，");
  }
  return "";
}
