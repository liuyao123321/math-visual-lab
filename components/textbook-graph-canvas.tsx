"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Focus, Minus, Plus, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { graphNeighborhood, graphPath, graphRelationLabels, type GraphEdge, type GraphNode, type GraphWorkspace } from "@/lib/textbook-graph-explore";
import { arrangeGraph, centerCamera, edgeGeometry, fitGraph, graphEdgeKey, nodeRadius, parallelEdgeLanes, placeEdgeLabels,
  zoomCamera, type Camera, type Point, type Viewport } from "@/lib/textbook-graph-layout";

export type GraphLocation = { id: string };

type Props = {
  workspace: GraphWorkspace;
  edges: GraphEdge[];
  selectedNode?: string;
  selectedEdge?: string;
  location?: GraphLocation;
  onNode: (id: string) => void;
  onEdge: (edge: GraphEdge) => void;
  onExpand: (id: string) => void;
};

const fallbackViewport = { width: 840, height: 520 };

const nodeTypes = {
  theorem: "定理", definition: "定义", method: "方法", question: "例题与习题",
  caution: "易错点与反例", excerpt: "摘录",
};
function nodeType(node: GraphNode) {
  if ("category" in node.source && (node.source.category === "example" || node.source.category === "exercise")) return "question";
  if (node.kind === "counterexample" || node.kind === "pitfall") return "caution";
  return node.kind;
}

function NodeShape({ type, radius }: { type: keyof typeof nodeTypes; radius: number }) {
  const props = { className: "textbook-graph-dot-body", vectorEffect: "non-scaling-stroke" };
  const r = radius;
  switch (type) {
    case "theorem": return <path {...props} d={`M0 ${-r} L${r} 0 0 ${r} ${-r} 0 Z`} />;
    case "question": return <rect {...props} x={-r * .82} y={-r * .82} width={r * 1.64} height={r * 1.64} rx={r * .19} />;
    case "method": return <path {...props} d={`M${-r} 0 l${r/2} ${-.87*r} h${r} l${r/2} ${.87*r} ${-r/2} ${.87*r} h${-r} Z`} />;
    case "caution": return <path {...props} d={`M0 ${-r} L${r} ${.8*r} ${-r} ${.8*r} Z`} />;
    case "excerpt": return <ellipse {...props} rx={r} ry={r * .64} />;
    default: return <circle {...props} r={r} />;
  }
}

function bookKey(node: GraphNode) {
  return "textbookId" in node.source ? node.source.textbookId : node.source.title;
}

const bookTones: Record<string, string> = {
  "db-book-engineering-analysis-1": "pine",
  "db-book-engineering-analysis-2": "blue",
  "db-book-linear-algebra-geometry": "ochre",
  "db-book-probability-statistics-5": "plum",
};

const characterWidth = (char: string) => /^[\x00-\x7F]$/.test(char) ? .57 : 1;
const textWidth = (text: string, font: number) => Array.from(text).reduce((width, char) => width + characterWidth(char) * font, 0);

function titleLines(title: string, limit: number) {
  const chars = Array.from(title);
  const lines: string[] = [];
  let line = "";
  let width = 0;
  for (const char of chars) {
    const length = characterWidth(char);
    if (width + length > limit && line) {
      if (lines.length) return [lines[0], line.trimEnd() + "…"];
      lines.push(line.trimEnd());
      line = "";
      width = 0;
    }
    line += char;
    width += length;
  }
  if (line) lines.push(line.trimStart());
  return lines;
}

function activate(event: KeyboardEvent<SVGGElement>, action: () => void) {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  event.stopPropagation();
  action();
}

type Drag = {
  pointer: number;
  start: Point;
  camera: Camera;
  id?: string;
  nodeStart?: Point;
  moved: boolean;
};

