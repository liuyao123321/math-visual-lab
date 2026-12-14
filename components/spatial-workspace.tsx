"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { Box, Grid2X2, Minus, Plus, RotateCcw } from "lucide-react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { Button } from "@/components/ui/button";
import { MathFormula, MathText } from "@/components/math-formula";
import { SpatialLessonDiagram } from "./spatial-lesson-diagram";
import type { VisualizationSpec } from "@/lib/math-schema";
import { createSpatialTraces, sectionAxes, spatialMeshLines, spatialMeshSection, spatialSampleSize, spatialSectionMesh, spatialSolidBounds, type SectionAxis } from "@/lib/spatial-plot";
import type { SpatialLessonFocus } from "@/lib/step-visualization";
import { spatialDrawingLayer, type Drawing } from "@/lib/graph-construction";
import "./spatial-workspace.css";

gsap.registerPlugin(useGSAP);

type Vector = { x: number; y: number; z: number };
type Camera = { eye: Vector; up: Vector; center?: Vector; projection: { type: "orthographic" } };
type Renderer = typeof import("plotly.js-gl3d-dist-min").default;
type PlotElement = HTMLDivElement & {
  on?: (name: "plotly_relayout", callback: (event: { "scene.camera"?: Camera }) => void) => void;
};

const camera = (eye: Vector, up: Vector = { x: 0, y: 0, z: 1 }): Camera =>
  ({ eye, up, center: { x: 0, y: 0, z: 0 }, projection: { type: "orthographic" } });
const views = [
  { id: "orbit", label: "立体", camera: camera({ x: 1.45, y: -1.68, z: 1.22 }) },
  { id: "top", label: "俯视 XY", camera: camera({ x: 0, y: 0, z: 2.5 }, { x: 0, y: 1, z: 0 }) },
  { id: "front", label: "正视 XZ", camera: camera({ x: 0, y: -2.5, z: 0 }) },
  { id: "side", label: "侧视 YZ", camera: camera({ x: 2.5, y: 0, z: 0 }) },
] as const;
type View = typeof views[number]["id"];

const palettes = {
  light: ["#326d58", "#b0632a", "#4c648e", "#91608d", "#6b7030", "#944d45"],
  dark: ["#68b79a", "#e5a26a", "#8fa9d8", "#cb92c9", "#c2c578", "#db938b"],
};
const sectionColors = { light: "#aa5524", dark: "#efac72" };
const format = (value: number) => Number(value.toPrecision(5)).toString();
const excludedAxis = { orbit: undefined, top: "z", front: "y", side: "x" } as const;

function layerColor(color: string | undefined, theme: keyof typeof palettes, index: number) {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return palettes[theme][index % palettes[theme].length];
  if (theme === "light") return color;
  const value = Number.parseInt(color.slice(1), 16);
  const channel = (shift: number) => Math.round(((value >> shift) & 255) * 0.72 + 255 * 0.28);
  return `rgb(${channel(16)}, ${channel(8)}, ${channel(0)})`;
}

function viewRange(domain: [number, number] | undefined, coordinates: number[]): [number, number] {
  const min = Math.min(domain?.[0] ?? Infinity, ...coordinates);
  const max = Math.max(domain?.[1] ?? -Infinity, ...coordinates);
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [-1, 1];
  if (min === max) return [min - 0.5, max + 0.5];
  const margin = (max - min) * 0.05;
  return [min - margin, max + margin];
}

function prepareScene(spec: VisualizationSpec, drawings?: Drawing[]) {
  const custom = (drawings ?? []).flatMap((drawing) => {
    const layer = spatialDrawingLayer(drawing, spec);
    return layer ? [layer] : [];
  });
  return [...spec.layers, ...custom].flatMap((layer, index) => {
    try {
      const [mesh] = createSpatialTraces({ ...spec, layers: [layer] }, []);
      const solid = layer.type === "solid";
      return [{ layer, index, mesh, solid, custom: index >= spec.layers.length,
        edges: mesh.type === "mesh3d" ? spatialMeshLines(mesh, solid, false) : undefined,
        grid: mesh.type === "mesh3d" ? spatialMeshLines(mesh, solid, true) : undefined }];
    } catch { return []; }
  });
}

