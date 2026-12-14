import { ArrowLeft, ArrowRight, ArrowUpRight, Search } from "lucide-react";
import { MathFormula, MathText } from "@/components/math-formula";
import { Button } from "@/components/ui/button";
import { TextbookPracticeList } from "@/components/textbook-practice-list";
import { readTextbookConcept, searchTextbookConcepts, textbookConceptIdSchema, textbookConceptQuerySchema, type TextbookConceptData } from "@/lib/textbook-concepts";
import { textbookCardHref, textbookCardId, textbookConceptHref, textbookGraphHref, textbookSourceLocation } from "@/lib/textbook-links";
import "./concepts.css";

export const metadata = { title: "教材概念｜知数实验室" };
export const dynamic = "force-dynamic";

const roleLabels: Record<TextbookConceptData["sources"][number]["role"], string> = {
  definition: "定义", treatment: "教材讲解", application: "应用", example: "例题",
};
const relationLabels: Record<TextbookConceptData["relations"][number]["relation"], string> = {
  derived_from: "推导自", special_case_of: "是其特例", uses: "用到", contrasts_with: "辨析", generalizes: "推广自",
};

function ConceptReading({ concept, from }: { concept: TextbookConceptData; from?: string }) {
  const books = new Map<string, typeof concept.sources>();
  for (const entry of concept.sources) {
    const book = entry.card.source;
    const key = "textbookId" in book ? book.textbookId : book.title;
    const sources = books.get(key);
    if (sources) sources.push(entry);
    else books.set(key, [entry]);
  }
  return <>
    <header className="concept-heading">
      <h1>{concept.name}</h1>
      <p className="concept-scope"><MathText value={concept.scope} /></p>
      {concept.aliases.length > 0 && <p className="concept-aliases"><strong>也称</strong> {concept.aliases.join("、")}</p>}
    </header>
    <div className="concept-layout">
      <section className="concept-readings" aria-labelledby="concept-readings-title">
        <h2 id="concept-readings-title">教材中的表述 <span>{books.size} 本 · {concept.sources.length} 条</span></h2>
        {Array.from(books, ([id, entries]) => <section key={id} className="concept-book">
          <h3>{entries[0].card.source.title}</h3>
          {entries.map(({ card, role, rationale }) => <article key={card.id} className="concept-source-card">
            <div className="concept-source-title"><h4>{card.title}</h4><span>{roleLabels[role]}</span></div>
            <p className="concept-source-location">{card.source.section} · {textbookSourceLocation(card.source)}</p>
            <p><MathText value={card.statement} /></p>
            {card.formulas.length > 0 && <div className="concept-formulas">{card.formulas.map((formula, index) =>
              <MathFormula key={`${index}:${formula}`} value={formula} />)}</div>}
            {card.conditions.length > 0 && <div className="concept-conditions"><h5>适用条件</h5>
              <ul>{card.conditions.map(({ id, text }) => <li key={id}><MathText value={text} /></li>)}</ul>
            </div>}
            <p className="concept-source-note"><MathText value={rationale} /></p>
            <a className="concept-link" href={textbookCardHref(card.id)} aria-label={`阅读教材原条目：${card.title}`}>
              阅读教材原条目<ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </article>)}
        </section>)}
      </section>
      {(concept.practice.length > 0 || concept.relations.length > 0) && <aside className="concept-sidebar" aria-label="真题与概念关系">
        <TextbookPracticeList questions={concept.practice} />
        {concept.relations.length > 0 && <section className="concept-relations" aria-labelledby="concept-relations-title">
          <h2 id="concept-relations-title">概念关系</h2>
          <ul>{concept.relations.map((edge) => <li key={`${edge.from}:${edge.to}:${edge.relation}`}>
            <div className="concept-edge-direction">
              {edge.from === concept.id ? <span>{edge.fromName}</span> : <a href={textbookConceptHref(edge.from, from)}>{edge.fromName}</a>}
              <ArrowRight size={14} aria-hidden="true" />
              {edge.to === concept.id ? <span>{edge.toName}</span> : <a href={textbookConceptHref(edge.to, from)}>{edge.toName}</a>}
            </div>
            <p className="concept-edge-kind">{relationLabels[edge.relation]}</p>
            <p><MathText value={edge.rationale} /></p>
          </li>)}</ul>
        </section>}
      </aside>}
    </div>
  </>;
}

async function ConceptIndex({ value }: { value: string }) {
  const invalid = value.length > 0 && !textbookConceptQuerySchema.safeParse(value).success;
  const result = invalid ? null : await searchTextbookConcepts(value).catch(() => null);
  return <>
    <header className="concept-heading"><h1>教材概念</h1></header>
    <form className="concept-search" action="/knowledge/concepts">
      <label htmlFor="concept-search">概念名称或别名</label>
      <div><input id="concept-search" name="q" type="search" defaultValue={value} maxLength={120} placeholder="例如 雅可比、Hesse 矩阵" />
        <Button type="submit" variant="outline"><Search />查找</Button></div>
    </form>
    {invalid ? <p role="alert">查询名称最多 120 个字符。</p>
      : !result ? <p role="alert">暂时无法读取教材概念库。</p>
      : !result.concepts.length ? <p role="status">没有找到匹配的概念。</p>
      : <section className="concept-results" aria-label="概念结果">
        {result.match === "exact" && result.concepts.length > 1 && <p role="status">同一个术语有多种含义。可按下方的适用范围选择。</p>}
        {result.truncated && <p role="status">已显示前 40 项，可缩小搜索范围。</p>}
        <ul>{result.concepts.map(({ id, name, scope, bookCount }) => <li key={id}>
          <a href={textbookConceptHref(id)}>{name}<ArrowRight size={15} /></a>
          <p>{scope}</p><span>{bookCount} 本教材</span>
        </li>)}</ul>
      </section>}
  </>;
}

export default async function TextbookConceptsPage({ searchParams }: { searchParams: Promise<{ id?: string; q?: string; from?: string }> }) {
  const params = await searchParams;
  const id = textbookConceptIdSchema.safeParse(params.id);
  const from = textbookCardId(params.from);
  const result = id.success ? await readTextbookConcept(id.data).catch(() => ({ status: "unavailable" as const })) : undefined;
  const back = from ? { href: textbookGraphHref(from), label: "返回知识图谱" }
    : params.id !== undefined ? { href: "/knowledge/concepts", label: "全部概念" } : { href: "/knowledge", label: "返回数学知识库" };
  return <main className="concept-page">
    <nav className="concept-nav" aria-label="概念导航">
      <a className="concept-link" href={back.href}><ArrowLeft size={16} />{back.label}</a>
      {from ? <a className="concept-link" href="/knowledge/concepts">全部概念<ArrowRight size={15} /></a>
        : <a className="concept-link" href="/knowledge/graph">教材知识图谱<ArrowRight size={15} /></a>}
    </nav>
    {result?.status === "ok" ? <ConceptReading concept={result.data} from={from} />
      : params.id !== undefined ? <header className="concept-heading"><h1>教材概念</h1><p role="status">
        {result?.status === "unavailable" ? "暂时无法读取这个教材概念。" : "没有找到这个教材概念。"}
      </p></header> : <ConceptIndex value={typeof params.q === "string" ? params.q.trim() : ""} />}
  </main>;
}
