"use client";

import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Keyboard, Type } from "lucide-react";
import type { MathfieldElement } from "mathlive";
import { MathFormula, MathText } from "@/components/math-formula";
import { MathInputPreview } from "@/components/math-input-preview";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { hasUnfilledMathSlot, mathEditAt, mathTemplate } from "@/lib/math-input";
import "mathlive/fonts.css";
import "./math-question-input.css";

const groups = [
  { label: "常用", keys: [
    ["加号", "+"], ["减号", "-"], ["乘号", "\\times"], ["除号", "\\div"], ["等于", "="],
    ["不等于", "\\ne"], ["小于等于", "\\le"], ["大于等于", "\\ge"],
    ["正负号", "\\pm"], ["圆周率", "\\pi"], ["无穷大", "\\infty"],
  ] },
  { label: "代数", keys: [
    ["分式", "\\frac{□}{□}"], ["平方根", "\\sqrt{□}"], ["任意次根", "\\sqrt[□]{□}"],
    ["乘方", "{□}^{□}"], ["下标", "{□}_{□}"], ["绝对值", "\\left|□\\right|"],
    ["自然对数", "\\ln\\left(□\\right)"], ["对数", "\\log_{□}\\left(□\\right)"],
  ] },
  { label: "微积分", keys: [
    ["极限", "\\lim_{□\\to □} □"], ["不定积分", "\\int □\\,\\mathrm{d}□"],
    ["定积分", "\\int_{□}^{□} □\\,\\mathrm{d}□"],
    ["二重积分", "\\iint_{□} □\\,\\mathrm{d}x\\,\\mathrm{d}y", "\\iint_{□}"],
    ["三重积分", "\\iiint_{□} □\\,\\mathrm{d}x\\,\\mathrm{d}y\\,\\mathrm{d}z", "\\iiint_{□}"],
    ["二重积分（累次）", "\\int_{□}^{□}\\int_{□}^{□} □\\,\\mathrm{d}□\\,\\mathrm{d}□", "\\int_{□}^{□}\\int_{□}^{□}"],
    ["三重积分（累次）", "\\int_{□}^{□}\\int_{□}^{□}\\int_{□}^{□} □\\,\\mathrm{d}□\\,\\mathrm{d}□\\,\\mathrm{d}□", "\\int_{□}^{□}\\int_{□}^{□}\\int_{□}^{□}"],
    ["第二型曲线积分（平面）", "\\int_{□} \\left(□\\,\\mathrm{d}x + □\\,\\mathrm{d}y\\right)", "\\int_{□} (\\mathrm{d}x,\\mathrm{d}y)"],
    ["第二型曲线积分（空间）", "\\int_{□} \\left(□\\,\\mathrm{d}x + □\\,\\mathrm{d}y + □\\,\\mathrm{d}z\\right)", "\\int_{□} (\\mathrm{d}x,\\mathrm{d}y,\\mathrm{d}z)"],
    ["第二型曲面积分", "\\iint_{□} \\left(□\\,\\mathrm{d}y\\,\\mathrm{d}z + □\\,\\mathrm{d}z\\,\\mathrm{d}x + □\\,\\mathrm{d}x\\,\\mathrm{d}y\\right)", "\\iint_{□}\\,\\mathrm{d}y\\,\\mathrm{d}z"],
    ["导数", "\\frac{\\mathrm{d}}{\\mathrm{d}□}□"], ["偏导数", "\\frac{\\partial □}{\\partial □}"],
    ["求和", "\\sum_{□}^{□} □"], ["连乘", "\\prod_{□}^{□} □"],
  ] },
  { label: "矩阵", keys: [
    ["二阶矩阵", "\\begin{pmatrix}□ & □ \\\\ □ & □\\end{pmatrix}"],
    ["三阶矩阵", "\\begin{pmatrix}□ & □ & □ \\\\ □ & □ & □ \\\\ □ & □ & □\\end{pmatrix}"],
    ["四阶矩阵", "\\begin{pmatrix}□ & □ & □ & □ \\\\ □ & □ & □ & □ \\\\ □ & □ & □ & □ \\\\ □ & □ & □ & □\\end{pmatrix}"],
    ["二阶行列式", "\\begin{vmatrix}□ & □ \\\\ □ & □\\end{vmatrix}"],
    ["列向量", "\\begin{pmatrix}□ \\\\ □\\end{pmatrix}"], ["向量", "\\vec{□}"],
  ] },
  { label: "三角", keys: [
    ["正弦", "\\sin\\left(□\\right)"], ["余弦", "\\cos\\left(□\\right)"],
    ["正切", "\\tan\\left(□\\right)"], ["余切", "\\cot\\left(□\\right)"],
    ["正割", "\\sec\\left(□\\right)"], ["余割", "\\csc\\left(□\\right)"],
    ["反正弦", "\\arcsin\\left(□\\right)"], ["反余弦", "\\arccos\\left(□\\right)"],
    ["反正切", "\\arctan\\left(□\\right)"], ["度数", "{□}^{\\circ}"],
  ] },
  { label: "希腊字母", keys: [
    ["α", "\\alpha"], ["β", "\\beta"], ["γ", "\\gamma"], ["δ", "\\delta"],
    ["Δ", "\\Delta"], ["θ", "\\theta"], ["λ", "\\lambda"], ["μ", "\\mu"],
    ["σ", "\\sigma"], ["φ", "\\phi"], ["ω", "\\omega"], ["Ω", "\\Omega"],
  ] },
] as const;