export function TextbookGraphCanvas({ workspace, edges, selectedNode, selectedEdge, location, onNode, onEdge, onExpand }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const markerId = useId();
  const activeDrag = useRef<Drag | undefined>(undefined);
  const moved = useRef(false);
  const lastLocation = useRef<GraphLocation | undefined>(undefined);
  const [viewport, setViewport] = useState<Viewport>(fallbackViewport);
  const [camera, setCamera] = useState<Camera>();
  const [manual, setManual] = useState<ReadonlyMap<string, Point>>(new Map());
  const [animated, setAnimated] = useState(false);
  const [panning, setPanning] = useState(false);
  const [hover, setHover] = useState<{ node?: string; edge?: string }>();
  const { graph } = workspace;
  const nodes = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);
  const positions = useMemo(() => new Map([...workspace.positions]
    .map(([id, point]) => [id, manual.get(id) ?? point])), [manual, workspace.positions]);
  const fitted = useMemo(() => fitGraph(positions, viewport), [positions, viewport]);
  const current = camera ?? fitted;
  const lanes = useMemo(() => parallelEdgeLanes(graph.edges), [graph.edges]);
  const nodeFont = Math.min(19, Math.max(14, 10.5 / current.scale));
  const edgeFont = Math.min(16, Math.max(12, 9 / current.scale));
  const nodeLabels = useMemo(() => {
    return graph.nodes.flatMap((node) => {
      const point = positions.get(node.id);
      if (!point) return [];
      const radius = nodeRadius(node.id === graph.focus);
      const lines = titleLines(node.title, 170 / nodeFont);
      const width = Math.max(0, ...lines.map((line) => textWidth(line, nodeFont)));
      return [{ node, point, radius, lines, width }];
    });
  }, [graph.focus, graph.nodes, nodeFont, positions]);
  const wires = useMemo(() => edges.flatMap((edge) => {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!from || !to) return [];
    const key = graphEdgeKey(edge);
    const relationship = graphRelationLabels[edge.relation];
    return [{ edge, key, relationship, width: textWidth(relationship, edgeFont),
      geometry: edgeGeometry(from, to, lanes.get(key) ?? 0, edge.from < edge.to,
        nodeRadius(edge.from === graph.focus), nodeRadius(edge.to === graph.focus)) }];
  }), [edgeFont, edges, graph.focus, lanes, positions]);
  const labelPositions = useMemo(() => placeEdgeLabels(wires, nodeLabels.flatMap(({ point, radius, lines, width }) => [
    { left: point.x - radius, right: point.x + radius, top: point.y - radius, bottom: point.y + radius },
    { left: point.x - width / 2 - 3, right: point.x + width / 2 + 3, top: point.y + radius + 3,
      bottom: point.y + radius + nodeFont + 7 + (lines.length - 1) * nodeFont * 1.2 },
  ]), edgeFont), [edgeFont, nodeFont, nodeLabels, wires]);
  const books = new Map(graph.nodes.map((node) => [bookKey(node), node.source.title]));
  const activeNode = hover?.node ?? (!hover && !selectedEdge ? selectedNode : undefined);
  const path = graphPath(edges, graph.focus, activeNode);
  const highlight = path ?? graphNeighborhood(edges, activeNode, hover?.edge ?? (!hover ? selectedEdge : undefined));
  const edgeNodes = new Set(edges.flatMap(({ from, to }) => [from, to]));
  const filtering = edges.length < graph.edges.length;

  useEffect(() => {
    const element = svg.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const { width, height } = contentRect;
      if (width && height) setViewport({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const surface = svg.current;
    if (!surface) return;
    const element = surface;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 130 : 1;
      setAnimated(false);
      setCamera((value) => zoomCamera(value ?? fitted, point, Math.exp(Math.max(-0.55, Math.min(0.55, -event.deltaY * units * .002)))));
    }
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [fitted]);

  useEffect(() => {
    if (!location || lastLocation.current === location) return;
    const point = positions.get(location.id);
    if (!point) return;
    const frame = requestAnimationFrame(() => {
      lastLocation.current = location;
      setAnimated(true);
      setCamera((value) => centerCamera(point, viewport, Math.max(.9, (value ?? fitted).scale)));
    });
    return () => cancelAnimationFrame(frame);
  }, [fitted, location, positions, viewport]);

  function zoom(factor: number) {
    setAnimated(true);
    setCamera((value) => zoomCamera(value ?? fitted, { x: viewport.width / 2, y: viewport.height / 2 }, factor));
  }

  function relayout() {
    const points = arrangeGraph(graph.focus, graph.nodes, graph.edges);
    setManual(points);
    setAnimated(true);
    setCamera(fitGraph(points, viewport));
  }

  function pointerDown(event: PointerEvent<SVGSVGElement>) {
    if (!event.isPrimary || event.button !== 0 || (event.target as Element).closest("[data-graph-edge]")) return;
    const id = (event.target as Element).closest("[data-graph-node]")?.getAttribute("data-graph-node") ?? undefined;
    moved.current = false;
    activeDrag.current = { pointer: event.pointerId, start: { x: event.clientX, y: event.clientY },
      camera: current, id, nodeStart: id ? positions.get(id) : undefined, moved: false };
  }

  function pointerMove(event: PointerEvent<SVGSVGElement>) {
    const drag = activeDrag.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    const dx = event.clientX - drag.start.x;
    const dy = event.clientY - drag.start.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      moved.current = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setPanning(true);
      setAnimated(false);
    }
    if (drag.id && drag.nodeStart) {
      const { id, nodeStart, camera } = drag;
      setManual((value) => new Map(value).set(id, { x: nodeStart.x + dx / camera.scale, y: nodeStart.y + dy / camera.scale }));
      setCamera(camera);
    } else {
      setCamera({ ...drag.camera, x: drag.camera.x + dx, y: drag.camera.y + dy });
    }
  }

  function pointerEnd(event: PointerEvent<SVGSVGElement>) {
    if (event.pointerId !== activeDrag.current?.pointer) return;
    activeDrag.current = undefined;
    setPanning(false);
  }

  return <div className="textbook-graph-canvas">
    <div className="textbook-graph-canvas-tools" role="group" aria-label="画布工具">
      <Button type="button" variant="ghost" size="icon-sm" aria-label="放大" title="放大" onClick={() => zoom(1.25)}><Plus /></Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label="缩小" title="缩小" onClick={() => zoom(.8)}><Minus /></Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => { setAnimated(true); setCamera(fitted); }}><Focus />适应画布</Button>
      <Button type="button" variant="ghost" size="sm" onClick={relayout}><RotateCcw />重新布局</Button>
    </div>
    <svg ref={svg} className="textbook-graph-surface" role="group" aria-label="知识点关系画布"
      tabIndex={0} data-panning={panning} viewBox={`0 0 ${viewport.width} ${viewport.height}`}
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerEnd}
      onPointerCancel={pointerEnd} onLostPointerCapture={pointerEnd}
      onPointerLeave={(event) => { if (!activeDrag.current?.moved) pointerEnd(event); setHover(undefined); }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "+" || event.key === "=") { event.preventDefault(); zoom(1.25); }
        if (event.key === "-") { event.preventDefault(); zoom(.8); }
        if (event.key === "0") { event.preventDefault(); setAnimated(true); setCamera(fitted); }
      }}>
      <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 1 1 L 9 5 L 1 9 Z" fill="context-stroke" />
        </marker>
      </defs>
      <g className="textbook-graph-world" data-animated={animated} data-scale={current.scale}
        style={{ transform: `translate(${current.x}px, ${current.y}px) scale(${current.scale})` }}>
        {wires.map(({ edge, key, geometry, relationship }) => {
          const point = labelPositions.get(key)!;
          const label = `${nodes.get(edge.from)?.title} 到 ${nodes.get(edge.to)?.title} · ${relationship}`;
          return <g key={key} data-graph-edge={key} className="textbook-graph-wire" tabIndex={0} role="button"
            aria-label={label} aria-pressed={selectedEdge === key}
            data-dimmed={!!highlight && !highlight.edgeIds.has(key)}
            data-highlighted={!!highlight?.edgeIds.has(key)} data-path={!!path?.edgeIds.has(key)}
            onPointerEnter={() => setHover({ edge: key })} onPointerLeave={() => setHover(undefined)}
            onClick={() => onEdge(edge)} onKeyDown={(event) => activate(event, () => onEdge(edge))}>
            <title>{label}</title>
            <path className="textbook-graph-wire-hit" d={geometry.path} fill="none" />
            <path className="textbook-graph-wire-stroke" d={geometry.path} fill="none" markerEnd={`url(#${markerId})`} />
            <text className="textbook-graph-wire-label" x={point.x} y={point.y}
              style={{ fontSize: edgeFont }} textAnchor="middle">{relationship}</text>
          </g>;
        })}
        {nodeLabels.map(({ node, point, radius, lines }) => {
          const focused = node.id === graph.focus;
          const expanded = workspace.branches.has(node.id);
          const type = nodeType(node);
          return <g key={node.id} className="textbook-graph-dot" data-graph-node={node.id} data-focus={focused} data-type={type}
            data-book-tone={bookTones[bookKey(node)] ?? "neutral"} transform={`translate(${point.x} ${point.y})`}
            data-dimmed={(!!highlight && !highlight.nodeIds.has(node.id)) || (filtering && !edgeNodes.has(node.id) && !focused && selectedNode !== node.id)}
            role="button" tabIndex={0} aria-pressed={selectedNode === node.id}
            aria-label={`${node.title} · ${nodeTypes[type]} · ${node.source.title}${focused ? " · 当前中心" : ""}${expanded ? " · 已展开" : ""}`}
            onPointerEnter={() => setHover({ node: node.id })} onPointerLeave={() => setHover(undefined)}
            onKeyDown={(event) => activate(event, () => onNode(node.id))}
            onClick={(event) => { if (event.detail === 0 || !moved.current) onNode(node.id); }}
            onDoubleClick={() => { if (!moved.current) { onNode(node.id); onExpand(node.id); } }}>
            <title>{node.title} · {nodeTypes[type]} · {node.source.title}</title>
            <circle className="textbook-graph-dot-ring" r={radius + 6} />
            <NodeShape type={type} radius={radius} />
            {expanded && <circle className="textbook-graph-dot-expanded" cx={radius * .7} cy={-radius * .7} r={5} />}
            <text className="textbook-graph-dot-label" textAnchor="middle" y={radius + nodeFont + 4} style={{ fontSize: nodeFont }}>
              {lines.map((line, index) => <tspan key={index} x={0} dy={index ? nodeFont * 1.2 : 0}>{line}</tspan>)}
            </text>
          </g>;
        })}
      </g>
    </svg>
    <div className="textbook-graph-canvas-key">
      <ul className="graph-type-key" aria-label="节点类型">{[...new Set(graph.nodes.map(nodeType))].map((type) => <li key={type}>
        <svg width="16" height="16" viewBox="-9 -9 18 18" aria-hidden="true"><NodeShape type={type} radius={7} /></svg>{nodeTypes[type]}
      </li>)}</ul>
      <ul aria-label="教材图例">{[...books].map(([id, title]) => <li key={id} data-book-tone={bookTones[id] ?? "neutral"}>
        <span aria-hidden="true" />{title}
      </li>)}</ul>
      <p>拖动画布或节点 · 双击节点展开</p>
    </div>
  </div>;
}
