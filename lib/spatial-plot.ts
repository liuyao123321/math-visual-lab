import type { XY, XYZ } from "./graph-expressions";
import type { VisualizationSpec } from "./math-schema";
import { compileSafeExpression } from "./math";

export const spatialSampleSize = 25;
const SIZE = spatialSampleSize;
const mix = (a: number, b: number, t: number) => a * (1 - t) + b * t;
// At an exact boundary (e.g. y = sqrt(1 - x²)) an earlier rounded
// square root can leave a few ulps below zero in a subsequent radicand.
// Keep this absolute tolerance tiny and never apply it to interior samples.
const boundarySqrt = (value: number) => typeof value !== "number" ? NaN
  : value < 0 && value >= -16 * Number.EPSILON ? 0 : Math.sqrt(value);
function coordinate(value: number | null) {
  if (value === null || !Number.isFinite(value) || Math.abs(value) > 1e9) throw new Error("三维边界包含无效坐标");
  return value;
}

type SpatialLayer = VisualizationSpec["layers"][number];

function compileLayer(spec: VisualizationSpec, layer: SpatialLayer) {
  if (spec.kind !== "space" || !spec.yDomain) throw new Error("缺少三维坐标范围");
  const yDomain = spec.yDomain;
  const domain = layer.domain ?? spec.xDomain;
  const [ylo, yhi] = layer.yBounds?.map((expr) => compileSafeExpression(expr)) ?? [];
  const [bottom, top] = layer.type === "solid" && layer.zBounds
    ? layer.zBounds.map((expr) => compileSafeExpression(expr, ["y"]))
    : [undefined, compileSafeExpression(layer.expression ?? "", ["y"])];
  function limits(x: number) {
    if (!Number.isFinite(x) || x < domain[0] || x > domain[1]) throw new Error("截面超出积分区域");
    const xEdge = x === domain[0] || x === domain[1];
    const a = coordinate(ylo ? ylo({ x }, xEdge ? boundarySqrt : undefined) : yDomain[0]);
    const b = coordinate(yhi ? yhi({ x }, xEdge ? boundarySqrt : undefined) : yDomain[1]);
    if (b < a) throw new Error("y 的上下限相反");
    return [a, b] as const;
  }
  function point(x: number, y: number, edge: boolean) {
    const sqrt = edge ? boundarySqrt : undefined;
    const upper = coordinate(top!({ x, y }, sqrt));
    const lower = bottom ? coordinate(bottom({ x, y }, sqrt)) : upper;
    if (upper < lower) {
      // Coincident surfaces can differ by a few ulps at the projected rim.
      if (edge && lower - upper <= 32 * Number.EPSILON * Math.max(1, Math.abs(lower), Math.abs(upper))) {
        return { y, upper, lower: upper };
      }
      throw new Error("z 的上下限相反");
    }
    return { y, upper, lower };
  }
  return {
    domain, solid: Boolean(bottom), limits,
    heightAt(x: number, requestedY: number) {
      const [a, b] = limits(x);
      const y = Math.min(b, Math.max(a, requestedY));
      return point(x, y, y === a || y === b || x === domain[0] || x === domain[1]);
    },
    column(x: number) {
      const [a, b] = limits(x);
      const xEdge = x === domain[0] || x === domain[1];
      return Array.from({ length: SIZE }, (_, index) =>
        point(x, mix(a, b, index / (SIZE - 1)), xEdge || index === 0 || index === SIZE - 1));
    },
  };
}

export function spatialSolidBounds(spec: VisualizationSpec, layer: SpatialLayer) {
  const geometry = compileLayer(spec, layer);
  if (!geometry.solid) throw new Error("缺少积分区域上下限");
  return geometry;
}

export function spatialCrossSection(spec: VisualizationSpec, layer: SpatialLayer, x: number) {
  return spatialSolidBounds(spec, layer).column(x);
}

