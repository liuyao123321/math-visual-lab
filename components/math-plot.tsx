"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { AlertTriangle, Crosshair, Grid2X2, Minus, Plus, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { curveProbe } from "@/lib/graph-expressions";
import type { VisualizationSpec } from "@/lib/math-schema";
import { compileSafeExpression, evaluateExpression, sampleExpression } from "@/lib/math";
import { createSpatialTraces } from "@/lib/spatial-plot";
import { plotCoordinates, plotPointPosition, pointControls } from "@/lib/plot-point-control";
import { PlotParameterHandle, type InteractivePlotElement } from "./plot-parameter-handle";
import { SpatialWorkspace } from "./spatial-workspace";
import { graphLayerColor, type SpatialLessonFocus } from "@/lib/step-visualization";
import { cartesianDrawingTraces, type Drawing, type XY } from "@/lib/graph-construction";

export type PlotTrace = Record<string, unknown>;

function resolveExpressions(expressions: string[] | undefined, fallback: number[] | undefined, parameters: Record<string, number>) {
  if (!expressions) return fallback ?? [];
  return expressions.map((expression) => evaluateExpression(expression, parameters));
}

function resolveDomain(
  expressions: [string, string] | undefined,
  fallback: [number, number],
  parameters: Record<string, number>,
): [number, number] {
  if (!expressions) return fallback;
  const start = evaluateExpression(expressions[0], parameters);
  const end = evaluateExpression(expressions[1], parameters);
  if (start === null || end === null) throw new Error("动态图像区间无效");
  return start < end ? [start, end] : [end, start];
}

