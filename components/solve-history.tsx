"use client";

import { memo, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref, type RefObject } from "react";
import { ArrowLeft, ChevronRight, History, X } from "lucide-react";
import { MathFormula, MathText } from "@/components/math-formula";
import { SolutionStepContent } from "@/components/solution-step-content";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { readSolveHistory, type SolveHistoryEntry } from "@/lib/solve-history";
import { tutorModes } from "@/lib/tutor-navigation";

const timestamp = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });

function HistoryMetadata({ entry }: { entry: SolveHistoryEntry }) {
  return <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
    <span>{entry.solution?.subject ?? ("subject" in entry ? entry.subject : null)}</span>
    {entry.solution
      ? <time dateTime={new Date(entry.savedAt).toISOString()}>{timestamp.format(entry.savedAt)}</time>
      : <span>仅题目</span>}
  </span>;
}

export type SolveHistoryHandle = {
  openEntry(entries: SolveHistoryEntry[], index: number, trigger: HTMLButtonElement): void;
};

// Mounted only after the workspace has restored its browser session.
export const RecentQuestions = memo(function RecentQuestions({ history }: { history: RefObject<SolveHistoryHandle | null> }) {
  const [entries] = useState(readSolveHistory);
  if (!entries.length) return null;
  return <section aria-label="最近答疑" className="mt-8 sm:mt-10">
    <h2 className="mb-2 text-lg font-semibold">最近答疑</h2>
    <ul className="divide-y border-t">
      {entries.slice(0, 3).map((item, index) => <li key={item.question}>
        <button type="button" aria-haspopup="dialog"
          className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3 text-left hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring sm:grid-cols-[minmax(0,1fr)_auto_auto]"
          onClick={(event) => history.current?.openEntry(entries, index, event.currentTarget)}>
          <span className="line-clamp-2 min-w-0 text-sm leading-6 [overflow-wrap:anywhere]"><MathText value={item.question} /></span>
          <HistoryMetadata entry={item} />
          <ChevronRight aria-hidden="true" className="col-start-2 row-span-2 row-start-1 size-4 text-muted-foreground sm:col-start-3 sm:row-span-1" />
        </button>
      </li>)}
    </ul>
  </section>;
});

export function SolveHistory({ ref }: { ref?: Ref<SolveHistoryHandle> }) {
  const [open, setOpen] = useState(false);
  const recentTrigger = useRef<HTMLButtonElement | null>(null);
  const [entries, setEntries] = useState<SolveHistoryEntry[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const lastIndex = useRef<number | null>(null);
  const listButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const scrollArea = useRef<HTMLDivElement>(null);
  const questionHeading = useRef<HTMLHeadingElement>(null);
  const entry = selectedIndex === null ? undefined : entries[selectedIndex];

  useImperativeHandle(ref, () => ({
    openEntry(items, index, trigger) {
      recentTrigger.current = trigger;
      lastIndex.current = index;
      setEntries(items);
      setSelectedIndex(index);
      setOpen(true);
    },
  }), []);

  useLayoutEffect(() => {
    if (selectedIndex !== null) {
      if (scrollArea.current) scrollArea.current.scrollTop = 0;
      questionHeading.current?.focus();
    } else if (lastIndex.current !== null) {
      listButtons.current[lastIndex.current]?.focus();
    }
  }, [selectedIndex]);

  return <Sheet open={open} onOpenChange={(nextOpen) => {
    setOpen(nextOpen);
    if (!nextOpen) return;
    recentTrigger.current = null;
    lastIndex.current = null;
    setSelectedIndex(null);
    setEntries(readSolveHistory());
  }}>
    <SheetTrigger asChild>
      <Button type="button" variant="outline" size="sm" className="min-h-9">
        <History aria-hidden="true" />
        答疑历史
      </Button>
    </SheetTrigger>
    <SheetContent showCloseButton={false} className="w-full gap-0 sm:max-w-xl"
      onOpenAutoFocus={(event) => {
        if (questionHeading.current) {
          event.preventDefault();
          questionHeading.current.focus();
        }
      }}
      onCloseAutoFocus={(event) => {
        if (recentTrigger.current?.isConnected) {
          event.preventDefault();
          recentTrigger.current.focus();
        }
      }}>
      <header className="flex items-center justify-between gap-3 border-b px-5 py-4 sm:px-7">
        <div className="min-w-0">
          <SheetTitle className="text-lg">答疑历史</SheetTitle>
          <SheetDescription className="sr-only">在此浏览当前浏览器保存的题目与解析。</SheetDescription>
        </div>
        <SheetClose asChild>
          <Button type="button" aria-label="关闭答疑历史" size="icon" variant="ghost"><X aria-hidden="true" /></Button>
        </SheetClose>
      </header>
      <div ref={scrollArea} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-7 sm:px-7">
        {entry ? <article className="min-w-0 pt-4 [overflow-wrap:anywhere]">
          <Button type="button" variant="ghost" size="sm" className="-ml-2 mb-4" onClick={() => setSelectedIndex(null)}>
            <ArrowLeft aria-hidden="true" />返回列表
          </Button>
          <section aria-labelledby="history-question-heading" className="space-y-2">
            <h2 id="history-question-heading" ref={questionHeading} tabIndex={-1} className="text-lg font-semibold focus:outline-none">原题</h2>
            <HistoryMetadata entry={entry} />
            <div className="max-w-full overflow-x-auto text-sm leading-7"><MathText value={entry.question} /></div>
          </section>
          {entry.solution ? <>
            <section aria-labelledby="history-steps-heading" className="mt-7 border-t pt-5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 id="history-steps-heading" className="text-lg font-semibold">当时的解析</h2>
                <span className="text-xs text-muted-foreground">{tutorModes.find(({ mode }) => mode === entry.mode)?.label}</span>
              </div>
              <ol className="divide-y">
                {entry.solution.steps.map((step, index) => <li key={`${step.id}:${index}`} className="py-4">
                  <h3 className="text-sm font-semibold">{index + 1}. <MathText value={step.title} /></h3>
                  <SolutionStepContent step={step} mode={entry.mode} rag={entry.solution?.rag} />
                </li>)}
              </ol>
            </section>
            <section className="space-y-2 border-t pt-5" aria-labelledby="history-answer-heading">
              <h2 id="history-answer-heading" className="text-lg font-semibold">最终答案</h2>
              {entry.solution.finalAnswerLatex && <MathFormula value={entry.solution.finalAnswerLatex} />}
              {entry.solution.finalAnswerText && <p className="max-w-full overflow-x-auto text-sm leading-7"><MathText value={entry.solution.finalAnswerText} /></p>}
            </section>
          </> : <p className="mt-5 border-t pt-4 text-sm text-muted-foreground">这道题来自旧记录，当时的解析未保存。</p>}
        </article> : entries.length ? <ul className="divide-y">
          {entries.map((item, index) => <li key={item.question}>
            <button
              type="button"
              ref={(button) => { listButtons.current[index] = button; }}
              className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-4 text-left transition-colors hover:bg-accent/50 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              onClick={() => { lastIndex.current = index; setSelectedIndex(index); }}
            >
              <span className="min-w-0 space-y-1.5">
                <span className="line-clamp-2 text-sm font-medium leading-6 [overflow-wrap:anywhere]"><MathText value={item.question} /></span>
                <HistoryMetadata entry={item} />
              </span>
              <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground" />
            </button>
          </li>)}
        </ul> : <p className="py-6 text-sm leading-6 text-muted-foreground">暂无答疑记录。完成一次解析后，题目和解析会出现在这里。</p>}
      </div>
    </SheetContent>
  </Sheet>;
}
