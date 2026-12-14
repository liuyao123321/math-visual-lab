import { describe, expect, it } from "vitest";
import type { TextbookGraphData } from "./textbook-graph";
import { collapseGraphWorkspace, createGraphWorkspace, expandGraphWorkspace, graphCanvasCapacity, graphPath, type GraphEdge } from "./textbook-graph-explore";
import { arrangeGraph, edgeGeometry, fitGraph, graphEdgeKey, parallelEdgeLanes, placeEdgeLabels, zoomCamera } from "./textbook-graph-layout";
import { testTextbookCard } from "@/testdata/textbook";

function link(from: string, to: string, relation: GraphEdge["relation"] = "uses"): GraphEdge {
  return { from, to, relation, rationale: null, basis: "existing_reader" };
}

function graph(focus: string, edges: GraphEdge[]): TextbookGraphData {
  const ids = new Set([focus, ...edges.flatMap(({ from, to }) => [from, to])]);
  return { focus, depth: 1, truncated: false, edges,
    nodes: [...ids].map((id) => ({ ...testTextbookCard, id, distance: id === focus ? 0 : 1 })) };
}

describe("graph layout and view geometry", () => {
  it("highlights only a shortest visible path without reversing the underlying arrows", () => {
    const edges = [link("b", "a"), link("b", "c"), link("d", "c")];
    expect(graphPath(edges, "a", "c")?.edgeIds).toEqual(new Set(edges.slice(0, 2).map(graphEdgeKey)));
    expect(graphPath(edges.slice(1), "a", "c")).toBeUndefined();
    expect(graphPath([...edges, link("c", "a")], "a", "c")?.edgeIds.size).toBe(1);
  });
  it("lays out unique nodes deterministically, with the center at the origin and separated rings", () => {
    const input = graph("a", [link("a", "b"), link("a", "c"), link("b", "d"), link("c", "e"), link("b", "a")]);
    const positions = arrangeGraph(input.focus, input.nodes, input.edges);
    expect(positions).toEqual(arrangeGraph(input.focus, [...input.nodes].reverse(), [...input.edges].reverse()));
    expect(positions.get("a")).toEqual({ x: 0, y: 0 });
    expect(positions).toHaveProperty("size", 5);
    expect(Math.hypot(positions.get("d")!.x, positions.get("d")!.y)).toBeGreaterThan(Math.hypot(positions.get("b")!.x, positions.get("b")!.y));
  });

  it("places reciprocal and parallel edges on different curves and clips at the source and target radii", () => {
    const edges = [link("a", "b"), link("a", "b", "requires"), link("b", "a")];
    const lanes = parallelEdgeLanes(edges);
    const points = new Map([["a", { x: 0, y: 0 }], ["b", { x: 160, y: 0 }]]);
    const curves = edges.map((edge) => edgeGeometry(points.get(edge.from)!, points.get(edge.to)!,
      lanes.get(graphEdgeKey(edge))!, edge.from < edge.to, 21, 22));
    expect(new Set(curves.map(({ label }) => label.y)).size).toBe(3);
    for (const [index, { start, end }] of curves.entries()) {
      const a = points.get(edges[index].from)!;
      const b = points.get(edges[index].to)!;
      expect(Math.hypot(start.x - a.x, start.y - a.y)).toBeCloseTo(24);
      expect(Math.hypot(end.x - b.x, end.y - b.y)).toBeCloseTo(27);
    }
  });

  it("keeps the pointer's world position fixed across zoom, including a clamped scale", () => {
    const points = new Map([["a", { x: 0, y: 0 }], ["b", { x: 400, y: 300 }]]);
    const view = fitGraph(points, { width: 360, height: 365 });
    const cursor = { x: 160, y: 118 };
    const enlarged = zoomCamera(view, cursor, 100);
    expect(enlarged.scale).toBe(3.2);
    expect((cursor.x - enlarged.x) / enlarged.scale).toBeCloseTo((cursor.x - view.x) / view.scale);
    expect((cursor.y - enlarged.y) / enlarged.scale).toBeCloseTo((cursor.y - view.y) / view.scale);
  });

  it("moves an edge label away from a node title that crosses its midpoint", () => {
    const geometry = edgeGeometry({ x: 0, y: 0 }, { x: 200, y: 0 }, 0, true, 22, 22);
    const obstacle = { left: 74, right: 126, top: -24, bottom: 14 };
    const label = placeEdgeLabels([{ key: "edge", geometry, width: 20 }], [obstacle], 12).get("edge")!;
    const overlaps = label.x + 14 > obstacle.left && label.x - 14 < obstacle.right &&
      label.y + 4 > obstacle.top && label.y - 14 < obstacle.bottom;
    expect(overlaps).toBe(false);
  });
});

describe("expandable graph workspace", () => {
  it("deduplicates edges and preserves positions while keeping shared branches reachable after collapse", () => {
    const base = createGraphWorkspace(graph("a", [link("a", "b"), link("a", "c")]));
    const first = expandGraphWorkspace(base, graph("b", [link("a", "b"), link("b", "shared"), link("b", "solo")]));
    const second = expandGraphWorkspace(first, graph("c", [link("c", "shared")]));
    const chained = expandGraphWorkspace(second, graph("shared", [link("shared", "leaf")]));
    const solo = expandGraphWorkspace(chained, graph("solo", [link("solo", "tip")]));
    const collapsed = collapseGraphWorkspace(solo, "b");
    expect(collapsed.graph.nodes.map(({ id }) => id)).toEqual(["a", "b", "c", "shared", "leaf"]);
    expect([...collapsed.branches.keys()]).toEqual(["c", "shared"]);
    expect(collapsed.graph.edges).toEqual([link("a", "b"), link("a", "c"), link("c", "shared"), link("shared", "leaf")]);
    expect(first.positions.get("b")).toEqual(base.positions.get("b"));
    expect(collapsed.positions.get("shared")).toEqual(chained.positions.get("shared"));
    expect(expandGraphWorkspace(collapsed, graph("b", [link("b", "solo")])).graph.nodes.some(({ id }) => id === "solo")).toBe(true);
  });

  it("does not retain disconnected branches that only reference one another", () => {
    const base = createGraphWorkspace(graph("a", [link("a", "b")]));
    const entry = expandGraphWorkspace(base, graph("b", [link("b", "c")]));
    const middle = expandGraphWorkspace(entry, graph("c", [link("c", "d")]));
    const end = expandGraphWorkspace(middle, graph("d", [link("d", "c")]));
    const collapsed = collapseGraphWorkspace(end, "b");
    expect(collapsed.graph).toEqual(base.graph);
    expect(collapsed.branches.size).toBe(0);
  });

  it("caps new nodes without dropping the initial graph or leaving dangling edges", () => {
    const input = graph("a", [link("a", "b")]);
    const start = createGraphWorkspace(input);
    const branch = graph("b", Array.from({ length: graphCanvasCapacity }, (_, index) => link("b", "extra-" + index)));
    const result = expandGraphWorkspace(start, branch);
    const ids = new Set(result.graph.nodes.map(({ id }) => id));
    expect(ids.size).toBe(graphCanvasCapacity);
    expect(result.limited).toBe(true);
    expect(result.graph.edges).toContainEqual(input.edges[0]);
    expect(result.graph.edges.every(({ from, to }) => ids.has(from) && ids.has(to))).toBe(true);
    expect(collapseGraphWorkspace(result, "b").limited).toBe(false);
  });
});
