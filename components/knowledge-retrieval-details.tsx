import { RetrievalDetails, RetrievalPath, RetrievedTextbooks, textbookRetrievalStages } from "@/components/rag-inspector";
import type { searchPaperQuestions } from "@/lib/knowledge-library";
import type { RagSnapshot } from "@/lib/rag/schema";

const scopeLabels = { all: "教材和试卷", books: "只查教材", papers: "只查试卷" };
export type KnowledgeSearchScope = keyof typeof scopeLabels;

export function KnowledgeRetrievalDetails({ query, scope, result, papers, local, localOnly, busy, error }: {
  query: string;
  scope: KnowledgeSearchScope;
  result: RagSnapshot | null;
  papers: ReturnType<typeof searchPaperQuestions> | null;
  local: { books: number; excerpts: number } | null;
  localOnly: boolean;
  busy: boolean;
  error: string;
}) {
  const publicResult = scope !== "papers" && !localOnly && !error ? result : null;
  const stages: [string, string][] = publicResult ? textbookRetrievalStages(publicResult) : [];
  const summary: string[] = [];

  if (scope !== "papers") {
    if (!localOnly && !publicResult) stages.push(["公共教材", busy ? "正在检索" : "本次检索未返回数据"]);
    if (local && (local.books || localOnly)) stages.push(["个人教材", `扫描 ${local.books} 本教材 · 召回 ${local.excerpts} 条摘录`]);
    summary.push(busy ? "正在检索教材" : result ? `教材 ${result.cards.length} 条` : "教材检索未完成");
  }
  if (papers) {
    stages.push(
      ["试卷索引", `扫描 ${papers.paperCount} 份试卷 · ${papers.questionCount} 道题`],
      ["试卷关键词检索（BM25）", `命中 ${papers.keywordHits} 道题 · 展示 ${papers.matches.length} 道 · 耗时 ${papers.elapsedMs} ms`],
    );
    summary.push(`试卷 ${papers.matches.length} 道题`);
  }

  return <RetrievalDetails status={summary.join(" · ")} query={query} queryLabel="实际检索内容">
    <p className="mt-3 text-xs leading-5 text-muted-foreground tabular-nums">
      检索范围 · {scopeLabels[scope]}{publicResult && ` · 公共教材检索耗时 ${publicResult.retrievalMs} ms`}
    </p>
    <div className="mt-5 grid gap-6 @min-[40rem]:grid-cols-[minmax(11rem,2fr)_minmax(0,3fr)]">
      <RetrievalPath stages={stages} />
      {(result || papers?.matches.length) ? <div className="min-w-0 space-y-5">
        {result && <RetrievedTextbooks snapshot={result} />}
        {!!papers?.matches.length && <section aria-label="试卷命中明细">
          <h3 className="text-sm font-semibold">试卷命中明细</h3>
          <ol className="mt-2 divide-y border-y">
            {papers.matches.map(({ id, document, node, score }, index) => {
              const pages = node.kind === "question" ? node.question.sourcePages : node.question.pages;
              return <li key={id} className="flex items-start gap-2 py-3">
                <span aria-hidden="true" className="mt-0.5 text-xs tabular-nums text-muted-foreground">{index + 1}</span>
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium">{document.title} · {node.title}</p>
                  <p className="mt-1 break-words text-xs leading-5 text-muted-foreground tabular-nums">
                    {node.group} · BM25 得分 {score.toFixed(2)}{pages?.length ? ` · PDF 第 ${pages.join("、")} 页` : ""}
                  </p>
                </div>
              </li>;
            })}
          </ol>
        </section>}
      </div> : null}
    </div>
  </RetrievalDetails>;
}