/** Sample a nested x/y/z domain. Explicit face indices preserve concave boundaries. */
export function createSpatialTraces(spec: VisualizationSpec, activeIds: string[]) {
  return spec.layers.map((layer) => {
    if (layer.type !== "solid" && layer.type !== "surface") return createSpatialObject(spec, layer, activeIds);
    const geometry = compileLayer(spec, layer);
    const [xmin, xmax] = geometry.domain;
    const x: number[] = [], y: number[] = [], z: number[] = [];
    const i: number[] = [], j: number[] = [], k: number[] = [];
    const count = SIZE * SIZE;
    const lower: number[] = [];
    let positiveHeight = false;
    for (let row = 0; row < SIZE; row++) {
      const u = coordinate(mix(xmin, xmax, row / (SIZE - 1)));
      const column = geometry.column(u);
      const hasWidth = column[0].y < column[SIZE - 1].y;
      for (const point of column) {
        x.push(u); y.push(point.y); z.push(point.upper);
        if (geometry.solid) {
          positiveHeight ||= point.upper > point.lower && hasWidth;
          lower.push(point.lower);
        }
      }
    }
    const quad = (a: number, b: number, c: number, d: number) => { i.push(a, a); j.push(b, c); k.push(c, d); };
    for (let row = 0; row < SIZE - 1; row++) {
      for (let col = 0; col < SIZE - 1; col++) {
        const a = row * SIZE + col, b = a + SIZE;
        quad(a, b, b + 1, a + 1);
        if (geometry.solid) quad(a + count, a + 1 + count, b + 1 + count, b + count);
      }
    }
    if (geometry.solid) {
      if (!positiveHeight) throw new Error("积分区域没有可显示的体积");
      x.push(...x); y.push(...y); z.push(...lower);
      const edge = (a: number, b: number) => quad(b, a, a + count, b + count);
      for (let p = 0; p < SIZE - 1; p++) {
        edge(p + 1, p);
        edge(count - SIZE + p, count - SIZE + p + 1);
        edge(p * SIZE, (p + 1) * SIZE);
        edge((p + 2) * SIZE - 1, (p + 1) * SIZE - 1);
      }
    }
    const active = !activeIds.length || activeIds.includes(layer.id);
    return { type: "mesh3d" as const, name: layer.label, x, y, z, i, j, k, showlegend: true,
      color: /^#[0-9a-f]{6}$/i.test(layer.color ?? "") ? layer.color! : "#66876e",
      opacity: active ? geometry.solid ? 0.65 : 0.85 : 0.25,
      hovertemplate: "x=%{x:.3f}<br>y=%{y:.3f}<br>z=%{z:.3f}<extra></extra>" };
  });
}

function createSpatialObject(spec: VisualizationSpec, layer: SpatialLayer, activeIds: string[]) {
  const color = /^#[0-9a-f]{6}$/i.test(layer.color ?? "") ? layer.color! : "#66876e";
  const active = !activeIds.length || activeIds.includes(layer.id);
  const common = { name: layer.label, color, showlegend: true, opacity: active ? 1 : 0.32,
    hovertemplate: "x=%{x:.4g}<br>y=%{y:.4g}<br>z=%{z:.4g}<extra>%{fullData.name}</extra>" };
  const i: number[] = [], j: number[] = [], k: number[] = [];
  let points: XYZ[];
  if (layer.type === "parametric-surface" && layer.coordinates && layer.domain && layer.vDomain) {
    const expressions = layer.coordinates.map((value) => compileSafeExpression(value, ["u", "v"]));
    const uRange = layer.domain, vRange = layer.vDomain;
    points = Array.from({ length: SIZE * SIZE }, (_, index) => {
      const u = mix(...uRange, Math.floor(index / SIZE) / (SIZE - 1));
      const v = mix(...vRange, (index % SIZE) / (SIZE - 1));
      return expressions.map((fn) => coordinate(fn({ u, v }))) as XYZ;
    });
  } else if (layer.type === "plane") {
    if (!layer.plane) throw new Error("缺少平面系数");
    const coefficients = layer.plane.slice(0, 3);
    const axis = coefficients.reduce((best, value, index) => Math.abs(value) > Math.abs(coefficients[best]) ? index : best, 0);
    if (!coefficients[axis]) throw new Error("平面需要非零法向量");
    const [u, v] = [0, 1, 2].filter((index) => index !== axis);
    const ranges = [layer.domain ?? spec.xDomain, spec.yDomain ?? spec.xDomain, spec.zDomain ?? spec.xDomain];
    points = Array.from({ length: SIZE * SIZE }, (_, index) => {
      const point: XYZ = [0, 0, 0];
      point[u] = mix(...ranges[u], Math.floor(index / SIZE) / (SIZE - 1));
      point[v] = mix(...ranges[v], (index % SIZE) / (SIZE - 1));
      point[axis] = coordinate((layer.plane![3] - coefficients[u] * point[u] - coefficients[v] * point[v]) / coefficients[axis]);
      return point;
    });
  } else if (layer.type === "curve3d" && layer.coordinates && layer.domain) {
    const expressions = layer.coordinates.map((value) => compileSafeExpression(value, ["t"]));
    const [a, b] = layer.domain;
    points = Array.from({ length: 161 }, (_, index) => {
      const t = mix(a, b, index / 160);
      return expressions.map((fn) => coordinate(fn({ t }))) as XYZ;
    });
  } else if (layer.x && layer.y && layer.z && layer.x.length && layer.x.length === layer.y.length && layer.x.length === layer.z.length) {
    points = layer.x.map((x, index) => [coordinate(x), coordinate(layer.y![index]), coordinate(layer.z![index])]);
  } else {
    throw new Error("缺少空间坐标");
  }
  const isMesh = layer.type === "plane" || layer.type === "parametric-surface";
  if (isMesh) for (let index = 0; index + SIZE < points.length; index++) {
    if (index % SIZE === SIZE - 1) continue;
    i.push(index, index); j.push(index + SIZE, index + SIZE + 1); k.push(index + SIZE + 1, index + 1);
  }
  const arrow = layer.type === "vector3d" && points.length === 2 ? spatialArrow(points[0], points[1], color) : undefined;
  const [x, y, z] = [0, 1, 2].map((axis) => points.map((point) => point[axis]));
  return { ...common, x, y, z, i, j, k, arrow, type: isMesh ? "mesh3d" as const : "scatter3d" as const,
    mode: layer.type === "points3d" ? "markers" : "lines",
    marker: { color, size: active ? 6 : 4 }, line: { color, width: active ? 5 : 3, dash: layer.dashed ? "dash" : "solid" } };
}

