"use client";

import { ChevronDown, LayoutGrid, List, Search, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { LibraryDocument } from "@/lib/knowledge-library";

export const emptyLibraryFilters = { query: "", subject: "", source: "", year: "", examType: "" };
export type LibraryFilters = typeof emptyLibraryFilters;
type Facet = Exclude<keyof LibraryFilters, "query">;
const labels: Record<keyof LibraryFilters, string> = { query: "搜索", subject: "科目", source: "来源", year: "学年", examType: "考试类型" };
const bookFacets: Facet[] = ["subject", "source"];
const paperFacets: Facet[] = [...bookFacets, "year", "examType"];

function documentFacet(document: LibraryDocument, facet: Facet): string[] {
  switch (facet) {
    case "subject": return document.subject.split(" · ").map((name) =>
      name === "概率论与数理统计" || name === "概率论" ? "概率统计" : name);
    case "source": {
      if (document.personal) return ["本地导入"];
      if (document.sourceUrl) return document.archive ? ["BYR Docs", "PDF 档案"] : ["BYR Docs"];
      return [document.archive ? "PDF 档案" : "内置"];
    }
    case "year": return [document.archive?.academicYear ?? document.title.match(/\d{4}[-—–]\d{4}/)?.[0].replace(/[—–]/, "-") ?? ""];
    case "examType": return [document.archive?.examType ?? document.title.match(/期[中末]/)?.[0] ?? ""];
  }
}

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[—–]/g, "-").replace(/\s+/g, "");
}

export function filterLibraryDocuments(documents: LibraryDocument[], filters: LibraryFilters) {
  const terms = filters.query.trim().split(/\s+/).map(normalize).filter(Boolean);
  return documents.filter((document) => {
    if (!paperFacets.every((facet) => !filters[facet] || documentFacet(document, facet).includes(filters[facet]))) return false;
    if (!terms.length) return true;
    const text = normalize([document.title, document.subject, document.description,
      ...document.nodes.flatMap((node) => node.kind === "question" || node.kind === "pdf-question" ? node.question.topics : []),
      ...paperFacets.flatMap((facet) => documentFacet(document, facet)), ...(document.archive?.files.map(({ name }) => name) ?? []),
    ].join(" "));
    return terms.every((term) => text.includes(term));
  });
}

export function LibraryFilterBar({ kind, documents, count, value, onChange, paperView, onPaperView }: {
  kind: "教材" | "试卷"; documents: LibraryDocument[]; count: number;
  paperView: "list" | "covers"; onPaperView: (next: "list" | "covers") => void;
  value: LibraryFilters; onChange: (filters: LibraryFilters) => void;
}) {
  const facets = kind === "教材" ? bookFacets : paperFacets;
  const conditions = (["query", ...facets] as const).filter((field) => value[field].trim());
  const activeCount = conditions.filter((field) => field !== "query").length;
  return <section aria-label={`${kind}筛选`} className="mb-4 space-y-3">
    <div className="library-tools">
      <label className="relative block"><span className="sr-only">搜索{kind}</span>
        <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground" aria-hidden="true" />
        <Input type="search" className="h-11 pl-9 shadow-none" value={value.query} aria-label={`搜索${kind}`}
          placeholder={kind === "教材" ? "搜索教材名称或科目" : "搜索试卷、学年或知识点"}
          onChange={(event) => onChange({ ...value, query: event.target.value })} />
      </label>
      <Popover>
        <PopoverTrigger asChild><Button type="button" variant="outline" className="h-11 shadow-none"><SlidersHorizontal aria-hidden="true" />过滤{activeCount > 0 && <span className="tabular-nums">{activeCount}</span>}<ChevronDown aria-hidden="true" /></Button></PopoverTrigger>
        <PopoverContent align="end" aria-label={`${kind}过滤条件`} className="grid w-[min(20rem,calc(100vw-2rem))] gap-3">
          {facets.map((field) => {
            const options = [...new Set(documents.flatMap((document) => documentFacet(document, field)).filter(Boolean))];
            if (value[field] && !options.includes(value[field])) options.push(value[field]);
            if (options.length <= 1 && !value[field]) return null;
            return <label className="grid gap-1.5 text-sm" key={field}>{labels[field]}
              <select className="min-h-10 rounded-md border border-input bg-background px-3" value={value[field]}
                onChange={(event) => onChange({ ...value, [field]: event.target.value })}>
                <option value="">全部{labels[field]}</option>
                {options.sort((a, b) => a.localeCompare(b, "zh-CN")).map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            </label>;
          })}
        </PopoverContent>
      </Popover>
      <p role="status" className="text-sm text-muted-foreground">{count === documents.length ? "共 " + count : count + " / " + documents.length} {kind === "教材" ? "本" : "份"}{kind}</p>
      {kind === "试卷" && <div role="group" aria-label="试卷显示方式" className="paper-layout-toggle">
        <button type="button" aria-pressed={paperView === "list"} onClick={() => onPaperView("list")}><List size={16} aria-hidden="true" />列表</button>
        <button type="button" aria-pressed={paperView === "covers"} onClick={() => onPaperView("covers")}><LayoutGrid size={16} aria-hidden="true" />封面</button>
      </div>}
    </div>
    {conditions.length > 0 && <div aria-label="已选过滤条件" className="flex flex-wrap items-center gap-2">
      {conditions.map((field) => <Button key={field} type="button" size="sm" variant="secondary" className="max-w-full shadow-none"
        aria-label={`取消${labels[field]}：${value[field]}`} onClick={() => onChange({ ...value, [field]: "" })}>
        <span className="truncate">{labels[field]}：{value[field]}</span><X aria-hidden="true" />
      </Button>)}
      <Button type="button" size="sm" variant="ghost" onClick={() => onChange(emptyLibraryFilters)}>清除过滤</Button>
    </div>}
  </section>;
}