type Props = Omit<ComponentProps<"textarea">, "value" | "onChange" | "onKeyDown"> & {
  value: string;
  onValueChange: (value: string) => void;
  onSubmitShortcut: () => void;
  inputActions?: ReactNode;
};

export function MathQuestionInput({ value, onValueChange, disabled, maxLength, onSubmitShortcut, inputActions, ...props }: Props) {
  const editor = useRef<HTMLTextAreaElement>(null);
  const field = useRef<MathfieldElement>(null);
  const [lastValue, setLastValue] = useState(value);
  const [edit, setEdit] = useState<(ReturnType<typeof mathEditAt> & { select: boolean }) | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [category, setCategory] = useState(0);
  const [limitReached, setLimitReached] = useState(false);
  const visual = !!edit && lastValue === value;
  const group = groups[category];

  useLayoutEffect(() => {
    if (!visual || !edit || status !== "ready" || !field.current) return;
    const input = field.current;
    input.setValue(edit.latex, { silenceNotifications: true });
    input.position = input.lastOffset;
    input.focus();
    if (window.matchMedia?.("(max-width: 639px) and (max-height: 740px)").matches) {
      input.scrollIntoView?.({ block: "start" });
    }
    if (edit.select && edit.latex) input.executeCommand("selectAll");
  }, [edit, status, visual]);

  async function openMath() {
    const input = editor.current;
    if (!input || disabled) return;
    setLastValue(value);
    const { selectionStart, selectionEnd } = input;
    setEdit({ ...mathEditAt(value, selectionStart, selectionEnd), select: selectionStart !== selectionEnd });
    setLimitReached(false);
    if (status === "ready") return;
    setStatus("loading");
    try {
      const { MathfieldElement: Field } = await import("mathlive");
      Field.fontsDirectory = null;
      Field.soundsDirectory = null;
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }

  function openText() {
    if (!visual || !edit) return;
    const formulaEnd = value.length - edit.after.length;
    const caret = value.slice(formulaEnd - 2, formulaEnd) === "\\)" ? formulaEnd - 2 : formulaEnd;
    setEdit(null);
    setLimitReached(false);
    requestAnimationFrame(() => {
      editor.current?.focus({ preventScroll: true });
      editor.current?.setSelectionRange(caret, caret);
    });
  }

  function syncFormula(input: MathfieldElement) {
    if (!edit || !visual) return;
    const latex = input.value;
    const next = edit.before + (latex ? "\\(" + latex + "\\)" : "") + edit.after;
    if (maxLength !== undefined && next.length > maxLength) {
      setLimitReached(true);
      const previous = value.slice(edit.before.length, value.length - edit.after.length);
      input.setValue(previous.startsWith("\\(") ? previous.slice(2, -2) : edit.latex, { silenceNotifications: true });
      return;
    }
    setLimitReached(false);
    if (next === value) return;
    setLastValue(next);
    onValueChange(next);
  }

  return <div className="min-w-0 space-y-2" onKeyDown={(event) => {
    if (event.nativeEvent.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      onSubmitShortcut();
    }
  }}>
    <Textarea {...props} ref={editor} hidden={visual} value={value} disabled={disabled} maxLength={maxLength}
      className={visual ? "hidden" : props.className}
      onChange={(event) => {
        setLimitReached(false);
        onValueChange(event.target.value);
      }} />
    {visual && edit && <div className="question-math-editor min-w-0 rounded-xl border border-input bg-background p-3 focus-within:ring-2 focus-within:ring-ring">
      {edit.before.trim() && <div className="mb-1 min-w-0 break-words text-sm"><MathText value={edit.before} /></div>}
      {status === "ready" ? <math-field
        ref={field}
        aria-label="数学公式"
        math-virtual-keyboard-policy="manual"
        popover-policy="off"
        read-only={disabled ? "" : undefined}
        className="question-math-field"
        onInput={(event) => syncFormula(event.currentTarget)}
      /> : <p role="status" className="py-3 text-sm text-muted-foreground">
        {status === "error" ? "公式编辑器加载失败，可切回自然语言继续输入。" : "正在加载公式编辑器…"}
      </p>}
      {edit.after.trim() && <div className="mt-1 min-w-0 break-words text-sm"><MathText value={edit.after} /></div>}
    </div>}
    <div className="question-input-tools flex flex-wrap items-center gap-1" role="group" aria-label="题目输入方式">
      <Button type="button" variant={visual ? "ghost" : "secondary"} size="sm" className="min-h-9"
        aria-pressed={!visual} disabled={disabled} onClick={openText}>
        <Type aria-hidden="true" /> 自然语言
      </Button>
      <Button type="button" variant={visual ? "secondary" : "ghost"} size="sm" className="min-h-9"
        aria-pressed={visual} disabled={disabled} onClick={() => { if (!visual || status === "error") void openMath(); }}>
        <Keyboard aria-hidden="true" /> 数学输入
      </Button>
      {inputActions}
    </div>
    {limitReached && <p role="status" className="text-xs text-muted-foreground">题目最多 {maxLength} 字，请缩短题目后再插入。</p>}
    {hasUnfilledMathSlot(value) && <p role="status" className="text-xs text-muted-foreground">公式还有空格待填，填完后再开始解析。</p>}
    {visual && status === "ready" && <div className="question-symbols space-y-3 rounded-xl border bg-muted/40 p-3">
        <div className="flex flex-wrap gap-1 border-b pb-2" role="group" aria-label="数学符号分类">
          {groups.map(({ label }, index) => <Button type="button" key={label} size="sm" className="min-h-9 px-2"
            variant={index === category ? "default" : "ghost"} disabled={disabled} aria-pressed={index === category}
            onClick={() => setCategory(index)}>{label}</Button>)}
        </div>
        <div className="question-symbol-keys flex flex-wrap gap-2" role="group" aria-label={group.label + "符号"}>
          {group.keys.map(([label, template, face]) => <Button type="button" key={label} variant="outline" disabled={disabled}
            aria-label={label} title={label} className="h-auto min-h-11 min-w-11 max-w-full px-2 py-2"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              field.current?.focus();
              field.current?.insert(mathTemplate(template), { format: "latex", selectionMode: "placeholder" });
            }}>
            <span aria-hidden="true" className="math-symbol-key flex flex-col items-center gap-1">
              <MathFormula block={false} value={(face ?? template).replaceAll("□", "\\square ")} />
              {face && <span className="text-xs">{label}</span>}
            </span>
          </Button>)}
        </div>
        <p className="text-xs leading-5 text-muted-foreground">点击方框直接填写，也可以按 Tab 跳到下一处。</p>
    </div>}
    {!visual && <MathInputPreview value={value} />}
  </div>;
}
