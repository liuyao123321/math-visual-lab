"use client";

/* eslint-disable @next/next/no-img-element -- The image is a local preview. */

import { useRef, useState, type PointerEvent } from "react";
import { Crop } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cropQuestionPhoto, photoSelection, type PhotoPoint, type PhotoSelection } from "@/lib/question-photo";

const fullImage: PhotoSelection = { left: 0, top: 0, right: 1, bottom: 1 };
const edges = { left: "左边界", top: "上边界", right: "右边界", bottom: "下边界" } as const;

export function QuestionPhotoCrop({ src, initial, disabled, onApply }: {
  src: string;
  initial?: PhotoSelection;
  disabled: boolean;
  onApply: (image: { dataUrl: string; size: number }, selection: PhotoSelection) => void;
}) {
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState(initial ?? fullImage);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const drag = useRef<{ pointer: number; start: PhotoPoint; previous: PhotoSelection } | null>(null);
  const valid = selection.right - selection.left >= 0.005 && selection.bottom - selection.top >= 0.005;

  function point(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
  }

  function finish(event: PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    drag.current = null;
    const end = point(event);
    const moved = Math.abs(end.x - active.start.x) >= 0.005 && Math.abs(end.y - active.start.y) >= 0.005;
    setSelection(cancelled || !moved ? active.previous : photoSelection(active.start, end));
  }

  async function apply() {
    if (busy || !valid) return;
    setBusy(true);
    setError("");
    try {
      onApply(await cropQuestionPhoto(src, selection), selection);
      setOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法应用框选，请重试。");
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open={open} onOpenChange={(next) => {
    if (busy) return;
    if (next) { setSelection(initial ?? fullImage); setError(""); }
    setOpen(next);
  }}>
    <DialogTrigger asChild><Button type="button" size="sm" variant="outline" disabled={disabled}><Crop />框选题目</Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] min-w-0 overflow-y-auto p-4 sm:max-w-3xl sm:p-6" showCloseButton={false}>
      <div className="space-y-2">
        <DialogTitle>框选题目范围</DialogTitle>
        <DialogDescription>用手指或鼠标从一个角拖到对角。识别时仅发送框内内容，请保留完整题干与必要图示。</DialogDescription>
      </div>
      <div className="flex min-w-0 justify-center rounded-lg bg-muted">
        <div className="relative max-w-full touch-none cursor-crosshair select-none overflow-hidden"
          onPointerDown={(event) => {
            if (busy || drag.current || event.button !== 0) return;
            const start = point(event);
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { pointer: event.pointerId, start, previous: selection };
            setSelection(photoSelection(start, start));
            setError("");
          }}
          onPointerMove={(event) => {
            const active = drag.current;
            if (active?.pointer === event.pointerId) setSelection(photoSelection(active.start, point(event)));
          }}
          onPointerUp={(event) => finish(event, false)}
          onPointerCancel={(event) => finish(event, true)}
          onLostPointerCapture={(event) => finish(event, true)}>
          <img src={src} alt="用于框选的原图" draggable={false} className="pointer-events-none block max-h-[48dvh] max-w-full" />
          <div aria-hidden="true" className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_100vmax_rgba(0,0,0,0.55)]"
            style={{ left: selection.left * 100 + "%", top: selection.top * 100 + "%", width: Math.max(0, selection.right - selection.left) * 100 + "%", height: Math.max(0, selection.bottom - selection.top) * 100 + "%" }} />
        </div>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">精确调整边界</summary>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {(Object.keys(edges) as Array<keyof PhotoSelection>).map((edge) => <label key={edge} className="grid gap-1">
            {edges[edge]} {Math.round(selection[edge] * 100)}%
            <input type="range" aria-label={edges[edge]} min="0" max="100" value={Math.round(selection[edge] * 100)} disabled={busy}
              onChange={(event) => setSelection({ ...selection, [edge]: Number(event.target.value) / 100 })} />
          </label>)}
        </div>
      </details>
      {!valid && <p role="status" className="text-sm text-muted-foreground">请框选有宽度和高度的区域。</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={() => setSelection(fullImage)}>重置范围</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>取消</Button>
        <Button type="button" disabled={busy || !valid} onClick={apply}>{busy ? "正在裁剪…" : "应用框选"}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
