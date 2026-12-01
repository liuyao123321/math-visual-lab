"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { practiceTextKey, type PracticeTopic } from "@/lib/practice-training";

export function PracticeTopicPicker({ catalog, selected, onChange }: {
  catalog: PracticeTopic[];
  selected: string[];
  onChange: (selected: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const query = practiceTextKey(search);
  const visible = catalog.filter(({ chapter, id, label }) => query
    ? practiceTextKey(label).includes(query)
    : chapter || selected.includes(id));
  const [showAll, setShowAll] = useState(false);
  const items = !query && showAll ? catalog : visible;

  return <div className="space-y-3">
    <label className="block text-sm font-medium" htmlFor="practice-topic-search">搜索知识点</label>
    <div className="relative">
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input id="practice-topic-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)}
        placeholder="例如：全微分" className="min-h-10 w-full rounded-lg border bg-background py-2 pl-9 pr-3 text-sm focus-visible:outline-2 focus-visible:outline-ring" />
    </div>
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground" aria-live="polite">已选 {selected.length} 项</span>
      {selected.length > 0 && <button type="button" onClick={() => onChange([])} className="min-h-8 px-1 text-primary underline underline-offset-4">清空</button>}
    </div>
    {items.length > 0 ? (
      <div role="group" aria-label="可选知识点" className="max-h-64 divide-y overflow-y-auto rounded-lg border bg-background">
        {items.map(({ id, label, count }) => (
          <label key={id} className="flex min-h-10 cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-muted/50">
            <input type="checkbox" checked={selected.includes(id)} className="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              onChange={(event) => onChange(event.target.checked ? [...selected, id] : selected.filter((topic) => topic !== id))} />
            <span className="min-w-0 flex-1 break-words">{label}</span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground" aria-hidden="true">{count} 题</span>
          </label>
        ))}
      </div>
    ) : <p className="text-sm text-muted-foreground" role="status">题库里没有这个知识点，试试其他关键词。</p>}
    {!query && catalog.length > visible.length && <button type="button" className="min-h-8 text-sm text-primary underline underline-offset-4"
      onClick={() => setShowAll(!showAll)}>{showAll ? "收起细分知识点" : "查看全部知识点"}</button>}
  </div>;
}
