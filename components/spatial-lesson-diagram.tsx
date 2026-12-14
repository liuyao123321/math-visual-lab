import type { KeyboardEvent, PointerEvent } from "react";

type Point = [number, number];
const width = 220;
const height = 145;
const pad = 23;
const directions: Record<string, Point | undefined> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1],
};

export function SpatialLessonDiagram({ label, axes, ranges, outline = [], segments, markers, point, segment, onMove, moveXOnly = false }: {
  label: string;
  axes: [string, string];
  ranges: [Point, Point];
  outline?: Point[];
  segments?: [Point, Point][];
  markers?: Point[];
  point?: Point;
  segment?: [Point, Point];
  onMove?: (point: Point) => void;
  moveXOnly?: boolean;
}) {
  const [x, y] = ranges;
  const dx = x[1] - x[0], dy = y[1] - y[0];
  const scale = Math.min((width - 2 * pad) / (dx || 1), (height - 2 * pad) / (dy || 1));
  const cx = (x[0] + x[1]) / 2, cy = (y[0] + y[1]) / 2;
  const px = (value: number) => width / 2 + (value - cx) * scale;
  const py = (value: number) => height / 2 - (value - cy) * scale;
  const axisX = px(Math.min(x[1], Math.max(x[0], 0)));
  const axisY = py(Math.min(y[1], Math.max(y[0], 0)));
  const points = (pairs: Point[]) => pairs.map(([a, b]) => `${px(a)},${py(b)}`).join(" ");
  const cursor = point ?? segment?.[0];

  function movePointer(event: PointerEvent<SVGSVGElement>) {
    if (!onMove) return;
    const svg = event.currentTarget;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    onMove([cx + (local.x - width / 2) / scale, cy - (local.y - height / 2) / scale]);
  }

  function moveWithKeys(event: KeyboardEvent<SVGSVGElement>) {
    if (!onMove || !cursor) return;
    const delta = directions[event.key];
    if (!delta || (moveXOnly && delta[1])) return;
    event.preventDefault();
    onMove([cursor[0] + delta[0] * dx / 40, cursor[1] + delta[1] * dy / 40]);
  }

  return <svg viewBox={`0 0 ${width} ${height}`} className="spatial-lesson-diagram"
    data-draggable={onMove ? "true" : undefined} role={onMove ? "group" : "img"} aria-label={label}
    tabIndex={onMove ? 0 : undefined} onKeyDown={onMove ? moveWithKeys : undefined}
    onPointerDown={onMove ? (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      movePointer(event);
    } : undefined}
    onPointerMove={onMove ? (event) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) movePointer(event);
    } : undefined}>
    <path className="spatial-diagram-axes" d={`M ${axisX} ${py(y[1])} V ${py(y[0])} M ${px(x[0])} ${axisY} H ${px(x[1])}`} />
    <text x={px(x[1]) + 7} y={axisY + 4}>{axes[0]}</text>
    <text x={axisX - 12} y={py(y[1]) - 4}>{axes[1]}</text>
    {outline.length > 0 && <polygon className="spatial-diagram-region" points={points(outline)} />}
    {segments?.length ? <path className="spatial-diagram-cursor" d={segments.map(([a, b]) => "M " + points([a]) + " L " + points([b])).join(" ")} /> : null}
    {markers?.map(([x, y], index) => <circle key={index} className="spatial-diagram-handle" cx={px(x)} cy={py(y)} r={3} />)}
    {segment && <polyline className="spatial-diagram-cursor" points={points(segment)} />}
    {cursor && <circle className="spatial-diagram-handle" cx={px(cursor[0])} cy={py(cursor[1])} r={6} />}
  </svg>;
}
