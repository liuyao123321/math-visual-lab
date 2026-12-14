import { ArrowLeft, ArrowRight, Search } from "lucide-react";
import { TextbookGraphView } from "@/components/textbook-graph-view";
import { Button } from "@/components/ui/button";
import { listServerBooks } from "@server-textbook-store";
import { recommendTextbookGraphStarts, searchTextbookGraph, textbookGraphSearchSchema } from "@/lib/textbook-graph";
import { textbookCardId, textbookGraphHref } from "@/lib/textbook-links";
import { serverTextbookId } from "@/lib/rag/schema";
import "@/components/textbook-graph-view.css";

export const metadata = { title: "教材知识图谱｜知数实验室" };
export const dynamic = "force-dynamic";

type GraphParams = { focus?: string | string[]; q?: string | string[]; textbookId?: string | string[] };

async function GraphIndex({ params }: { params: GraphParams }) {
  const query = typeof params.q === "string" ? params.q.trim() : "";
  const textbookId = typeof params.textbookId === "string" && serverTextbookId.test(params.textbookId)
    ? params.textbookId : undefined;
  const search = textbookGraphSearchSchema.safeParse({ query, textbookId });
  const [books, results, recommendations] = await Promise.allSettled([
    listServerBooks(),
    search.success ? searchTextbookGraph(search.data) : undefined,
    query ? undefined : recommendTextbookGraphStarts(textbookId),
  ]);
  const nodes = results.status === "fulfilled" ? results.value : null;
  const starts = recommendations.status === "fulfilled" ? recommendations.value : null;
  return <main className="textbook-graph-page textbook-graph-index">
    <nav className="textbook-graph-actions" aria-label="图谱导航">
      <a className="textbook-graph-back" href="/knowledge"><ArrowLeft size={16} aria-hidden="true" />返回数学知识库</a>
      <a className="textbook-graph-back" href="/knowledge/concepts">查找概念<ArrowRight size={14} aria-hidden="true" /></a>
    </nav>
    <header className="textbook-graph-heading"><h1>教材知识图谱</h1></header>
    <form action="/knowledge/graph" className="textbook-graph-entry-form">
      <label htmlFor="graph-entry-query">知识点名称或关键词
        <input id="graph-entry-query" name="q" type="search" defaultValue={query} maxLength={120} placeholder="例如 梯度、雅可比" />
      </label>
      <label htmlFor="graph-entry-book">教材
        <select id="graph-entry-book" name="textbookId" defaultValue={textbookId ?? ""}>
          <option value="">全部教材</option>
          {books.status === "fulfilled" && books.value.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
        </select>
      </label>
      <Button type="submit" variant="outline"><Search />查找</Button>
    </form>
    {params.focus !== undefined && <p role="status">知识点链接无效，可在这里重新查找。</p>}
    {books.status === "rejected" && <p role="status">暂时无法读取教材目录。</p>}
    {query ? <section className="textbook-graph-entry-results" aria-labelledby="graph-entry-results">
      <h2 id="graph-entry-results">搜索结果</h2>
      {!search.success ? <p role="alert">关键词最多 120 个字符。</p>
        : !nodes ? <p role="alert">暂时无法检索教材知识点。</p>
        : !nodes.nodes.length ? <p role="status">没有匹配的知识点。可更换关键词或教材。</p>
        : <>
          {nodes.truncated && <p role="status">已显示前 20 项，可增加关键词或限定教材。</p>}
          <ul>{nodes.nodes.map((node) => <li key={node.id}>
            <a href={textbookGraphHref(node.id)}>
              <span>{node.title}<small>{node.source.title} · {node.source.section}</small></span>
              <ArrowRight size={17} aria-hidden="true" />
            </a>
          </li>)}</ul>
        </>}
    </section> : <section className="textbook-graph-entry-results" aria-labelledby="graph-entry-starts">
      <h2 id="graph-entry-starts">推荐起点</h2>
      {starts == null ? <p role="status">暂时无法读取推荐起点，仍可使用关键词查找。</p>
        : !starts.length ? <p role="status">此教材暂无已收录的关系，可通过关键词查找条目。</p>
        : <ul>{starts.map((node) => <li key={node.id}>
          <a href={textbookGraphHref(node.id)}>
            <span>{node.title}<small>{node.source.title} · {node.source.section}</small></span>
            <span className="textbook-graph-entry-count">{node.connections} 个关联知识点<ArrowRight size={17} aria-hidden="true" /></span>
          </a>
        </li>)}</ul>}
    </section>}
  </main>;
}

export default async function TextbookGraphPage({ searchParams }: { searchParams: Promise<GraphParams> }) {
  const params = await searchParams;
  const focus = textbookCardId(params.focus);
  return focus ? <TextbookGraphView key={focus} initialFocus={focus} /> : <GraphIndex params={params} />;
}
