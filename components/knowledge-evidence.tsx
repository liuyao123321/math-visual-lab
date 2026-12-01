"use client";

import { BookOpen, ExternalLink } from "lucide-react";
import { MathFormula, MathText } from "@/components/math-formula";
import type { SolveResult } from "@/lib/math-schema";
import type { EvidenceCard, RagSnapshot } from "@/lib/rag/schema";
import { evidenceQuestionHref } from "@/lib/solve-links";

const labels = { satisfied: "满足", not_satisfied: "不满足", unknown: "尚未确认", not_applicable: "本处不适用" };
export function KnowledgeCard({ card, showSourceLink = true }: { card: EvidenceCard; showSourceLink?: boolean }) {
  const personal = "kind" in card.source && card.source.kind === "local_pdf" ? card.source : undefined;
  const href = evidenceQuestionHref(card);
  const statement = personal?.ocrDraft ? card.statement : <MathText value={card.statement} />;
  return <div className="mt-3 space-y-2 text-sm leading-6">
    <p>{href ? <a href={href} aria-label={`打开智能答疑：${card.title}`} className="rounded-sm underline decoration-current/35 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-ring">{statement}</a> : statement}</p>
    {card.formulas.map((formula) => <MathFormula key={formula} value={formula} />)}
    {card.conditions.length > 0 && <div><p className="font-medium">适用条件</p><ul className="list-disc space-y-1 pl-5">{card.conditions.map((condition) => <li key={condition.id}><MathText value={condition.text} /></li>)}</ul></div>}
    {!personal && card.pitfalls.map((pitfall) => <p key={pitfall} className="text-amber-800 dark:text-amber-200">提醒：<MathText value={pitfall} /></p>)}
    {showSourceLink && card.source.url && <a href={card.source.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary underline underline-offset-4 dark:text-primary">{card.source.title} · {card.source.section}<ExternalLink className="size-3 shrink-0" /></a>}
  </div>;
}

export function KnowledgeEvidence({ rag, preview = false }: { rag: RagSnapshot; preview?: boolean }) {
  const cards = preview ? rag.cards : rag.cards.filter((card) => rag.usedKnowledgeIds.includes(card.id));
  if (!preview && !cards.length) return null;
  const title = preview ? "知识检索结果" : "课程知识依据";
  return <section aria-label="课程知识依据" className="my-4 rounded-xl border border-primary/25 bg-primary/[0.04] p-4">
    <h3 className="flex items-center gap-2 text-sm font-medium"><BookOpen className="size-4 text-primary" />{title}</h3>
    {!cards.length && <p role="status" className="mt-2 text-sm">{rag.message}</p>}
    {cards.map((card) => {
      const href = evidenceQuestionHref(card);
      return <div key={card.id} className="mt-3 rounded-lg border bg-background/70 px-3 py-2">
        {href && <p className="mb-1 text-sm font-medium"><a href={href} className="text-primary underline underline-offset-4">{card.title}</a></p>}
        <details><summary className="cursor-pointer text-sm font-medium">{href ? "预览题目" : card.title}</summary><KnowledgeCard card={card} /></details>
      </div>;
    })}
  </section>;
}

export function StepKnowledgeEvidence({ step, rag }: { step: SolveResult["steps"][number]; rag?: RagSnapshot }) {
  if (!rag || !step.knowledgeIds?.length) return null;
  const cards = rag.cards.filter((card) => step.knowledgeIds!.includes(card.id));
  if (!cards.length) return null;
  return <details className="mt-3 rounded-lg border border-primary/20 bg-background/70 px-3 py-2 text-sm">
    <summary className="cursor-pointer font-medium text-primary dark:text-primary">查看本步知识依据与条件</summary>
    {cards.map((card) => <div key={card.id} className="mt-3 border-t pt-2"><p className="font-medium">{card.title}</p><KnowledgeCard card={card} />
      {(step.conditionChecks ?? []).filter((check) => check.knowledgeId === card.id).map((check) => <div key={check.conditionId} className="mt-2 rounded-md bg-muted/60 p-2"><p className="text-xs font-medium">{labels[check.status]}：<MathText value={card.conditions.find((condition) => condition.id === check.conditionId)?.text ?? check.conditionId} /></p><p className="mt-1 text-xs leading-5"><MathText value={check.evidence} /></p></div>)}
    </div>)}
  </details>;
}
