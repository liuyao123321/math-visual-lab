import type { TextbookGraphData } from "./textbook-graph";
import { arrangeGraph, graphEdgeKey, placeGraphAdditions, type GraphPositions } from "./textbook-graph-layout";

export type GraphNode = TextbookGraphData["nodes"][number];
export type GraphEdge = TextbookGraphData["edges"][number];

export const graphCanvasCapacity = 72;
const edgeCapacity = 180;

export const graphRelationLabels: Record<GraphEdge["relation"], string> = {
  requires: "需要", uses: "用到", application: "应用", special_case_of: "是其特例", generalizes: "推广自",
  alternative_to: "替代方法", contrasts_with: "辨析", parallel_treatment: "相近表述",
  illustrates: "说明", counterexample_to_converse: "逆命题反例",
};

export type GraphWorkspace = {
  base: TextbookGraphData;
  graph: TextbookGraphData;
  branches: ReadonlyMap<string, TextbookGraphData>;
  positions: GraphPositions;
  limited: boolean;
};

export function createGraphWorkspace(base: TextbookGraphData): GraphWorkspace {
  return { base, graph: base, branches: new Map(), positions: arrangeGraph(base.focus, base.nodes, base.edges), limited: false };
}

function rebuild(workspace: GraphWorkspace, branches: ReadonlyMap<string, TextbookGraphData>): GraphWorkspace {
  const { base } = workspace;
  const nodes = new Map(base.nodes.map((node) => [node.id, node]));
  const edges = new Map(base.edges.map((edge) => [graphEdgeKey(edge), edge]));
  const active = new Map<string, TextbookGraphData>();
  const origins = new Map<string, string>();
  const pending = new Map(branches);
  let limited = false;

  // Branches can keep each other visible, but every retained branch must
  // connect back to the original neighborhood through a visible anchor.
  let changed = true;
  while (changed) {
    changed = false;
    for (const [anchor, branch] of pending) {
      if (!nodes.has(anchor)) continue;
      pending.delete(anchor);
      active.set(anchor, branch);
      changed = true;
      for (const node of branch.nodes) {
        if (nodes.has(node.id)) continue;
        if (nodes.size >= graphCanvasCapacity) {
          limited = true;
          continue;
        }
        origins.set(node.id, anchor);
        nodes.set(node.id, { ...node, distance: nodes.get(anchor)!.distance + 1 });
      }
    }
  }

  const candidates = new Map<string, GraphEdge>();
  const attachments = new Map<string, string>();
  for (const { edges: branchEdges } of active.values()) {
    for (const edge of branchEdges) {
      const key = graphEdgeKey(edge);
      if (edges.has(key) || !nodes.has(edge.from) || !nodes.has(edge.to)) continue;
      candidates.set(key, edge);
      const dependent = origins.get(edge.to) === edge.from ? edge.to : origins.get(edge.from) === edge.to ? edge.from : undefined;
      if (dependent && !attachments.has(dependent)) attachments.set(dependent, key);
    }
  }
  // Retain one link back to the expansion source before filling the edge budget.
  for (const key of attachments.values()) {
    edges.set(key, candidates.get(key)!);
    candidates.delete(key);
  }
  for (const [key, edge] of candidates) {
    if (edges.size >= edgeCapacity) {
      limited = true;
      break;
    }
    edges.set(key, edge);
  }

  const graph = { ...base, nodes: [...nodes.values()], edges: [...edges.values()],
    truncated: base.truncated || [...active.values()].some((branch) => branch.truncated) };
  return { base, graph, branches: active, limited, positions: placeGraphAdditions(graph.nodes, workspace.positions, origins) };
}

export function expandGraphWorkspace(workspace: GraphWorkspace, branch: TextbookGraphData): GraphWorkspace {
  if (workspace.branches.has(branch.focus) || !workspace.graph.nodes.some(({ id }) => id === branch.focus)) return workspace;
  return rebuild(workspace, new Map(workspace.branches).set(branch.focus, branch));
}

export function collapseGraphWorkspace(workspace: GraphWorkspace, anchor: string): GraphWorkspace {
  const remaining = new Map(workspace.branches);
  if (!remaining.delete(anchor)) return workspace;
  return rebuild(workspace, remaining);
}

// Follow only visible connections. The canvas keeps the original direction of each arrow.
export function graphPath(edges: readonly GraphEdge[], focus: string, target?: string) {
  if (!target || target === focus) return;
  const neighbors = new Map<string, GraphEdge[]>();
  for (const edge of edges) {
    for (const id of [edge.from, edge.to]) {
      if (!neighbors.has(id)) neighbors.set(id, []);
      neighbors.get(id)!.push(edge);
    }
  }
  const previous = new Map<string, { id: string; edge: GraphEdge }>();
  const queue = [focus];
  for (const id of queue) {
    for (const edge of neighbors.get(id) ?? []) {
      const next = edge.from === id ? edge.to : edge.from;
      if (next === focus || previous.has(next)) continue;
      previous.set(next, { id, edge });
      if (next === target) {
        const nodeIds = new Set([target]);
        const edgeIds = new Set<string>();
        let cursor = target;
        while (cursor !== focus) {
          const parent = previous.get(cursor)!;
          edgeIds.add(graphEdgeKey(parent.edge));
          nodeIds.add(parent.id);
          cursor = parent.id;
        }
        return { nodeIds, edgeIds };
      }
      queue.push(next);
    }
  }
}

export function graphNeighborhood(edges: readonly GraphEdge[], nodeId?: string, edgeId?: string) {
  if (!nodeId && !edgeId) return;
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  if (nodeId) nodeIds.add(nodeId);
  for (const edge of edges) {
    const key = graphEdgeKey(edge);
    if (edgeId ? key === edgeId : edge.from === nodeId || edge.to === nodeId) {
      edgeIds.add(key);
      nodeIds.add(edge.from);
      nodeIds.add(edge.to);
    }
  }
  return { nodeIds, edgeIds };
}
