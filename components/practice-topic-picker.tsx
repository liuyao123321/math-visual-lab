import { useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { practiceTextKey, type PracticeTopic } from "@/lib/practice-training";

export function PracticeTopicPicker({ catalog, selected, change }: {
  catalog: PracticeTopic[]; selected: string[]; change: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState("");
  const key = practiceTextKey(query);
  const results = catalog.filter(item => practiceTextKey(item.label).includes(key));
  const groups = [...new Set(catalog.map(item => item.chapter ? item.label : item.group ?? "其他知识点"))];
  function checkbox(item: PracticeTopic) {
    const checked = selected.includes(item.id);
    return <label key={item.id} className="practice-topic">
      <input type="checkbox" checked={checked} onChange={() => change(checked ? selected.filter(id => id !== item.id) : [...selected, item.id])} />
      <span>{item.label}</span><small aria-hidden="true">{item.count} 题</small>
    </label>;
  }
  return <div role="group" aria-label="可选知识点">
    <label className="flex items-center gap-2 border-b py-3">
      <Search size={17} aria-hidden="true" />
      <input type="search" aria-label="搜索知识点" className="min-w-0 flex-1 text-base" placeholder="搜索章节或知识点" value={query} onChange={e => setQuery(e.target.value)} />
      <span className="text-sm text-muted-foreground">已选 {selected.length} 项</span>
    </label>
    {!!selected.length && <div className="flex flex-wrap items-center gap-x-4 border-b text-sm">
      {catalog.filter(item => selected.includes(item.id)).map(checkbox)}
      <button type="button" className="min-h-10 text-muted-foreground underline" onClick={() => change([])}>清空</button>
    </div>}
    <div className="practice-scroll">
      {key ? <>
        <div className="practice-options">{results.filter(item => !selected.includes(item.id)).map(checkbox)}</div>
        {!results.length && <p className="py-6 text-muted-foreground">没有匹配的知识点，请换个关键词。</p>}
        {!!results.length && results.every(item => selected.includes(item.id)) && <p className="py-3 text-muted-foreground">匹配的知识点已选中</p>}
      </> : groups.map(group => {
        const chapter = catalog.find(item => item.chapter && item.label === group);
        const children = catalog.filter(item => !item.chapter && (item.group ?? "其他知识点") === group);
        const open = expanded === group;
        return <section className="practice-chapter" key={group}>
          <div className="flex items-center justify-between gap-2">
            {chapter && !selected.includes(chapter.id) ? checkbox(chapter) : <span className="py-3">{group}{chapter && " · 已选"}</span>}
            {!!children.length && <button type="button" aria-expanded={open} aria-label={group + "的知识点"} onClick={() => setExpanded(open ? "" : group)}>
              {children.length} 个知识点 <ChevronRight size={15} aria-hidden="true" />
            </button>}
          </div>
          {open && <div className="practice-options">{children.filter(item => !selected.includes(item.id)).map(checkbox)}</div>}
        </section>;
      })}
    </div>
  </div>;
}
