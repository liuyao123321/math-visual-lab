"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Circle, Dot, Eye, EyeOff, Minus, Move, Pencil, Pause, Play, Plus, Redo2, RotateCcw, Trash2, Triangle, Undo2, X } from "lucide-react";
import { MathPlot } from "@/components/math-plot";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { drawingColors, readDrawing, toolInput, type Drawing, type DrawingTool, type XY } from "@/lib/graph-construction";
import type { VisualizationSpec } from "@/lib/math-schema";
import { graphLayerColor, layerFormula, type SpatialLessonFocus } from "@/lib/step-visualization";
import "./construction-workbench.css";

const tools = [
  { id: "pan", label: "平移", icon: Move },
  { id: "point", label: "点", icon: Dot },
  { id: "line", label: "直线", icon: Minus },
  { id: "segment", label: "线段", icon: Minus },
  { id: "ray", label: "射线", icon: ArrowUpRight },
  { id: "vector", label: "向量", icon: ArrowUpRight },
  { id: "circle", label: "圆", icon: Circle },
  { id: "polygon", label: "多边形", icon: Triangle },
] as const;
const instructions: Record<DrawingTool, string[]> = {
  point: ["在图上点一下，放置点。"],
  line: ["选择直线经过的第一个点。", "选择第二个点，确定直线。"],
  segment: ["选择线段的起点。", "选择线段的终点。"],
  ray: ["选择射线的起点。", "选择射线经过的另一点。"],
  vector: ["选择向量的起点。", "选择向量的终点。"],
  circle: ["在图上选择圆心。", "选择圆周上的一点，确定半径。"],
  polygon: ["依次选择顶点，至少选三个。"],
};
const MAX_DRAWINGS = 20;
type Project = { drawings: Drawing[]; hidden: string[] };
type History = { past: Project[]; current: Project; future: Project[] };
const emptyHistory: History = { past: [], current: { drawings: [], hidden: [] }, future: [] };

