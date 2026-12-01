"use client";

import { useId, useRef } from "react";
import { BookOpen, ChartNoAxesCombined, Grid2X2, MoreHorizontal, Sigma, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MathFormula } from "@/components/math-formula";
import { splitMathText } from "@/lib/formula";
import { masteryLabels } from "@/lib/store";
import { mistakeDateLabel, mistakeDifficulty, mistakePalette, mistakeTimestamp } from "@/lib/mistake-view";
import { mistakeSolveHref } from "@/lib/solve-links";
import type { Mastery, MistakeRecord } from "@/lib/math-schema";

export function MistakeCard({ item, onOpen, onDelete, onMastery }: { item: MistakeRecord; onOpen: (id: string, source: HTMLElement | null) => void; onDelete: (id: string, source: HTMLElement | null) => void; onMastery: (id: string, value: Mastery) => void }) {
  const titleId = useId();
  const more = useRef<HTMLButtonElement>(null);
  const openingOverlay = useRef(false);
  const tone = mistakePalette(item.subject);
  const Icon = { forest: Sigma, navy: Grid2X2, plum: ChartNoAxesCombined, paper: BookOpen }[tone];
  const parts = splitMathText(item.question);
  const practiced = mistakeTimestamp(item.lastPracticedAt) !== null;
  const time = (practiced ? item.lastPracticedAt : null) ?? item.createdAt;
  return <article className={`mistake-card mistake-card--${tone}`} data-mistake-id={item.id} aria-labelledby={titleId}>
    <div className="mistake-card-top"><Icon aria-hidden="true" className="size-5 shrink-0" /><span className="mistake-card-difficulty">{mistakeDifficulty(item.difficulty)}</span>
      <DropdownMenu><DropdownMenuTrigger asChild><Button ref={more} type="button" variant="ghost" size="icon" className="mistake-card-more" aria-label="更多操作"><MoreHorizontal aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end" onCloseAutoFocus={(event) => { if (openingOverlay.current) { event.preventDefault(); openingOverlay.current = false; } }}>
        <DropdownMenuItem onSelect={() => { openingOverlay.current = true; onOpen(item.id, more.current); }}>查看详情</DropdownMenuItem>
        <DropdownMenuItem asChild><a href={mistakeSolveHref(item.id)}>再次练习</a></DropdownMenuItem>
        <DropdownMenuSeparator /><DropdownMenuLabel>掌握状态</DropdownMenuLabel><DropdownMenuRadioGroup value={item.mastery} onValueChange={(value) => onMastery(item.id, value as Mastery)}>{Object.entries(masteryLabels).map(([value, label]) => <DropdownMenuRadioItem key={value} value={value}>{label}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup>
        <DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={() => { openingOverlay.current = true; onDelete(item.id, more.current); }}><Trash2 aria-hidden="true" />删除错题</DropdownMenuItem>
      </DropdownMenuContent></DropdownMenu>
    </div>
    <h3 id={titleId} className="mistake-card-question"><a href={mistakeSolveHref(item.id, true)} aria-label={`打开智能答疑：${item.question}`}>
      <span className="mistake-question-preview" aria-hidden="true">
        {parts.map((part, index) => part.kind === "math"
          ? <MathFormula key={index} value={part.value} block={false} />
          : part.value)}
      </span>
    </a></h3>
    <div className="mistake-card-bottom">
      <span className="mistake-card-mastery">{masteryLabels[item.mastery]}</span>
      <span className="mistake-card-date">{mistakeTimestamp(time) === null ? "时间未记录" : <>{practiced ? "练习于" : "收藏于"} <time dateTime={time}>{mistakeDateLabel(time)}</time></>}</span>
    </div>
  </article>;
}
