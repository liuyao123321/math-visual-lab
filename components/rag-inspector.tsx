"use client";

import { useState, type ReactNode } from "react";
import { BookOpen, Check, ChevronDown, Search } from "lucide-react";
import { KnowledgeCard } from "@/components/knowledge-evidence";
import { MathText } from "@/components/math-formula";
import type { SolveResult } from "@/lib/math-schema";
import type { RagProgress } from "@/lib/rag/progress";
import type { EvidenceCard, KnowledgeGraphLink, RagSnapshot } from "@/lib/rag/schema";

const vectorLabels = {
  ready: "语义检索已执行",
  unavailable: "语义服务或索引不可用",
  index_mismatch: "语义索引版本不匹配",
  not_requested: "未运行语义检索",
};
const relationLabels: Record<KnowledgeGraphLink["relation"], string> = {
  prerequisite: "前置概念", justification: "方法依据", application: "应用", contrast: "概念辨析",
  alternative: "替代方法", shared_topic: "共同主题", same_section: "同节", same_chapter: "同章",
};

function sourceLocation({ source }: EvidenceCard) {
  if (!("kind" in source)) return source.section;
  if (source.kind === "textbook_docx") return `${source.section} · 文档图 ${source.images.join("、")}`;
  const range = source.pageEnd && source.pageEnd !== source.pageNumber ? `–${source.pageEnd}` : "";
  return `${source.section} · PDF 第 ${source.pageNumber}${range} 页`;
}

export function textbookRetrievalStages(snapshot: RagSnapshot) {
  const trace = snapshot.trace;
  const bundled = trace?.bundled;
  const bundledDetail = bundled?.status === "searched"
    ? [
        `关键词召回 ${bundled.keywordHits} 条`,
        bundled.vectorStatus === "ready" ? `语义召回 ${bundled.semanticHits} 条` : vectorLabels[bundled.vectorStatus],
      ].join(" · ")
    : bundled?.status === "outside_scope" ? "题目在内置索引的覆盖范围外" : "所选范围无内置索引卡片";
  const channels: [string, string][] = trace ? [
    ...(bundled?.status !== "no_cards" || !trace.database.cards ? [["内置索引", bundledDetail] as [string, string]] : []),
    ["数据库教材", trace.database.cards ? `扫描 ${trace.database.cards} 张卡片 · 关键词召回 ${trace.database.keywordHits} 条` : "当前范围无可参与检索的数据库卡片"],
  ] : [[
    "资料检索",
    ({ text: "关键词检索", hybrid: "混合检索", vector: "语义检索", none: "未匹配资料" })[snapshot.retrievalMode],
  ]];
  const graphCount = snapshot.graphLinks?.length ?? 0;
  if (trace?.graphRequested || graphCount) channels.push(["关联知识", graphCount ? `补充 ${graphCount} 条关联资料` : "未补充关联资料"]);
  return channels;
}

export function RetrievalPath({ stages, children }: { stages: [string, string][]; children?: ReactNode }) {
  return <section className="min-w-0" aria-label="检索步骤">
    <h3 className="mb-3 text-sm font-semibold">检索路径</h3>
    {stages.length ? <ol aria-label="检索流程" className="space-y-4 border-s border-border ps-4">
      {stages.map(([label, detail]) => <li key={label} className="relative">
        <span aria-hidden="true" className="absolute top-1.5 -start-[1.3rem] size-2 rounded-full bg-primary ring-4 ring-background" />
        <p className="text-sm font-medium">{label}</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{detail}</p>
      </li>)}
    </ol> : children}
  </section>;
}

