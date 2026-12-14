import type { GraphEdge, GraphNode } from "./textbook-graph-explore";

export type Point = { x: number; y: number };
export type Viewport = { width: number; height: number };
export type Camera = Point & { scale: number };
export type GraphPositions = ReadonlyMap<string, Point>;
export type GraphLabelBox = { left: number; right: number; top: number; bottom: number };

const tau = 2 * Math.PI;
const center = { x: 0, y: 0 };
export const nodeRadius = (focused: boolean) => focused ? 31 : 23;

function polar(origin: Point, angle: number, radius: number): Point {
  return { x: origin.x + Math.cos(angle) * radius, y: origin.y + Math.sin(angle) * radius };
}

function neighbors(edges: readonly GraphEdge[]) {
  const result = new Map<string, string[]>();
  for (const { from, to } of edges) {
    for (const [id, neighbor] of [[from, to], [to, from]]) {
      const group = result.get(id);
      if (group) group.push(neighbor);
      else result.set(id, [neighbor]);
    }
  }
  for (const group of result.values()) group.sort();
  return result;
}

// Breadth-first rings keep nodes with a common parent next to each other.
export function arrangeGraph(focus: string, nodes: readonly GraphNode[], edges: readonly GraphEdge[]): GraphPositions {
  const positions = new Map<string, Point>();
  const unseen = new Set(nodes.map(({ id }) => id).sort());
  if (!unseen.delete(focus)) return positions;
  positions.set(focus, center);
  const adjacent = neighbors(edges);
  let frontier = [focus];
  let radius = 10;
  while (unseen.size) {
    const ring = frontier.flatMap((id) => (adjacent.get(id) ?? []).filter((other) => unseen.delete(other)));
    if (!ring.length) {
      ring.push(...unseen);
      unseen.clear();
    }
    radius = Math.max(radius + 150, ring.length * 158 / tau);
    ring.forEach((id, index) => {
      const angle = -Math.PI / 2 + index * tau / ring.length;
      positions.set(id, polar(center, angle, radius));
    });
    frontier = ring;
  }
  return positions;
}

export function placeGraphAdditions(nodes: readonly GraphNode[], previous: GraphPositions, origins: ReadonlyMap<string, string>): GraphPositions {
  const positions = new Map<string, Point>();
  for (const { id } of nodes) {
    const point = previous.get(id);
    if (point) positions.set(id, point);
  }
  for (const { id } of nodes) {
    if (positions.has(id)) continue;
    const origin = positions.get(origins.get(id) ?? "") ?? center;
    const heading = origin.x || origin.y ? Math.atan2(origin.y, origin.x) : -Math.PI / 2;
    // Search outward first to leave the links back to the center readable.
    for (let index = 0; ; index++) {
      const slot = index % 12;
      const angle = heading + Math.ceil(slot / 2) * (slot % 2 ? 1 : -1) * tau / 12;
      const point = polar(origin, angle, 148 + 126 * Math.floor(index / 12));
      const clear = [...positions.values()].every((other) =>
        Math.hypot((other.x - point.x) / 144, (other.y - point.y) / 108) >= 1);
      if (clear) {
        positions.set(id, point);
        break;
      }
    }
  }
  return positions;
}

export function parallelEdgeLanes(edges: readonly GraphEdge[]) {
  const groups = new Map<string, GraphEdge[]>();
  for (const edge of edges) {
    const pair = JSON.stringify([edge.from, edge.to].sort());
    const group = groups.get(pair);
    if (group) group.push(edge);
    else groups.set(pair, [edge]);
  }
  return new Map([...groups.values()].flatMap((group) =>
    [...group].sort((a, b) => graphEdgeKey(a).localeCompare(graphEdgeKey(b))).map((edge, index) =>
      [graphEdgeKey(edge), (index - (group.length - 1) / 2) * 66] as const)));
}

export function graphEdgeKey(edge: GraphEdge) {
  return JSON.stringify([edge.from, edge.to, edge.relation]);
}

export function edgeGeometry(from: Point, to: Point, lane: number, forward: boolean, fromRadius: number, toRadius: number) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const orientation = forward ? 1 : -1;
  const control = {
    x: (from.x + to.x) / 2 + orientation * lane * (from.y - to.y) / distance,
    y: (from.y + to.y) / 2 + orientation * lane * (to.x - from.x) / distance,
  };
  const start = polar(from, Math.atan2(control.y - from.y, control.x - from.x), fromRadius + 3);
  const end = polar(to, Math.atan2(control.y - to.y, control.x - to.x), toRadius + 5);
  return {
    start, end, control,
    label: { x: (start.x + 2 * control.x + end.x) / 4, y: (start.y + 2 * control.y + end.y) / 4 },
    path: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`,
  };
}

export function placeEdgeLabels(
  edges: readonly { key: string; geometry: ReturnType<typeof edgeGeometry>; width: number }[],
  obstacles: readonly GraphLabelBox[],
  fontSize: number,
) {
  const occupied = [...obstacles];
  const positions = new Map<string, Point>();
  for (const { key, geometry: { start, end, control }, width } of edges) {
    const angle = Math.atan2(end.y - start.y, end.x - start.x) + Math.PI / 2;
    let best: { point: Point; box: GraphLabelBox; cost: number } | undefined;
    candidates: for (const t of [.5, .66, .34, .77, .23]) {
      const u = 1 - t;
      const anchor = { x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
        y: u * u * start.y + 2 * u * t * control.y + t * t * end.y - 4 };
      for (const offset of [0, -13, 13, -23, 23]) {
        const point = polar(anchor, angle, offset);
        const box = { left: point.x - width / 2 - 4, right: point.x + width / 2 + 4,
          top: point.y - fontSize - 2, bottom: point.y + 4 };
        const overlap = occupied.reduce((area, other) => area +
          Math.max(0, Math.min(box.right, other.right) - Math.max(box.left, other.left)) *
          Math.max(0, Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top)), 0);
        const cost = overlap * 4 + Math.abs(t - .5) * 60 + Math.abs(offset);
        if (!best || cost < best.cost) best = { point, box, cost };
        if (cost === 0) break candidates;
      }
    }
    positions.set(key, best!.point);
    occupied.push(best!.box);
  }
  return positions;
}

const clampScale = (scale: number) => Math.min(3.2, Math.max(0.14, scale));

export function centerCamera(point: Point, viewport: Viewport, scale: number): Camera {
  return { scale, x: viewport.width / 2 - point.x * scale, y: viewport.height / 2 - point.y * scale };
}

export function fitGraph(positions: GraphPositions, viewport: Viewport): Camera {
  const points = [...positions.values()];
  if (points.length < 2) return centerCamera(points[0] ?? center, viewport, 1);
  const left = Math.min(...points.map(({ x }) => x)) - 102;
  const right = Math.max(...points.map(({ x }) => x)) + 102;
  const top = Math.min(...points.map(({ y }) => y)) - 49;
  const bottom = Math.max(...points.map(({ y }) => y)) + 86;
  const scale = clampScale(Math.min(viewport.width / (right - left), viewport.height / (bottom - top), 1.15));
  return centerCamera({ x: (left + right) / 2, y: (top + bottom) / 2 }, viewport, scale);
}

export function zoomCamera(camera: Camera, point: Point, factor: number): Camera {
  const scale = clampScale(camera.scale * factor);
  const ratio = scale / camera.scale;
  return { scale, x: point.x - (point.x - camera.x) * ratio, y: point.y - (point.y - camera.y) * ratio };
}