export function SpatialWorkspace({ spec, activeLayerIds, compact, lesson, drawings }: {
  spec: VisualizationSpec;
  activeLayerIds: string[];
  compact?: boolean;
  lesson?: SpatialLessonFocus;
  drawings?: Drawing[];
}) {
  const { resolvedTheme } = useTheme();
  const theme = resolvedTheme === "dark" ? "dark" : "light";
  const sectionColor = sectionColors[theme];
  const allLayers = useMemo(() => prepareScene(spec, drawings), [spec, drawings]);
  const scene = useMemo(() => ({
    layers: allLayers,
    x: viewRange(spec.xDomain, allLayers.flatMap(({ mesh }) => mesh.x)),
    y: viewRange(spec.yDomain, allLayers.flatMap(({ mesh }) => mesh.y)),
    z: viewRange(spec.zDomain, allLayers.flatMap(({ mesh }) => mesh.z)),
  }), [allLayers, spec]);
  const focusKey = lesson ? lesson.key + (lesson.fullView ? ":full" : "") : "";
  const defaultView = lesson?.mode === "projection" && !lesson.fullView ? "top" : "orbit";
  const [hidden, setHidden] = useState<string[]>([]);
  const [grid, setGrid] = useState(false);
  const [opacity, setOpacity] = useState(0.82);
  const [sectionAxis, setSectionAxis] = useState<SectionAxis>("x");
  const [sectionTarget, setSectionTarget] = useState<{ key: string; id: string }>();
  const [viewSelection, setViewSelection] = useState<{ key: string; value: View | null }>();
  const view = viewSelection?.key === focusKey ? viewSelection.value : defaultView;
  const [section, setSection] = useState<{ key: string; value: number | null }>();
  const sectionPosition = section?.key === focusKey ? section.value : lesson?.mode === "section" && !lesson.fullView ? 0.5 : null;
  const [showEdge, setShowEdge] = useState(false);
  const [basePoint, setBasePoint] = useState<[number, number]>();
  const [nearViewport, setNearViewport] = useState(false);
  const visible = nearViewport || typeof IntersectionObserver !== "function";
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const canvas = useRef<HTMLDivElement>(null);
  const plot = useRef<PlotElement>(null);
  const sliceControl = useRef<HTMLDivElement>(null);
  const currentCamera = useRef<Camera>(views[0].camera);
  const cameraFocus = useRef<string | undefined>(undefined);
  const renderer = useRef<Renderer | null>(null);
  const readyRef = useRef(false);
  const renderQueue = useRef(Promise.resolve());
  const solids = useMemo(() => scene.layers.filter(({ layer, solid }) => solid && !hidden.includes(layer.id)), [scene.layers, hidden]);
  const targetId = sectionTarget?.key === focusKey ? sectionTarget.id : lesson?.targetId;
  const solid = useMemo(() => solids.find(({ layer }) => layer.id === targetId) ?? solids[0], [solids, targetId]);
  const heightLayer = useMemo(() => {
    if (lesson?.mode !== "height" || !lesson.boundary || !lesson.layerIds.every((id) => spec.layers.some((layer) => layer.id === id) && !hidden.includes(id))) return;
    return prepareScene({ ...spec, layers: [lesson.boundary] })[0];
  }, [lesson, spec, hidden]);
  const projection = lesson?.mode === "projection" ? scene.layers.find(({ layer }) => layer.id === lesson.targetId && !hidden.includes(layer.id)) : undefined;
  const boundaryLayer = heightLayer ?? solid;
  const geometry = useMemo(() => {
    if (!boundaryLayer) return;
    try { return spatialSolidBounds(spec, boundaryLayer.layer); } catch { return; }
  }, [spec, boundaryLayer]);
  const sectionEnabled = solid !== undefined && sectionPosition !== null;
  const fixedAxis = section?.key === focusKey ? sectionAxis : "x";
  const sectionDomain = solid ? meshRange(solid.mesh[fixedAxis]) : spec.xDomain;
  const cut = sectionDomain[0] * (1 - (sectionPosition ?? 0.5)) + sectionDomain[1] * (sectionPosition ?? 0.5);
  const slice = useMemo(() => {
    if (!sectionEnabled || fixedAxis !== "x" || !solid) return;
    try { return spatialSolidBounds(spec, solid.layer).column(cut); }
    catch { return null; }
  }, [sectionEnabled, fixedAxis, spec, solid, cut]);
  const sectionSegments = useMemo(() => solid && sectionEnabled && fixedAxis !== "x"
    ? spatialMeshSection(solid.mesh, fixedAxis, cut) : undefined, [solid, sectionEnabled, fixedAxis, cut]);
  const sectionCoordinates = sectionAxes[fixedAxis];
  const baseOutline = useMemo(() => {
    if (!boundaryLayer) return;
    const { mesh } = boundaryLayer;
    const row = Array.from({ length: spatialSampleSize }, (_, index) => index * spatialSampleSize);
    const start = row.map((index): [number, number] => [mesh.x[index], mesh.y[index]]);
    const end = row.reverse().map((index): [number, number] => [mesh.x[index], mesh.y[index + spatialSampleSize - 1]]);
    return [...start, ...end];
  }, [boundaryLayer]);
  const rangeX = geometry?.domain ?? spec.xDomain;
  const rangeY: [number, number] = [scene.y[0], scene.y[1]];
  const rangeZ: [number, number] = [scene.z[0], scene.z[1]];
  const pointX = basePoint?.[0] ?? rangeX[0] + (rangeX[1] - rangeX[0]) / 2;
  const heightSample = useMemo(() => {
    if (!heightLayer || !geometry) return;
    try {
      const [a, b] = geometry.limits(pointX);
      return geometry.heightAt(pointX, basePoint?.[1] ?? a + (b - a) / 2);
    } catch { return; }
  }, [heightLayer, geometry, pointX, basePoint]);
  const sliceOutline = slice ? [...slice.map(({ y, upper }): [number, number] => [y, upper]),
    ...slice.slice().reverse().map(({ y, lower }): [number, number] => [y, lower])] : undefined;
  const zBounds = solid?.layer.zBounds;
  const tetrahedronSlice = zBounds?.[0] === "0" && zBounds[1] === "1-x-y";

  function moveBasePoint([x, y]: [number, number]) {
    setBasePoint([Math.min(rangeX[1], Math.max(rangeX[0], x)), y]);
  }

  function changeSection(value: number | null) {
    setSection({ key: focusKey, value });
  }

  useGSAP(() => {
    if (!sectionEnabled || !sliceControl.current) return;
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.fromTo(sliceControl.current, { opacity: 0.65 }, { opacity: 1, duration: 0.18, ease: "power2.out" });
    });
    return () => media.revert();
  }, { dependencies: [sectionEnabled], revertOnUpdate: true });

  const traces = useMemo(() => {
    const data: object[] = [];
    for (const { layer, index, mesh, edges, grid: meshGrid, solid: isSolid, custom } of scene.layers) {
      if (hidden.includes(layer.id)) continue;
      const color = layerColor(layer.color, theme, index);
      const emphasized = custom || !activeLayerIds.length || activeLayerIds.includes(layer.id);
      const { arrow, ...base } = "arrow" in mesh ? mesh : { ...mesh, arrow: undefined };
      if (mesh.type === "scatter3d") {
        data.push({ ...base, uid: layer.id, showlegend: false, opacity: emphasized ? 1 : 0.32 });
        if (arrow) data.push({ ...arrow, uid: layer.id + "-arrow", opacity: emphasized ? 1 : 0.32 });
        continue;
      }
      const focusedSection = sectionEnabled && solid?.layer.id === layer.id;
      data.push({
        ...base, uid: layer.id, color, opacity: opacity * (focusedSection ? 0.16 : emphasized ? (custom && isSolid ? 0.65 : 1) : 0.32), showlegend: false,
        lighting: { ambient: 0.68, diffuse: 0.78, specular: 0.12, roughness: 0.88 },
        lightposition: { x: 120, y: -200, z: 340 },
        hovertemplate: `${spec.xLabel}=%{x:.4g}<br>${spec.yLabel}=%{y:.4g}<br>z=%{z:.4g}<extra>%{fullData.name}</extra>`,
      });
      if (edges) data.push({
        ...(grid ? meshGrid : edges), uid: layer.id + "-lines", type: "scatter3d", mode: "lines",
        showlegend: false, hoverinfo: "skip", opacity: sectionEnabled ? 0.45 : emphasized ? 0.88 : 0.32,
        line: { width: grid ? 2 : 4, color },
      });
    }
    if (slice) {
      const boundary = [...slice.map(({ y, upper: z }) => ({ y, z })), ...slice.slice().reverse().map(({ y, lower: z }) => ({ y, z }))];
      boundary.push(boundary[0]);
      data.push(
        { ...spatialSectionMesh(cut, slice), uid: "section", type: "mesh3d", name: `x = ${format(cut)}`,
          color: sectionColor, opacity: 0.84, lighting: { ambient: 1, diffuse: 0 }, showlegend: false,
          hovertemplate: "x=%{x:.4g}<br>y=%{y:.4g}<br>z=%{z:.4g}<extra>截面</extra>" },
        { x: boundary.map(() => cut), y: boundary.map((point) => point.y), z: boundary.map((point) => point.z),
          uid: "section-outline", type: "scatter3d", mode: "lines", showlegend: false, hoverinfo: "skip", line: { color: sectionColor, width: 6 } },
      );
    }
    if (sectionSegments?.length) {
      const coordinates = (axis: SectionAxis) => sectionSegments.flatMap((segment) => [
        ...segment.map((point) => axis === fixedAxis ? cut : point[sectionCoordinates[0] === axis ? 0 : 1]), null,
      ]);
      data.push({ uid: "section-outline", type: "scatter3d", mode: "lines", x: coordinates("x"), y: coordinates("y"), z: coordinates("z"),
        line: { color: sectionColor, width: 7 }, showlegend: false, hoverinfo: "skip" });
    }
    if (projection && showEdge && !hidden.includes(projection.layer.id)) {
      const { mesh } = projection;
      const edge = Array.from({ length: spatialSampleSize }, (_, index) => (index + 1) * spatialSampleSize - 1);
      data.push({ uid: "lesson-edge", type: "scatter3d", mode: "lines", showlegend: false, hoverinfo: "skip",
        x: edge.map((index) => mesh.x[index]), y: edge.map((index) => mesh.y[index]), z: edge.map((index) => mesh.z[index]),
        line: { width: 9, color: sectionColor } });
    }
    if (heightSample) {
      data.push({ uid: "lesson-height", type: "scatter3d", mode: "lines+markers", showlegend: false, hoverinfo: "skip",
        x: [pointX, pointX], y: [heightSample.y, heightSample.y], z: [heightSample.lower, heightSample.upper],
        line: { width: 9, color: sectionColor }, marker: { size: 5, color: sectionColor } });
    }
    return data.length || !drawings ? data : [{ type: "scatter3d", mode: "markers", x: [0], y: [0], z: [0], marker: { opacity: 0 }, hoverinfo: "skip", showlegend: false }];
  }, [scene.layers, hidden, theme, activeLayerIds, sectionEnabled, grid, slice, cut, sectionColor, spec.xLabel, spec.yLabel,
    projection, showEdge, heightSample, pointX, drawings, opacity, solid, sectionSegments, fixedAxis, sectionCoordinates]);

  useEffect(() => {
    const node = canvas.current;
    if (!node || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver(([entry]) => setNearViewport(entry.isIntersecting), { rootMargin: "320px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = plot.current;
    if (!visible || !element) return;
    let frame = 0;
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (readyRef.current && element.clientWidth && element.clientHeight) {
          void Promise.resolve(renderer.current?.Plots.resize(element)).catch(() => undefined);
        }
      });
    }) : undefined;
    const contextLost = () => { readyRef.current = false; setReady(false); setError(true); };
    observer?.observe(element);
    element.addEventListener("webglcontextlost", contextLost, true);
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      element.removeEventListener("webglcontextlost", contextLost, true);
      readyRef.current = false;
      setReady(false);
      renderQueue.current = renderQueue.current.then(() => renderer.current?.purge(element));
    };
  }, [visible, retry]);

  useEffect(() => {
    const element = plot.current;
    if (!visible || !element || (!scene.layers.length && !drawings) || error) return;
    let obsolete = false;
    renderQueue.current = renderQueue.current.then(async () => {
      if (obsolete) return;
      try {
        const { default: engine } = await import("plotly.js-gl3d-dist-min");
        if (obsolete) return;
        renderer.current = engine;
        if (cameraFocus.current !== focusKey) {
          cameraFocus.current = focusKey;
          currentCamera.current = views.find(({ id }) => id === defaultView)!.camera;
        }
        const styles = getComputedStyle(element);
        const ink = styles.getPropertyValue("--foreground").trim();
        const gridColor = styles.getPropertyValue("--input").trim();
        const axis = (label: string, range: number[], visible: boolean) => ({
          title: { text: label, font: { size: 15 } }, range, tickfont: { size: 11 },
          visible,
          nticks: 5, showbackground: false, showgrid: true, gridcolor: gridColor,
          showline: true, linecolor: gridColor, zeroline: true, zerolinecolor: gridColor,
        });
        const firstDraw = !readyRef.current;
        await engine.react(element, traces, {
          autosize: true, margin: { l: 4, r: 4, t: 2, b: 2 },
          paper_bgcolor: "transparent", plot_bgcolor: "transparent", showlegend: false,
          font: { color: ink, family: "Microsoft YaHei, sans-serif" },
          scene: {
            uirevision: focusKey || "spatial-camera", camera: currentCamera.current,
            aspectmode: "data", dragmode: "orbit", hovermode: "closest",
            xaxis: axis(spec.xLabel, scene.x, view !== "side"),
            yaxis: axis(spec.yLabel, scene.y, view !== "front"),
            zaxis: axis("z", scene.z, view !== "top"),
          },
        }, { displayModeBar: false, displaylogo: false, scrollZoom: true });
        if (obsolete) return;
        if (element.querySelector(".no-webgl") || !element.querySelector(".gl-container canvas")) throw new Error("WebGL canvas unavailable");
        if (firstDraw) element.on?.("plotly_relayout", (event) => {
          const next = event["scene.camera"];
          if (next?.eye && next !== currentCamera.current) {
            currentCamera.current = next;
            setViewSelection({ key: cameraFocus.current ?? "", value: views.find((item) => sameDirection(item.camera.eye, next.eye))?.id ?? null });
          }
        });
        readyRef.current = true;
        setReady(true);
      } catch {
        if (!obsolete) { setReady(false); setError(true); }
      }
    });
    return () => { obsolete = true; };
  }, [visible, scene, traces, spec.xLabel, spec.yLabel, theme, view, error, retry, focusKey, defaultView, drawings]);

  const moveCamera = useCallback((next: Camera, nextView?: View) => {
    cameraFocus.current = focusKey;
    currentCamera.current = next;
    if (nextView) setViewSelection({ key: focusKey, value: nextView });
    if (plot.current && renderer.current && readyRef.current) {
      const axes = nextView ? Object.fromEntries(["x", "y", "z"].map((axis) =>
        [`scene.${axis}axis.visible`, excludedAxis[nextView] !== axis])) : {};
      void renderer.current.relayout(plot.current, { "scene.camera": next, ...axes }).catch(() => undefined);
    }
  }, [focusKey]);

  const zoom = useCallback((factor: number) => {
    const current = currentCamera.current;
    const eye = current.eye;
    const distance = Math.hypot(eye.x, eye.y, eye.z);
    if (!distance) return;
    const ratio = Math.max(0.65, Math.min(6, distance * factor)) / distance;
    moveCamera({ ...current, eye: { x: eye.x * ratio, y: eye.y * ratio, z: eye.z * ratio } });
  }, [moveCamera]);

  useEffect(() => {
    const element = plot.current;
    if (!element || !ready) return;
    function wheel(event: WheelEvent) {
      if (!readyRef.current || !event.deltaY) return;
      event.preventDefault();
      event.stopPropagation();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * 240 : event.deltaY;
      zoom(Math.exp(Math.max(-1, Math.min(1, delta * 0.002))));
    }
    element.addEventListener("wheel", wheel, { capture: true, passive: false });
    return () => element.removeEventListener("wheel", wheel, true);
  }, [ready, zoom]);

  const fallback = useMemo(() => {
    if (!error) return;
    const segments: [[number, number], [number, number]][] = [];
    const markers: [number, number][] = [];
    for (const { mesh, edges, layer } of scene.layers) {
      if (hidden.includes(layer.id)) continue;
      const coordinates = edges ?? mesh;
      for (let index = 0; index < coordinates.x.length; index++) {
        const x = coordinates.x[index], y = coordinates.y[index];
        if (x === null || y === null) continue;
        if (layer.type === "points3d") markers.push([x, y]);
        else if (index > 0 && coordinates.x[index - 1] !== null && coordinates.y[index - 1] !== null) {
          segments.push([[coordinates.x[index - 1]!, coordinates.y[index - 1]!], [x, y]]);
        }
      }
    }
    return { segments, markers };
  }, [error, scene.layers, hidden]);
  const empty = !drawings && scene.layers.every(({ layer }) => hidden.includes(layer.id));
  const invalidCount = spec.layers.length + (drawings?.length ?? 0) - scene.layers.length;
  const hasSolid = scene.layers.some(({ solid }) => solid);
  return <section aria-label={spec.title} className="spatial-workspace" data-lesson-mode={lesson?.mode}>
    <header className="spatial-header">
      <div className="spatial-heading">
        <Box aria-hidden="true" />
        <h3>{spec.title}</h3>
      </div>
      <div className="spatial-camera" role="group" aria-label="图形视角">
        {views.map((item) => <Button key={item.id} type="button" size="sm" variant="ghost"
          aria-pressed={view === item.id} disabled={!ready || empty} onClick={() => moveCamera(item.camera, item.id)}>{item.label}</Button>)}
      </div>
    </header>
    {projection && <div className="spatial-section-bar">
      <Button type="button" variant="outline" size="sm" aria-label="在图中高亮投影的 y 上界" aria-pressed={showEdge && !hidden.includes(projection.layer.id)}
        onClick={() => {
          setShowEdge(!showEdge || hidden.includes(projection.layer.id));
          setHidden((previous) => previous.filter((id) => id !== projection.layer.id));
        }}>看投影边界 {projection.layer.yBounds?.[1] && <MathFormula value={"y=" + projection.layer.yBounds[1]} block={false} />}</Button>
    </div>}
    {hasSolid && <div className="spatial-section-bar">
      <Button type="button" variant="outline" size="sm" disabled={!solid} aria-pressed={sectionEnabled}
        onClick={() => { if (!sectionEnabled && section?.key !== focusKey) setSectionAxis("x"); changeSection(sectionEnabled ? null : 0.5); }}>{fixedAxis === "x" ? "固定 x 看截面" : "固定 " + fixedAxis + " 看截面"}</Button>
      {sectionEnabled && <div ref={sliceControl} className="spatial-section-control">
        <div className="spatial-tools" role="group" aria-label="截面轴">
          {(["x", "y", "z"] as const).map((axis) => <Button key={axis} type="button" variant="outline" size="sm"
            aria-pressed={fixedAxis === axis} onClick={() => { setSectionAxis(axis); changeSection(0.5); }}>固定 {axis.toUpperCase()}</Button>)}
          {solids.length > 1 && <select aria-label="截面对象" value={solid.layer.id} onChange={(event) => setSectionTarget({ key: focusKey, id: event.target.value })}>
            {solids.map(({ layer }) => <option key={layer.id} value={layer.id}>{layer.label}</option>)}
          </select>}
        </div>
        <label>
          <span><span className="spatial-swatch" aria-hidden="true" style={{ backgroundColor: sectionColor }} />{solid.layer.label}的截面</span>
          <output>{fixedAxis} = {format(cut)}</output>
          <input type="range" min={0} max={1} step={0.01} value={sectionPosition}
            aria-label={"截面 " + fixedAxis + " 坐标"} aria-valuetext={format(cut)} onChange={(event) => changeSection(Number(event.target.value))} />
        </label>
        <div className="spatial-range-ends"><span>{fixedAxis} = {format(sectionDomain[0])}</span><span>{fixedAxis} = {format(sectionDomain[1])}</span></div>
        {slice && <p>{format(slice[0].y)} ≤ {spec.yLabel} ≤ {format(slice[slice.length - 1].y)}</p>}
        {sectionSegments?.length === 0 && <p role="status">此位置没有可显示的截面轮廓。</p>}
        {slice === null && <p role="status">此位置的边界未定义，移动滑块可查看其他截面。</p>}
      </div>}
    </div>}
    <div ref={canvas} className={compact ? "spatial-stage spatial-stage--compact" : "spatial-stage"}>
      <div ref={plot} className="spatial-plot" aria-label="可旋转的三维坐标图" aria-hidden={error || undefined} />
      {ready && !error && !empty && <div className="spatial-zoom" role="group" aria-label="缩放与复位">
        <Button type="button" variant="outline" size="icon" aria-label="放大图形" onClick={() => zoom(0.8)}><Plus /></Button>
        <Button type="button" variant="outline" size="icon" aria-label="缩小图形" onClick={() => zoom(1.25)}><Minus /></Button>
        <Button type="button" variant="outline" size="icon" aria-label="复位视角" onClick={() => moveCamera(views.find(({ id }) => id === defaultView)!.camera, defaultView)}><RotateCcw /></Button>
      </div>}
      {(error || !ready || empty) && <div className={error ? "spatial-stage-status spatial-fallback" : "spatial-stage-status"} role="status">
        {scene.layers.length === 0 && !drawings ? "当前边界无法绘制，仍可查看对应公式。"
          : error ? <><span>浏览器无法加载 WebGL · 当前显示 XY 投影</span>
            {fallback && <SpatialLessonDiagram label="三维图形的 XY 投影" axes={[spec.xLabel, spec.yLabel]} ranges={[scene.x, scene.y]}
              segments={fallback.segments} markers={fallback.markers} />}
            <Button type="button" variant="outline" size="sm" onClick={() => { setError(false); setRetry((previous) => previous + 1); }}>重试绘图</Button></>
            : empty ? "显示图层后即可查看图形。" : "正在准备三维图形…"}
      </div>}
    </div>
    {baseOutline && (heightSample || (slice && sliceOutline)) && <div className="spatial-diagrams">
      <div>
        <p>{heightSample ? "在底面拖动 P，观察图中竖线" : "在底面拖动切线，移动截面"}</p>
        <SpatialLessonDiagram label={heightSample ? "底面投影，拖动 P 或用方向键调整" : "底面投影，拖动切线或用左右键调整截面"}
          axes={[spec.xLabel, spec.yLabel]} ranges={[rangeX, rangeY]} outline={baseOutline}
          point={heightSample ? [pointX, heightSample.y] : undefined}
          segment={slice && !heightSample ? [[cut, slice[0].y], [cut, slice[slice.length - 1].y]] : undefined}
          moveXOnly={!heightSample} onMove={heightSample ? moveBasePoint : ([nextX]) => {
            const fraction = (nextX - rangeX[0]) / (rangeX[1] - rangeX[0]);
            changeSection(Math.min(1, Math.max(0, Math.round(fraction * 100) / 100)));
          }} />
        {heightSample && <p aria-label="竖线端点">P = ({format(pointX)}, {format(heightSample.y)})<br />
          {format(heightSample.lower)} ≤ z ≤ {format(heightSample.upper)}<br />高度 {format(heightSample.upper - heightSample.lower)}</p>}
      </div>
      {sliceOutline && <div>
        <p>固定 x = {format(cut)} 的 yz 截面</p>
        <SpatialLessonDiagram label="yz 截面图" axes={[spec.yLabel, "z"]} ranges={[rangeY, rangeZ]} outline={sliceOutline} />
        {tetrahedronSlice ? <p>0 ≤ z ≤ {format(1 - cut)} − y</p>
          : zBounds && <p><MathText value={`z 下界 ${zBounds[0]} · 上界 ${zBounds[1]}`} /></p>}
      </div>}
    </div>}
    {sectionSegments && sectionSegments.length > 0 && <div className="spatial-diagrams"><div>
      <p>固定 {fixedAxis} = {format(cut)} 的 {sectionCoordinates.join("")} 截面</p>
      <SpatialLessonDiagram label={sectionCoordinates.join("") + " 截面图"} axes={[...sectionCoordinates]}
        ranges={sectionCoordinates.map((axis) => scene[axis]) as [[number, number], [number, number]]} segments={sectionSegments} />
      <p>由三维网格与截面平面相交得到的近似轮廓。</p>
    </div></div>}
    {(scene.layers.length > 0 || !!drawings) && <details className="spatial-settings" open={drawings ? undefined : !lesson}>
      <summary>{drawings ? "显示设置" : "图层与显示设置"}</summary>
      <div className="spatial-inspector">
      {!drawings && <fieldset>
        <legend>图层</legend>
        <div className="spatial-layer-list">
          {scene.layers.map(({ layer, index }) => <label key={layer.id}>
            <input type="checkbox" checked={!hidden.includes(layer.id)} onChange={() =>
              setHidden((previous) => previous.includes(layer.id) ? previous.filter((id) => id !== layer.id) : [...previous, layer.id])} />
            <span className="spatial-swatch" aria-hidden="true" style={{ backgroundColor: layerColor(layer.color, theme, index) }} />
            {layer.label}
          </label>)}
        </div>
      </fieldset>}
      <div className="spatial-tools" role="group" aria-label="图形显示">
        <Button type="button" variant="outline" size="sm" aria-pressed={grid} disabled={empty || !!error} onClick={() => setGrid(!grid)}>
          <Grid2X2 aria-hidden="true" />曲面网格
        </Button>
        <label className="spatial-opacity">曲面不透明度 <output>{Math.round(opacity * 100)}%</output>
          <input aria-label="曲面不透明度" type="range" min={0.1} max={1} step={0.01} value={opacity} onChange={(event) => setOpacity(Number(event.target.value))} />
        </label>
      </div>
      {invalidCount > 0 && <p role="status" className="spatial-note">{invalidCount} 个图层的边界无法绘制。</p>}
      <p className="spatial-note">拖动旋转 · 滚轮、双指或按钮缩放</p>
      </div>
    </details>}
  </section>;
}

function meshRange(values: number[]): [number, number] {
  return [Math.min(...values), Math.max(...values)];
}

function sameDirection(a: Vector, b: Vector) {
  const scale = Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z);
  return scale > 0 && (a.x * b.x + a.y * b.y + a.z * b.z) / scale > 0.99999;
}