export function RetrievalDetails({ status, query, queryLabel = "实际检索题目", children }: {
  status: string;
  query?: string;
  queryLabel?: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ScopeIcon = query ? BookOpen : Search;

  return <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="@container group/rag mb-5 rounded-xl border bg-background">
    <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 rounded-xl px-3 py-2.5 text-sm hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
      <ScopeIcon aria-hidden="true" className="size-4 shrink-0 text-primary" />
      <span className="font-medium"><span className="group-open/rag:hidden">查看检索过程</span><span className="hidden group-open/rag:inline">收起检索过程</span></span>
      <span aria-live="polite" className="ms-auto text-xs tabular-nums text-muted-foreground">{status}</span>
      <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground motion-safe:transition-transform group-open/rag:rotate-180" />
    </summary>
    {open && <div className="border-t px-3 py-4 sm:px-4">
      <h2 className="text-base font-semibold">知识库检索详情</h2>
      {query ? <div className="mt-3 rounded-lg bg-muted/55 px-3 py-2 text-sm leading-6">
        <p className="mb-1 text-xs font-medium text-muted-foreground">{queryLabel}</p>
        <p className="break-words"><MathText value={query} /></p>
      </div> : <p className="mt-2 text-sm text-muted-foreground">题目核对完成后，才会开始知识库检索。</p>}
      {children}
    </div>}
  </details>;
}

export function RetrievedTextbooks({ snapshot, renderCitation }: {
  snapshot: RagSnapshot;
  renderCitation?: (card: EvidenceCard) => ReactNode;
}) {
  const { cards } = snapshot;
  return <section className="min-w-0" aria-label="候选资料">
    <h3 className="text-sm font-semibold">候选资料 <span className="ms-1 text-xs font-normal text-muted-foreground">{cards.length} 条</span></h3>
    {cards.length ? <ul className="mt-2 divide-y border-y">{cards.map((card, index) => {
      const relation = snapshot.graphLinks?.find((link) => link.cardId === card.id);
      const anchor = relation && cards.find((candidate) => candidate.id === relation.anchorId);
      return <li key={card.id} className="min-w-0 py-3">
        <details className="group/source">
          <summary className="flex cursor-pointer list-none items-start gap-2 rounded-sm focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <span className="mt-0.5 text-xs tabular-nums text-muted-foreground">{index + 1}</span>
            <span className="min-w-0 flex-1 break-words text-sm font-medium">{card.title}</span>
            <ChevronDown aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground motion-safe:transition-transform group-open/source:rotate-180" />
          </summary>
          <KnowledgeCard card={card} />
        </details>
        <p className="mt-1 break-words text-xs leading-5 text-muted-foreground">{card.source.title} · {sourceLocation(card)}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-5 text-muted-foreground">
          <span>{anchor && relation ? `${relationLabels[relation.relation]} · ${anchor.title}` : "直接命中"}</span>
          {renderCitation?.(card)}
        </p>
      </li>;
    })}</ul> : <p className="mt-2 text-sm leading-6 text-muted-foreground">{snapshot.message}</p>}
  </section>;
}

export function RagInspector({ progress, loading, failed, solution }: {
  progress: RagProgress | null;
  loading: boolean;
  failed: boolean;
  solution?: SolveResult;
}) {
  const snapshot = solution?.rag ?? (progress?.type === "retrieved" ? progress.snapshot : undefined);
  const query = snapshot?.trace?.query ?? (progress?.type === "searching" ? progress.query : solution?.normalizedQuestion);
  const used = snapshot?.usedKnowledgeIds ?? [];
  const stages = snapshot ? textbookRetrievalStages(snapshot) : [];
  if (snapshot?.trace?.personalExcerpts) stages.push(["个人教材", `${snapshot.trace.personalExcerpts} 条已授权摘录参与匹配`]);
  if (snapshot) stages.push(["引用核对", loading ? "解析生成中，等待引用核对" : failed ? "解析未完成" : `本次解析引用 ${used.length} 条`]);
  const status = snapshot ? `${snapshot.cards.length} 条候选 · ${loading ? "待解析引用" : failed ? "解析未完成" : `已引用 ${used.length} 条`}`
    : failed ? "检索未完成" : progress ? "正在检索" : "等待题目核对";

  return <RetrievalDetails status={status} query={query}>
    {snapshot && <p className="mt-3 text-xs leading-5 text-muted-foreground tabular-nums">
      {snapshot.textbookIds?.length ? `已选 ${snapshot.textbookIds.length} 本教材` : "全部可用教材"} · 检索耗时 {snapshot.retrievalMs} ms
    </p>}
    {(progress || snapshot) && <div className="mt-5 grid gap-6 @min-[40rem]:grid-cols-[minmax(11rem,2fr)_minmax(0,3fr)]">
      <RetrievalPath stages={stages}><p className="text-sm leading-6 text-muted-foreground">
        {failed ? "检索未返回结果。" : "正在检索教材资料。候选资料返回后会显示在这里。"}
      </p></RetrievalPath>
      {snapshot && <RetrievedTextbooks snapshot={snapshot} renderCitation={(card) => {
        if (!used.includes(card.id)) return <span>{loading ? "待核对引用" : failed ? "暂无引用结果" : "未引用"}</span>;
        const citedBy = solution?.steps.flatMap((step, position) => step.knowledgeIds?.includes(card.id) ? [position + 1] : []) ?? [];
        return <span className="inline-flex items-center gap-1 font-medium text-primary"><Check aria-hidden="true" className="size-3" />{citedBy.length ? `第 ${citedBy.join("、")} 步引用` : "已引用"}</span>;
      }} />}
    </div>}
  </RetrievalDetails>;
}