export function ConstructionWorkbench({ spec, parameters, activeLayerIds, compact, onParameterChange, onParameterStart, spatialLesson, workspaceKey = spec.kind, onReset }: {
  spec: VisualizationSpec; parameters: Record<string, number>; activeLayerIds: string[]; compact?: boolean;
  onParameterChange?: (key: string, value: number) => void; onParameterStart?: () => void; spatialLesson?: SpatialLessonFocus;
  workspaceKey?: string; onReset?: () => void;
}) {
  const [histories, setHistories] = useState<Record<string, History>>({});
  const [previousWorkspace, setPreviousWorkspace] = useState(workspaceKey);
  const [reset, setReset] = useState(0);
  const [playing, setPlaying] = useState<{ id: string; key: string }>();
  const [tool, setTool] = useState<DrawingTool | "pan">("pan");
  const [vertices, setVertices] = useState<XY[]>([]);
  const [input, setInput] = useState("");
  const [editingId, setEditingId] = useState("");
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const history = histories[workspaceKey] ?? emptyHistory;
  const { drawings, hidden } = history.current;
  const spatial = spec.kind === "space";
  if (previousWorkspace !== workspaceKey) {
    setPreviousWorkspace(workspaceKey); setPlaying(undefined);
    setTool("pan"); setVertices([]); setInput(""); setEditingId(""); setError("");
  }
  const plotSpec = useMemo(() => ({
    ...spec, layers: spec.layers.filter(({ id }) => !hidden.includes(id)),
  }), [hidden, spec]);
  const visibleDrawings = useMemo(() => drawings.filter(({ id }) => !hidden.includes(id)), [drawings, hidden]);
  const draft: Drawing[] = vertices.length ? [{
    id: "construction-preview", name: "已选顶点", color: "#845a21", input: "", type: "segment", points: vertices,
  }, ...vertices.map((point, index): Drawing => ({
    id: "construction-preview-" + index, name: "顶点 " + (index + 1), color: "#845a21", input: "", type: "point", points: [point],
  }))] : [];

  function setHistory(update: (history: History) => History) {
    setHistories((items) => ({ ...items, [workspaceKey]: update(items[workspaceKey] ?? emptyHistory) }));
  }

  function changeProject(update: (current: Project) => Project) {
    setHistory(({ past, current }) => ({ past: [...past.slice(-29), current], current: update(current), future: [] }));
  }

  function travel(direction: "undo" | "redo") {
    setPlaying(undefined);
    setHistory(({ past, current, future }) => {
      if (direction === "undo") {
        const previous = past.at(-1);
        return previous ? { past: past.slice(0, -1), current: previous, future: [current, ...future] } : { past, current, future };
      }
      const next = future[0];
      return next ? { past: [...past, current], current: next, future: future.slice(1) } : { past, current, future };
    });
    setEditingId(""); setInput(""); setError(""); setVertices([]);
  }

  function add(source: string, editing?: Drawing) {
    try {
      if (!editing && drawings.length >= MAX_DRAWINGS) throw new Error("本题最多添加 20 个对象，请先删除一个。");
      const next = readDrawing(source, spec, editing?.id ?? "user-" + crypto.randomUUID(),
        editing?.color ?? drawingColors[drawings.length % drawingColors.length]);
      const retained = editing && "parameters" in editing && "parameters" in next
        ? { ...next, parameters: Object.fromEntries(Object.entries(next.parameters).map(([key, value]) => [key, editing.parameters[key] ?? value])) }
        : next;
      changeProject((current) => ({ ...current, drawings: editing
        ? current.drawings.map((item) => item.id === editing.id ? retained : item) : [...current.drawings, retained] }));
      setError("");
      if (editing?.id === playing?.id) setPlaying(undefined);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法创建对象。");
      return false;
    }
  }

  function place(point: XY) {
    if (tool === "pan") return;
    if (vertices.some(([x, y]) => x === point[0] && y === point[1])) {
      setError("请选取一个不同的点。");
      return;
    }
    const next = [...vertices, point];
    const needed = tool === "point" ? 1 : tool === "polygon" ? 12 : 2;
    if (next.length < needed) { setVertices(next); setError(""); return; }
    if (add(toolInput(tool, next))) { setVertices([]); setTool("pan"); }
  }

  function choose(next: DrawingTool | "pan") {
    setTool(next); setVertices([]); setError("");
  }

  function toggle(id: string) {
    changeProject((current) => ({ ...current, hidden: current.hidden.includes(id)
      ? current.hidden.filter((item) => item !== id) : [...current.hidden, id] }));
  }

  function remove(id: string) {
    if (playing?.id === id) setPlaying(undefined);
    changeProject((current) => ({ drawings: current.drawings.filter((item) => item.id !== id), hidden: current.hidden.filter((item) => item !== id) }));
    if (editingId === id) { setEditingId(""); setInput(""); }
  }

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setHistories((items) => {
        const history = items[workspaceKey];
        if (!history) return items;
        const drawings = history.current.drawings.map((item) => {
          if (item.id !== playing.id || !("parameters" in item) || !(playing.key in item.parameters)) return item;
          const current = item.parameters[playing.key];
          const value = current >= 10 ? -10 : Math.min(10, Math.round((current + 0.1) * 10) / 10);
          return { ...item, parameters: { ...item.parameters, [playing.key]: value } };
        });
        return { ...items, [workspaceKey]: { ...history, current: { ...history.current, drawings } } };
      });
    }, 65);
    return () => window.clearInterval(timer);
  }, [playing, workspaceKey]);

  return <section className="construction-workbench @container" aria-label="绘图工作台" onKeyDown={(event) => {
    if (event.key === "Escape") { choose("pan"); setEditingId(""); setInput(""); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !(event.target instanceof HTMLInputElement)) {
      event.preventDefault(); travel(event.shiftKey ? "redo" : "undo");
    }
  }}>
    <header className="construction-toolbar">
      <h3>绘图工作台</h3>
      {!spatial && <div role="group" aria-label="画布工具" className="construction-tools">
        {tools.map(({ id, label, icon: Icon }) => <Button type="button" key={id} variant={id === tool ? "secondary" : "ghost"}
          size="sm" aria-pressed={id === tool} onClick={() => choose(id)}><Icon aria-hidden="true" />{label}</Button>)}
      </div>}
      <div role="group" aria-label="绘图历史" className="construction-history">
        <Button type="button" size="sm" variant="ghost" onClick={() => {
          if (drawings.length || hidden.length) changeProject(() => emptyHistory.current);
          setPlaying(undefined); choose("pan"); setEditingId(""); setInput(""); setReset((value) => value + 1); onReset?.();
        }}><RotateCcw />恢复画布</Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="撤销绘图" title="撤销" disabled={!history.past.length} onClick={() => travel("undo")}><Undo2 /></Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="重做绘图" title="重做" disabled={!history.future.length} onClick={() => travel("redo")}><Redo2 /></Button>
      </div>
    </header>
    {!spatial && tool !== "pan" && <div className="construction-instruction">
      <p role="status">{instructions[tool][vertices.length] ?? instructions[tool][0]}{tool === "polygon" && " 已选 " + vertices.length + " 个。"}</p>
      {tool === "polygon" && <Button type="button" size="sm" variant="secondary" disabled={vertices.length < 3}
        onClick={() => { if (add(toolInput("polygon", vertices))) choose("pan"); }}>闭合多边形</Button>}
      <Button type="button" size="sm" variant="ghost" onClick={() => choose("pan")}>取消绘制</Button>
    </div>}
    <div className="construction-layout">
      <div className="construction-canvas">
        <MathPlot key={workspaceKey + ":" + reset} spec={plotSpec} parameters={parameters} activeLayerIds={activeLayerIds} compact={compact}
          spatialLesson={spatialLesson} onParameterChange={onParameterChange} onParameterStart={onParameterStart}
          editor={{ drawings: draft.length ? [...visibleDrawings, ...draft] : visibleDrawings, onPick: tool !== "pan" ? place : undefined,
            onMovePoint: (id, point) => {
              const item = drawings.find((drawing) => drawing.id === id);
              if (!item) return;
              const prefix = item.name === "点" ? "" : item.name + " = ";
              if (add(prefix + toolInput("point", [point]), item) && editingId === id) { setEditingId(""); setInput(""); }
            } }} />
      </div>
      <aside className="construction-objects" aria-label="图形对象">
        {spec.layers.length > 0 && <div>
          <h4>题目图形</h4>
          <ul className="construction-list">
            {spec.layers.map((layer) => <li key={layer.id}>
              <Button type="button" size="icon-sm" variant="ghost" aria-label={(hidden.includes(layer.id) ? "显示" : "隐藏") + layer.label}
                onClick={() => toggle(layer.id)}>{hidden.includes(layer.id) ? <EyeOff /> : <Eye />}</Button>
              <span className="construction-object-name"><span className="construction-swatch" aria-hidden="true" style={{ backgroundColor: graphLayerColor(layer.color) }} />
                <span className="min-w-0">{layer.label}<code className="construction-expression">{layerFormula(layer, spatial)}</code></span></span>
            </li>)}
          </ul>
        </div>}
        <div>
          <h4>我的图形</h4>
          {spatial && <p className="construction-hint">选上方模板，修改坐标或公式后添加。</p>}
          {drawings.length > 0 && <ul className="construction-list">
            {drawings.map((item) => <li key={item.id} className="construction-user-object"><div className="construction-object-row">
              <Button type="button" size="icon-sm" variant="ghost" aria-label={(hidden.includes(item.id) ? "显示 " : "隐藏 ") + item.input}
                onClick={() => toggle(item.id)}>{hidden.includes(item.id) ? <EyeOff /> : <Eye />}</Button>
              <div className="construction-object-name">
                <span className="construction-swatch" aria-hidden="true" style={{ backgroundColor: item.color }} />
                <code className="construction-expression">{item.input}</code>
              </div>
              <Button type="button" size="icon-sm" variant="ghost" aria-label={"编辑 " + item.input} onClick={() => {
                setEditingId(item.id); setInput(item.input); setError(""); inputRef.current?.focus();
              }}><Pencil /></Button>
              <Button type="button" size="icon-sm" variant="ghost" aria-label={"删除 " + item.input} onClick={() => remove(item.id)}><Trash2 /></Button>
              </div>
              {"parameters" in item && Object.entries(item.parameters).map(([key, value]) => {
                const running = playing?.id === item.id && playing.key === key;
                return <div key={key} className="construction-slider">
                  <label><span>{key} = {value}</span><input aria-label={"参数 " + key + " · " + item.input} type="range" min={-10} max={10} step={0.1} value={value}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      setPlaying(undefined);
                      changeProject((current) => ({ ...current, drawings: current.drawings.map((drawing) =>
                        drawing.id === item.id && "parameters" in drawing ? { ...drawing, parameters: { ...drawing.parameters, [key]: next } } : drawing) }));
                    }} /></label>
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={(running ? "暂停参数 " : "播放参数 ") + key} onClick={() => {
                    if (running) setPlaying(undefined);
                    else { changeProject((current) => current); setPlaying({ id: item.id, key }); }
                  }}>{running ? <Pause /> : <Play />}</Button>
                </div>;
              })}
            </li>)}
          </ul>}
          <form className="construction-input" onSubmit={(event) => {
            event.preventDefault();
            if (add(input, drawings.find(({ id }) => id === editingId))) { setInput(""); setEditingId(""); }
          }}>
            <label htmlFor={inputId} className="sr-only">输入公式或坐标</label>
            <Input id={inputId} ref={inputRef} value={input} onChange={(event) => { setInput(event.target.value); setError(""); }}
              placeholder="输入公式或坐标" maxLength={400} aria-invalid={!!error} />
            <Button type="submit" size="icon" variant={editingId ? "default" : "outline"} disabled={!input.trim()}
              aria-label={editingId ? "保存对象" : "添加对象"} title={editingId ? "保存对象" : "添加对象"}><Plus /></Button>
            {editingId && <Button type="button" size="icon" variant="ghost" aria-label="取消编辑" onClick={() => { setEditingId(""); setInput(""); setError(""); }}><X /></Button>}
          </form>
          {error && <p role="alert" className="construction-error">{error}</p>}
        </div>
      </aside>
    </div>
  </section>;
}