export function spatialArrow(start: XYZ, tip: XYZ, color: string) {
  const direction = tip.map((value, i) => value - start[i]) as XYZ;
  const length = Math.hypot(...direction);
  if (!length) return;
  const [a, b, c] = direction.map((value) => value / length);
  const perpendicular = Math.hypot(a, b) > 0.1 ? [-b, a, 0] : [0, -c, b];
  const norm = Math.hypot(...perpendicular);
  const tails = [-1, 1].map((sign) => tip.map((value, i) => value - direction[i] * 0.17 + sign * perpendicular[i] / norm * length * 0.08));
  return { type: "scatter3d", mode: "lines", showlegend: false, hoverinfo: "skip", line: { color, width: 5 },
    x: [tails[0][0], tip[0], tails[1][0]], y: [tails[0][1], tip[1], tails[1][1]], z: [tails[0][2], tip[2], tails[1][2]] };
}

export type SectionAxis = "x" | "y" | "z";
export const sectionAxes = { x: ["y", "z"], y: ["x", "z"], z: ["x", "y"] } as const;

/** Intersect the rendered triangles with the cutting plane. Preserves holes and disconnected pieces. */
export function spatialMeshSection(mesh: Mesh, axis: SectionAxis, value: number) {
  const axes = sectionAxes[axis];
  const segments: [XY, XY][] = [];
  const xyz = (index: number): XYZ => [mesh.x[index], mesh.y[index], mesh.z[index]];
  const tangent = new Set<string>();
  const axisIndex = { x: 0, y: 1, z: 2 };
  for (let face = 0; face < mesh.i.length; face++) {
    const indices = [mesh.i[face], mesh.j[face], mesh.k[face]];
    if (indices.every((index) => mesh[axis][index] === value)) continue;
    const crossings: XY[] = [];
    for (let j = 0; j < 3; j++) {
      const a = xyz(indices[j]), b = xyz(indices[(j + 1) % 3]);
      const da = a[axisIndex[axis]] - value, db = b[axisIndex[axis]] - value;
      if (da === 0) crossings.push(axes.map((key) => a[axisIndex[key]]) as XY);
      else if (da * db < 0) crossings.push(axes.map((key) => {
        const i = axisIndex[key];
        return mix(a[i], b[i], da / (da - db));
      }) as XY);
    }
    if (crossings.length === 2 && crossings[0].some((value, i) => value !== crossings[1][i])) {
      const key = crossings.map((p) => p.join(",")).sort().join("/");
      if (!tangent.has(key)) { tangent.add(key); segments.push([crossings[0], crossings[1]]); }
    }
  }
  return segments;
}

type Mesh = ReturnType<typeof createSpatialTraces>[number];

export function spatialMeshLines(mesh: Mesh, solid: boolean, grid: boolean) {
  const x: (number | null)[] = [], y: (number | null)[] = [], z: (number | null)[] = [];
  const append = (indices: number[]) => {
    for (const index of indices) {
      x.push(mesh.x[index]); y.push(mesh.y[index]); z.push(mesh.z[index]);
    }
    x.push(null); y.push(null); z.push(null);
  };
  const edge = SIZE - 1;
  const indices = Array.from({ length: SIZE }, (_, index) => index);
  const rows = grid ? indices.filter((index) => index % 4 === 0 || index === edge) : [0, edge];
  const base = SIZE * SIZE;
  for (const offset of solid ? [0, base] : [0]) {
    for (const row of rows) {
      append(indices.map((column) => offset + row * SIZE + column));
      append(indices.map((column) => offset + column * SIZE + row));
    }
  }
  if (solid) {
    for (const row of rows) {
      for (const index of new Set([row, edge * SIZE + row, row * SIZE, row * SIZE + edge])) {
        append([index, index + base]);
      }
    }
  }
  return { x, y, z };
}

export function spatialSectionMesh(x: number, column: ReturnType<typeof spatialCrossSection>) {
  const count = column.length;
  const i: number[] = [], j: number[] = [], k: number[] = [];
  for (let index = 0; index < count - 1; index++) {
    i.push(index, index); j.push(index + 1, index + count + 1); k.push(index + count + 1, index + count);
  }
  return {
    x: Array<number>(count * 2).fill(x),
    y: [...column, ...column].map((point) => point.y),
    z: [...column.map((point) => point.upper), ...column.map((point) => point.lower)],
    i, j, k,
  };
}
