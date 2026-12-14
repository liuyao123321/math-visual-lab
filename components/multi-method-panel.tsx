"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { MathText } from "@/components/math-formula";
import { SolutionAnswer } from "@/components/solution-answer";
import { SolutionStepContent } from "@/components/solution-step-content";
import { SolutionFeedback, type StepFeedback } from "@/components/step-tutoring-panel";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { callTutor } from "@/lib/tutor-client";
import { normalizeLatex } from "@/lib/formula";
import type { ExplanationMode, LearningContextSummary, MultiMethodResult, SolveResult } from "@/lib/math-schema";

export function MultiMethodPanel({ solution, mode, learningContext, complete, answerFirst, children, footer, primaryFeedback }: {
  solution: SolveResult; mode: ExplanationMode; learningContext?: LearningContextSummary;
  complete: boolean; answerFirst: boolean; children: ReactNode; footer: ReactNode; primaryFeedback: ReactNode;
}) {
  const [selected, setSelected] = useState("first");
  const [alternate, setAlternate] = useState<MultiMethodResult["methods"][number]>();
  const [stepIndex, setStepIndex] = useState(0);
  const [feedback, setFeedback] = useState<Record<string, StepFeedback>>({});
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function generateAlternate() {
    if (request.current || alternate) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    try {
      const originalApproach = solution.steps.map(({ title, explanation, basis }) => `${title}：${basis} ${explanation}`).join("\n").slice(0, 4000);
      const result = await callTutor({ action: "multi-method", sourceQuestion: solution.normalizedQuestion, originalApproach, learningContext }, { signal: controller.signal }) as MultiMethodResult;
      if (!controller.signal.aborted) setAlternate(result.methods[1]);
    } catch (caught) {
      if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "暂时无法生成第二种解法，请重试。");
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  if (!complete) return <>{children}{footer}{primaryFeedback}</>;

  const showAlternateAnswer = alternate && (!answerFirst
    || normalizeLatex(alternate.answerLatex).replace(/\s/g, "") !== normalizeLatex(solution.finalAnswerLatex).replace(/\s/g, ""));

  return <Tabs value={selected} activationMode="manual" onValueChange={(value) => {
    setSelected(value);
    if (value === "second" && !error) void generateAlternate();
  }}>
    <TabsList aria-label="解法" variant="line" className="solve-method-switch mb-3">
      <TabsTrigger value="first" className="px-4">解法一</TabsTrigger>
      <TabsTrigger value="second" className="px-4">解法二</TabsTrigger>
    </TabsList>
    <TabsContent value="first">{children}</TabsContent>
    <TabsContent value="second">
      {alternate ? <div className="space-y-4">
        <h3 className="text-lg font-medium"><MathText value={alternate.name} /></h3>
        {showAlternateAnswer && <SolutionAnswer latex={alternate.answerLatex} title={answerFirst ? "解法二结果" : "最终答案"} />}
        <p className="text-sm leading-7"><MathText value={alternate.idea} /></p>
        <p className="text-sm leading-6 text-muted-foreground">适用条件：<MathText value={alternate.applicability} /></p>
        {alternate.steps.map((step, index) => <article key={step.id} className="lesson-step">
          <div className="flex items-start gap-3"><span className="step-number">{index + 1}</span><h4 className="lesson-step-title min-w-0 text-lg font-medium"><MathText value={step.title} /></h4></div>
          <SolutionStepContent step={step} mode={mode} />
        </article>)}
      </div> : error ? <div className="space-y-3 py-3">
        <p role="alert" className="text-sm text-destructive">{error}</p>
        <Button variant="outline" onClick={() => void generateAlternate()}>重试</Button>
      </div> : <p role="status" className="py-3 text-sm text-muted-foreground">正在生成解法二…</p>}
    </TabsContent>
    {footer}
    {selected === "first" ? primaryFeedback : alternate && <SolutionFeedback key="second" steps={alternate.steps} selectedIndex={stepIndex} onSelectStep={setStepIndex}
      question={solution.normalizedQuestion} mode={mode} learningContext={learningContext} feedback={feedback}
      onChange={(step, value) => setFeedback((previous) => ({ ...previous, [step.id]: value }))} />}
  </Tabs>;
}
