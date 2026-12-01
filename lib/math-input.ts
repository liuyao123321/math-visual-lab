import { markedMathAt } from "@/lib/formula";

export function mathEditAt(value: string, start: number, end: number) {
  const span = markedMathAt(value, start, end);
  if (span) {
    return {
      before: value.slice(0, span.start),
      after: value.slice(span.after),
      latex: span.env ? value.slice(span.start, span.after) : span.inner,
    };
  }
  const selected = value.slice(start, end);
  // Leave prose and multi-line selections in the question.
  const useSelection = !!selected.trim() && !/[\u3400-\u9fff\n]/.test(selected) && !/[$]|\\[()[\]]/.test(selected);
  return {
    before: value.slice(0, useSelection ? start : end),
    after: value.slice(end),
    latex: useSelection ? selected : "",
  };
}

export function hasUnfilledMathSlot(value: string) {
  return /\\placeholder(?:\[[^\]]*\])*\{\s*\}/.test(value);
}

export function mathTemplate(template: string) {
  return template.replace("□", "#0").replaceAll("□", "#?");
}