function colorWithAlpha(color: string, alpha: number) {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  if (!match) return `rgba(245, 158, 11, ${alpha})`;
  const value = Number.parseInt(match[1], 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

export function createPlotTraces(spec: VisualizationSpec, parameters: Record<string, number>, activeIds: string[]) {
  if (spec.kind === "space") return createSpatialTraces(spec, activeIds) as PlotTrace[];
  const traces: PlotTrace[] = [];
  const activeSet = new Set(activeIds);
  for (const layer of spec.layers) {
    const isActive = activeSet.size === 0 || activeSet.has(layer.id);
    const color = graphLayerColor(layer.color);
    if ((layer.type === "function" || layer.type === "area" || layer.type === "line") && layer.expression) {
      const domain = resolveDomain(layer.domainExpressions, layer.domain ?? spec.xDomain, parameters);
      const sampled = sampleExpression(layer.expression, domain, parameters);
      const validPoints = sampled.x.flatMap((x, index) => typeof sampled.y[index] === "number" ? [{ x, y: sampled.y[index] as number }] : []);
      if (layer.type === "area" && validPoints.length !== sampled.x.length) throw new Error("积分区域含未定义点，不能可靠填充");
      if (!validPoints.length) continue;
      const x = validPoints.map((point) => point.x);
      const y = validPoints.map((point) => point.y);
      const lower = layer.type === "area" && layer.lowerExpression
        ? sampleExpression(layer.lowerExpression, domain, parameters).y : null;
      if (lower?.some((value) => value === null)) throw new Error("积分区域下界含未定义点");
      const trace: PlotTrace = {
        uid: layer.id,
        x: layer.type === "area" ? [...x, ...(lower ? [...x].reverse() : [x[x.length - 1], x[0]])] : sampled.x,
        y: layer.type === "area" ? [...y, ...(lower ? [...lower].reverse() : [0, 0])] : sampled.y,
        type: "scatter",
        mode: "lines",
        name: layer.label,
        line: { color, width: isActive ? 3.5 : 1.8, dash: layer.dashed ? "dash" : "solid" },
        fill: layer.type === "area" ? "toself" : "none",
        fillcolor: layer.type === "area" ? colorWithAlpha(color, isActive ? 0.32 : 0.16) : undefined,
        opacity: isActive ? 1 : layer.type === "area" ? 0.65 : 0.28,
        connectgaps: false,
        hovertemplate: "x=%{x:.3f}<br>y=%{y:.3f}<extra>" + layer.label + "</extra>",
      };
      if (layer.type === "area") traces.unshift(trace);
      else traces.push(trace);
      continue;
    }
    if ((layer.x || layer.xExpressions) && (layer.y || layer.yExpressions)) {
      const rawX = resolveExpressions(layer.xExpressions, layer.x, parameters);
      const rawY = resolveExpressions(layer.yExpressions, layer.y, parameters);
      const coordinates = rawX.flatMap((x, index) => typeof x === "number" && typeof rawY[index] === "number" ? [{ x, y: rawY[index] as number }] : []);
      if (!coordinates.length) continue;
      const x = coordinates.map((point) => point.x);
      const y = coordinates.map((point) => point.y);
      traces.push({
        x, y, uid: layer.id, type: "scatter", mode: layer.type === "line" ? "lines" : "markers+text",
        text: layer.type === "points" ? coordinates.map((point) => `(${Number(point.x.toFixed(3))}, ${Number(point.y.toFixed(3))})`) : undefined,
        textposition: "top center",
        name: layer.label,
        marker: { color, size: isActive ? 11 : 8, line: { color: "#ffffff", width: 1.5 } },
        line: { color, width: isActive ? 3 : 1.5, dash: layer.dashed ? "dash" : "solid" },
        opacity: isActive ? 1 : 0.28,
        hovertemplate: "x=%{x:.3f}<br>y=%{y:.3f}<extra>" + layer.label + "</extra>",
      });
    }
  }
  return traces;
}

type MathPlotProps = {
  spec: VisualizationSpec; parameters: Record<string, number>; activeLayerIds: string[]; compact?: boolean;
  onParameterChange?: (key: string, value: number) => void; onParameterStart?: () => void;
  spatialLesson?: SpatialLessonFocus;
  editor?: { drawings: Drawing[]; onPick?: (point: XY) => void; onMovePoint?: (id: string, point: XY) => void };
};

export function MathPlot(props: MathPlotProps) {
  if (props.spec.kind === "space") {
    return <SpatialWorkspace spec={props.spec} activeLayerIds={props.activeLayerIds} compact={props.compact}
      lesson={props.spatialLesson} drawings={props.editor?.drawings} />;
  }
  return <CartesianPlot {...props} />;
}

function CartesianPlot({ spec, parameters, activeLayerIds, compact = false, onParameterChange, onParameterStart, editor }: MathPlotProps) {
  const ref = useRef<HTMLDivElement>(null);
  const plotlyRef = useRef<typeof import("plotly.js-basic-dist-min").default | null>(null);
  const { resolvedTheme } = useTheme();
  const [runtimeError, setRuntimeError] = useState("");
  const [readyPlot, setReadyPlot] = useState<InteractivePlotElement | null>(null);
  const [viewport, setViewport] = useState<{ x: XY; y: XY }>();
  const [revision, setRevision] = useState(0);
  const [snap, setSnap] = useState(false);
  const [probeOpen, setProbeOpen] = useState(false);
  const [probeId, setProbeId] = useState("");
  const [probeX, setProbeX] = useState<number>();
  const renderQueue = useRef(Promise.resolve());
  const editing = !!editor;
  const picking = !!editor?.onPick;
  const drawings = editor?.drawings;
  const controls = useMemo(() => onParameterChange ? pointControls(spec, parameters, activeLayerIds) : [], [spec, parameters, activeLayerIds, onParameterChange]);
  const plotState = useMemo(() => {
    try {
      for (const layer of spec.layers) if (layer.expression) compileSafeExpression(layer.expression, Object.keys(parameters));
      const traces = createPlotTraces(viewport ? { ...spec, xDomain: viewport.x } : spec, parameters, activeLayerIds);
      if (drawings?.length) traces.push(...cartesianDrawingTraces(drawings, [viewport?.x ?? spec.xDomain, viewport?.y ?? spec.yDomain ?? spec.xDomain]));
      return { traces, error: traces.length || editing ? "" : "当前图像没有有效数据，文字解析仍可正常查看。" };
    } catch {
      return { traces: [] as PlotTrace[], error: "图像数据无法解析，文字解析仍可正常查看。" };
    }
  }, [spec, parameters, activeLayerIds, viewport, editing, drawings]);
  const { traces, error } = plotState;
  const curves = useMemo(() => [
    ...spec.layers.flatMap((layer) => {
      if (layer.type !== "function" || !layer.expression) return [];
      try { return [{ id: layer.id, label: layer.label, expression: layer.expression,
        domain: layer.domainExpressions ? resolveDomain(layer.domainExpressions, layer.domain ?? spec.xDomain, parameters) : layer.domain, parameters }]; }
      catch { return []; }
    }),
    ...(drawings ?? []).flatMap((drawing) => drawing.type === "function" ? [{ id: drawing.id, label: drawing.input,
      expression: drawing.expression, domain: undefined, parameters: drawing.parameters }] : []),
  ], [spec, parameters, drawings]);
  const curve = curves.find(({ id }) => id === probeId) ?? curves[0];
  const probeFunction = useMemo(() => {
    if (!curve) return;
    try { return compileSafeExpression(curve.expression, Object.keys(curve.parameters)); } catch { return; }
  }, [curve]);
  const [minX, maxX] = viewport?.x ?? spec.xDomain;
  const probeMin = Math.max(minX, curve?.domain?.[0] ?? -Infinity);
  const probeMax = Math.min(maxX, curve?.domain?.[1] ?? Infinity);
  const probeSampleX = Math.min(probeMax, Math.max(probeMin, probeX ?? (probeMin + probeMax) / 2));
  const probing = probeOpen && !picking && !!curve && probeMin <= probeMax;
  const probe = probing && probeFunction ? curveProbe(probeFunction, probeSampleX, curve.parameters) : undefined;
  const probePosition = probe && readyPlot && plotPointPosition(readyPlot._fullLayout, probe.x, probe.y);

  function zoom(factor: number) {
    if (!readyPlot || !plotlyRef.current || !viewport) return;
    const scale = ([a, b]: XY) => {
      const center = (a + b) / 2, half = (b - a) / 2 * factor;
      return [center - half, center + half];
    };
    void plotlyRef.current.relayout(readyPlot, { "xaxis.range": scale(viewport.x), "yaxis.range": scale(viewport.y) }).catch(() => undefined);
  }

  useEffect(() => {
    if (!ref.current || (!traces.length && !editing)) return;
    const element = ref.current;
    setRuntimeError("");
    let cancelled = false;
    let plotly: typeof import("plotly.js-basic-dist-min").default | null = null;
    const removeDragCovers = () => document.querySelectorAll("body > .dragcover").forEach((cover) => cover.remove());
    window.addEventListener("pointerup", removeDragCovers, true);
    window.addEventListener("pointercancel", removeDragCovers, true);
    window.addEventListener("mouseup", removeDragCovers, true);
    renderQueue.current = renderQueue.current.then(async () => {
      if (cancelled) return;
      const bundle = await import("plotly.js-basic-dist-min");
      if (cancelled) return;
      plotly = bundle.default;
      if (plotlyRef.current && plotlyRef.current !== plotly) plotlyRef.current.purge(element);
      plotlyRef.current = plotly;
      const styles = getComputedStyle(element);
      const ink = styles.getPropertyValue("--foreground").trim() || "#272620";
      const grid = styles.getPropertyValue("--border").trim() || "#deded6";
      const axis = styles.getPropertyValue("--muted-foreground").trim() || "#69675f";
      await plotly.react(element, traces, {
        autosize: true,
        uirevision: editing ? "problem-drawing:" + revision : `${spec.kind}:${spec.title}`,
        margin: { l: 48, r: 18, t: editing ? 18 : 45, b: 45 },
        title: editing ? undefined : { text: spec.title, x: 0.03, font: { size: 15 } },
        paper_bgcolor: "transparent",
        plot_bgcolor: "transparent",
        font: { color: ink, family: "Microsoft YaHei, sans-serif" },
        xaxis: { title: { text: spec.xLabel }, range: spec.xDomain, gridcolor: grid, zerolinecolor: axis },
        yaxis: { title: { text: spec.yLabel }, range: spec.yDomain ?? (editing && !traces.length ? spec.xDomain : undefined), gridcolor: grid, zerolinecolor: axis,
          ...(editing ? { scaleanchor: "x", scaleratio: 1 } : {}) },
        legend: { orientation: "h", y: -0.18, x: 0 },
        hovermode: "closest",
        ...(editing ? { dragmode: "pan", showlegend: false } : {}),
        transition: { duration: onParameterChange || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180 },
      }, { responsive: true, displaylogo: false, scrollZoom: editing, modeBarButtonsToRemove: ["lasso2d", "select2d", ...(editing ? ["resetScale2d", "autoScale2d"] : [])] });
      if (!cancelled) setReadyPlot(element);
    }).catch(() => { if (!cancelled) setRuntimeError("图像组件加载失败，请刷新页面重试。"); });
    return () => {
      cancelled = true;
      window.removeEventListener("pointerup", removeDragCovers, true);
      window.removeEventListener("pointercancel", removeDragCovers, true);
      window.removeEventListener("mouseup", removeDragCovers, true);
      removeDragCovers();
    };
  }, [traces, spec, resolvedTheme, onParameterChange, editing, revision]);

  useEffect(() => {
    if (!editing || !readyPlot) return;
    function updateViewport() {
      const { xaxis, yaxis } = readyPlot?._fullLayout ?? {};
      const x = xaxis?.range, y = yaxis?.range;
      if (x?.length !== 2 || y?.length !== 2 || ![...x, ...y].every(Number.isFinite)) return;
      setViewport((current) => current && current.x.every((value, index) => value === x[index]) &&
        current.y.every((value, index) => value === y[index]) ? current : { x: [x[0], x[1]], y: [y[0], y[1]] });
    }
    readyPlot.on?.("plotly_relayout", updateViewport);
    readyPlot.on?.("plotly_afterplot", updateViewport);
    updateViewport();
    return () => {
      readyPlot.removeListener?.("plotly_relayout", updateViewport);
      readyPlot.removeListener?.("plotly_afterplot", updateViewport);
    };
  }, [editing, readyPlot]);

  useEffect(() => {
    const element = ref.current;
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
      if (element && element.clientWidth > 0 && plotlyRef.current) void Promise.resolve(plotlyRef.current.Plots.resize(element)).catch(() => undefined);
    }) : null;
    if (element) observer?.observe(element);
    return () => { observer?.disconnect(); if (element) plotlyRef.current?.purge(element); };
  }, []);

  if (error || runtimeError) return <div className="m-5 flex min-h-72 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/8 p-6 text-center text-sm text-amber-700 dark:text-amber-200"><AlertTriangle className="mr-2 size-5" />{error || runtimeError}</div>;
  const display = (value: number) => Number(value.toPrecision(6));
  return <div className="min-w-0">
    {editing && <div role="group" aria-label="二维视图" className="construction-view-tools">
      <Button type="button" variant="ghost" size="icon-sm" aria-label="放大图形" disabled={!readyPlot} onClick={() => zoom(0.8)}><Plus /></Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label="缩小图形" disabled={!readyPlot} onClick={() => zoom(1.25)}><Minus /></Button>
      <Button type="button" variant="ghost" size="sm" disabled={!readyPlot} onClick={() => { setViewport(undefined); setRevision((value) => value + 1); }}><RotateCcw />复位视野</Button>
      <Button type="button" variant="ghost" size="sm" aria-pressed={snap} onClick={() => setSnap(!snap)}><Grid2X2 />网格吸附</Button>
      <Button type="button" variant="ghost" size="sm" disabled={!curves.length || picking} aria-pressed={probeOpen} onClick={() => setProbeOpen(!probeOpen)}><Crosshair />曲线探针</Button>
    </div>}
    <div className="relative min-w-0" onPointerMove={probing && readyPlot ? (event) => {
      if (event.buttons || event.pointerType === "touch") return;
      const point = clientCoordinates(readyPlot, event.clientX, event.clientY);
      if (point && point[0] >= probeMin && point[0] <= probeMax) setProbeX(point[0]);
    } : undefined}>
    <div ref={ref} className={compact ? "h-[320px] min-h-[280px] w-full max-w-full overflow-hidden" : "h-[420px] min-h-[360px] w-full max-w-full overflow-hidden"} aria-label={spec.title} />
    {picking && readyPlot && <div aria-hidden="true" className="absolute inset-0 z-20 cursor-crosshair"
      onClick={(event) => {
        const point = clientCoordinates(readyPlot, event.clientX, event.clientY);
        if (point) editor?.onPick?.(snap ? snapPoint(readyPlot, point) : point);
      }} />}
    {readyPlot && !picking && editor?.onMovePoint && editor.drawings.map((drawing) => {
      if (drawing.type !== "point" || !("points" in drawing) || drawing.points[0]?.length !== 2) return null;
      return <DrawingPointHandle key={drawing.id} plot={readyPlot} point={drawing.points[0]} drawing={drawing} snap={snap} onMove={editor.onMovePoint!} />;
    })}
    {readyPlot && !picking && onParameterChange && controls.map((point) => <PlotParameterHandle key={point.layerId + ":" + point.parameter.key} plot={readyPlot} point={point} onChange={onParameterChange} onStart={onParameterStart} />)}
    {probePosition && <span aria-hidden="true" className="construction-probe-dot" style={probePosition} />}
    </div>
    {probeOpen && curve && <div className="construction-probe">
      <label>曲线 <select value={curve.id} onChange={(event) => setProbeId(event.target.value)}>
        {curves.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      {probing && <input type="range" aria-label="探针 x 坐标" min={probeMin} max={probeMax} step="any" value={probeSampleX}
        aria-valuetext={String(display(probeSampleX))} onChange={(event) => setProbeX(Number(event.target.value))} />}
      <output aria-live="off">{probe ? "(x, y) = (" + display(probe.x) + ", " + display(probe.y) + ") · 切线斜率 " +
        (probe.slope === undefined ? "无法估计" : "≈ " + display(probe.slope)) : "当前视野或位置没有可读的曲线值。"}</output>
    </div>}
  </div>;
}

function snapPoint(plot: InteractivePlotElement, point: XY): XY {
  const { xaxis, yaxis } = plot._fullLayout ?? {};
  const snapTo = (value: number, axis: typeof xaxis) => {
    const step = typeof axis?.dtick === "number" && axis.dtick > 0 ? axis.dtick : 1;
    const start = typeof axis?.tick0 === "number" ? axis.tick0 : 0;
    return Number((start + Math.round((value - start) / step) * step).toPrecision(12));
  };
  return [snapTo(point[0], xaxis), snapTo(point[1], yaxis)];
}

function clientCoordinates(plot: InteractivePlotElement, clientX: number, clientY: number) {
  const rect = plot.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return undefined;
  return plotCoordinates(plot._fullLayout, (clientX - rect.left) * plot.clientWidth / rect.width,
    (clientY - rect.top) * plot.clientHeight / rect.height);
}

function DrawingPointHandle({ plot, point, drawing, snap, onMove }: {
  plot: InteractivePlotElement; point: XY; drawing: Drawing; snap: boolean; onMove: (id: string, point: XY) => void;
}) {
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const [preview, setPreview] = useState<XY>();
  const [, refresh] = useState(0);
  useEffect(() => {
    const update = () => refresh((count) => count + 1);
    plot.on?.("plotly_afterplot", update);
    return () => plot.removeListener?.("plotly_afterplot", update);
  }, [plot]);
  const position = plotPointPosition(plot._fullLayout, ...(preview ?? point));
  if (!position) return null;
  return <button aria-label={"移动 " + drawing.input} type="button" title="拖动点，或用方向键微调"
    style={position} className="absolute z-10 grid size-8 -translate-x-1/2 -translate-y-1/2 touch-none cursor-grab place-items-center rounded-full select-none focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing"
    onPointerDown={(event) => {
      if (event.button !== 0 || !event.currentTarget.setPointerCapture) return;
      pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={(event) => {
      if (pointer.current?.id !== event.pointerId) return;
      const next = clientCoordinates(plot, event.clientX, event.clientY);
      if (next) setPreview(snap ? snapPoint(plot, next) : next);
    }}
    onPointerUp={(event) => {
      const start = pointer.current;
      if (start?.id !== event.pointerId) return;
      const next = clientCoordinates(plot, event.clientX, event.clientY);
      if (next && Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 3) onMove(drawing.id, snap ? snapPoint(plot, next) : next);
      pointer.current = null; setPreview(undefined);
    }}
    onLostPointerCapture={() => { pointer.current = null; setPreview(undefined); }}
    onKeyDown={(event) => {
      const x = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
      const y = event.key === "ArrowDown" ? -1 : event.key === "ArrowUp" ? 1 : 0;
      const view = plot._fullLayout;
      if ((!x && !y) || !view) return;
      event.preventDefault();
      const width = snap ? Number(view.xaxis.dtick) || 1 : (view.xaxis.range[1] - view.xaxis.range[0]) / 80;
      const height = snap ? Number(view.yaxis.dtick) || 1 : (view.yaxis.range[1] - view.yaxis.range[0]) / 80;
      const next: XY = [Number((point[0] + x * width).toPrecision(5)), Number((point[1] + y * height).toPrecision(5))];
      onMove(drawing.id, snap ? snapPoint(plot, next) : next);
    }}>
    {preview && <span aria-hidden="true" className="size-3 rounded-full border-2 border-background" style={{ backgroundColor: drawing.color }} />}
  </button>;
}
