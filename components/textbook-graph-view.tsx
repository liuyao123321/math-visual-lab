"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowLeftToLine, ArrowRight, ArrowUpRight, ChevronRight, LayoutList, Network, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MathText } from "@/components/math-formula";
import { TextbookPracticeList } from "@/components/textbook-practice-list";
import { TextbookGraphCanvas, type GraphLocation } from "@/components/textbook-graph-canvas";
import type { TextbookGraphData, searchTextbookGraph } from "@/lib/textbook-graph";
import { collapseGraphWorkspace, createGraphWorkspace, expandGraphWorkspace, graphCanvasCapacity,
  graphRelationLabels as relationLabels, type GraphEdge as Edge, type GraphNode as Node, type GraphWorkspace } from "@/lib/textbook-graph-explore";
import { graphEdgeKey as edgeKey } from "@/lib/textbook-graph-layout";
import { textbookCardHref, textbookCardId, textbookConceptHref, textbookSourceLocation } from "@/lib/textbook-links";
import "./textbook-graph-view.css";

type SearchData = NonNullable<Awaited<ReturnType<typeof searchTextbookGraph>>>;
type Stop = { id: string; title?: string };

const basisLabels: Record<Edge["basis"], string> = {
  checked_card_content: "已核对教材内容", existing_reader: "教材阅读关联", existing_tutor: "答疑资料关联",
};

function readTrail(value: unknown, focus: string): Stop[] {
  if (!Array.isArray(value) || !value.length || value.at(-1)?.id !== focus) return [{ id: focus }];
  return value.every((stop) => textbookCardId(stop?.id) && (stop.title === undefined || typeof stop.title === "string"))
    ? value : [{ id: focus }];
}

async function fetchGraph(focus: string, depth: number, signal: AbortSignal): Promise<TextbookGraphData | null> {
  const query = new URLSearchParams({ focus, depth: String(depth) });
  const response = await fetch(`/api/knowledge/graph?${query}`, { signal });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Graph unavailable");
  const { data } = await response.json() as { data: TextbookGraphData };
  if (data.focus !== focus || !data.nodes.some(({ id }) => id === focus)) throw new Error("Graph focus missing");
  return data;
}

type SearchHit = Pick<Node, "id" | "title" | "source">;

function SearchHits({ label, hits, onPick }: { label: string; hits: SearchHit[]; onPick: (hit: SearchHit) => void }) {
  if (!hits.length) return null;
  return <><p>{label}</p><ul aria-label={label}>{hits.map((hit) => <li key={hit.id}>
    <button type="button" onClick={() => onPick(hit)}>
      <span>{hit.title}<small>{hit.source.title}</small></span><ArrowRight size={15} aria-hidden="true" />
    </button>
  </li>)}</ul></>;
}

function GraphSearch({ nodes, onJump }: { nodes: Map<string, Node>; onJump: (node: Stop) => void }) {
  const [query, setQuery] = useState("");
  const [request, setRequest] = useState<{ query: string }>();
  const [response, setResponse] = useState<{ request: { query: string }; data?: SearchData }>();
  const current = response?.request === request ? response : undefined;
  const term = query.trim().normalize("NFKC").toLowerCase();
  const local = term ? [...nodes.values()].filter((node) => [node.title, ...node.keywords]
    .some((text) => text.normalize("NFKC").toLowerCase().includes(term))).slice(0, 6) : [];
  const more = current?.data?.nodes.filter((node) => !local.some(({ id }) => id === node.id)) ?? [];

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let active = true;
    async function load(pending: { query: string }) {
      try {
        const params = new URLSearchParams({ q: pending.query, limit: "8" });
        const reply = await fetch(`/api/knowledge/graph?${params}`, { signal: controller.signal });
        if (!reply.ok) throw new Error("Search unavailable");
        const { data } = await reply.json() as { data: SearchData };
        if (active) setResponse({ request: pending, data });
      } catch {
        if (active) setResponse({ request: pending });
      } finally { clearTimeout(timer); }
    }
    void load(request);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [request]);

  function pick({ id, title }: SearchHit) {
    setQuery("");
    setRequest(undefined);
    onJump({ id, title });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (query.trim()) setRequest({ query: query.trim() });
  }

  return <section className="textbook-graph-search" aria-label="图内搜索">
    <form onSubmit={submit}>
      <label htmlFor="graph-jump">查找知识点</label>
      <input id="graph-jump" type="search" maxLength={120} value={query} placeholder="输入名称或关键词"
        onChange={(event) => { setQuery(event.target.value); setRequest(undefined); }} />
      <Button type="submit" variant="outline" size="sm" disabled={!term}><Search />搜索全库</Button>
    </form>
    {!!term && <div className="textbook-graph-jump-results">
      <SearchHits label="画布内定位" hits={local} onPick={pick} />
      {!local.length && !request && <p role="status">画布内暂无匹配，可搜索全库。</p>}
      {request && (!current ? <p role="status">正在搜索全部教材…</p>
        : !current.data ? <p role="alert">暂时无法搜索全库，请重试。</p>
        : <>
          {!current.data.nodes.length && <p role="status">全库没有匹配的知识点。</p>}
          <SearchHits label="全库搜索结果" hits={more} onPick={pick} />
          {current.data.truncated && <p role="status">已显示前 8 项，可缩小搜索范围。</p>}
        </>)}
    </div>}
  </section>;
}

function GraphRelationList({ center, nodes, edges, depth, selected, onSelect, onNode }: {
  center: Node; nodes: Map<string, Node>; edges: Edge[]; depth: number; selected?: Edge;
  onSelect: (edge: Edge) => void; onNode: (id: string) => void;
}) {
  const first = edges.filter((edge) => edge.from === center.id || edge.to === center.id);
  const further = edges.filter((edge) => edge.from !== center.id && edge.to !== center.id);
  return <section className="textbook-graph-layers" aria-label="关联条目">
    {!edges.length && <p className="textbook-graph-isolated">当前筛选暂无关系。</p>}
    {[first, further].map((layer, index) => {
      if (!layer.length) return null;
      const heading = index === 0 ? "1 跳关系" : depth === 2 ? "2 跳关系" : "扩展关系";
      return <section key={heading} className="textbook-graph-layer" aria-label={heading}>
        <h3>{heading} <span>{layer.length} 条</span></h3>
        <ul>{layer.map((edge) => {
          const from = nodes.get(edge.from)!;
          const to = nodes.get(edge.to)!;
          const relationship = relationLabels[edge.relation];
          const nodeButton = (node: Node) => <button type="button"
            className={`textbook-graph-node${node.id === center.id ? " textbook-graph-focus" : ""}`}
            onClick={() => onNode(node.id)} aria-label={`查看知识点：${node.title}`}>
            <span>{node.title}</span><small>{node.source.title}</small>
          </button>;
          return <li key={edgeKey(edge)}>
            {nodeButton(from)}
            <button type="button" className="textbook-graph-relation" aria-label={`${from.title} 到 ${to.title} · ${relationship}`}
              aria-pressed={selected === edge} onClick={() => onSelect(edge)}>
              <span>{relationship}</span><ArrowRight size={20} aria-hidden="true" />
            </button>
            {nodeButton(to)}
          </li>;
        })}</ul>
      </section>;
    })}
  </section>;
}

function SourceDetails({ node, focus }: { node: Node; focus: string }) {
  const { source } = node;
  const location = textbookSourceLocation(source);
  return <>
    <div className="textbook-graph-source">
      <p>{source.title}</p>
      <p>{source.section}{location && ` · ${location}`}</p>
      <a href={textbookCardHref(node.id)}>阅读教材原条目<ArrowUpRight size={15} aria-hidden="true" /></a>
      {!!node.concepts?.length && <div className="textbook-graph-concepts">
        <p>相关概念</p>
        <ul>{node.concepts.map(({ id, name }) => <li key={id}>
          <a href={textbookConceptHref(id, focus)}>{name}<ArrowRight size={13} aria-hidden="true" /></a>
        </li>)}</ul>
      </div>}
    </div>
    {!!node.practice?.length && <div id="graph-practice" tabIndex={-1}><TextbookPracticeList questions={node.practice} /></div>}
  </>;
}

type GraphResult = { focus: string; depth: number; attempt: number; workspace?: GraphWorkspace; error?: string };
type ExpansionStatus = { id: string; state: "loading" | "error" | "unchanged" };

export function TextbookGraphView({ initialFocus }: { initialFocus: string }) {
  const [trail, setTrail] = useState<Stop[]>([{ id: initialFocus }]);
  const [depth, setDepth] = useState(1);
  const [filter, setFilter] = useState("");
  const [view, setView] = useState<"canvas" | "list">("canvas");
  const [selectedNode, setSelectedNode] = useState<string>();
  const [selectedEdge, setSelectedEdge] = useState<string>();
  const [location, setLocation] = useState<GraphLocation>();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<GraphResult>();
  const [expansion, setExpansion] = useState<ExpansionStatus>();
  const branchRequest = useRef<AbortController | undefined>(undefined);
  const pageTitle = useRef<HTMLHeadingElement>(null);
  const detail = useRef<HTMLDivElement>(null);

  const focus = trail[trail.length - 1].id;
  const current = result?.focus === focus && result.depth === depth && result.attempt === attempt ? result : undefined;
  const workspace = current?.workspace;
  const data = workspace?.graph;
  const nodes = new Map(data?.nodes.map((node) => [node.id, node]));
  const center = nodes.get(focus);
  const types = [...new Set(data?.edges.map(({ relation }) => relation))];
  const activeFilter = types.find((type) => type === filter);
  const edges = data?.edges.filter(({ relation }) => !activeFilter || relation === activeFilter) ?? [];
  const selected = edges.find((edge) => edgeKey(edge) === selectedEdge);
  const target = nodes.get(selectedNode ?? focus) ?? center;
  const expanded = !!(target && workspace?.branches.has(target.id));

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      const stored = window.history.state?.textbookGraphTrail;
      if (active && stored) setTrail(readTrail(stored, initialFocus));
    });
    function onPopState(event: PopStateEvent) {
      const url = new URL(window.location.href);
      const id = textbookCardId(url.searchParams.get("focus"));
      if (url.pathname !== "/knowledge/graph" || !id) return;
      setTrail(readTrail(event.state?.textbookGraphTrail, id));
      const request = branchRequest.current;
      branchRequest.current = undefined;
      request?.abort();
      setExpansion(undefined);
      setFilter("");
      setSelectedEdge(undefined);
      setSelectedNode(undefined);
      setLocation(undefined);
    }
    window.addEventListener("popstate", onPopState);
    return () => {
      active = false;
      window.removeEventListener("popstate", onPopState);
      const request = branchRequest.current;
      branchRequest.current = undefined;
      request?.abort();
    };
  }, [initialFocus]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = setTimeout(() => controller.abort(), 8000);
    async function load() {
      try {
        const data = await fetchGraph(focus, depth, controller.signal);
        if (active) setResult(data ? { focus, depth, attempt, workspace: createGraphWorkspace(data) }
          : { focus, depth, attempt, error: "资料库找不到这个知识点。" });
      } catch {
        if (active) setResult({ focus, depth, attempt, error: "暂时无法读取知识关系。" });
      } finally { clearTimeout(timeout); }
    }
    void load();
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [focus, depth, attempt]);

  function resetSelection() {
    const request = branchRequest.current;
    branchRequest.current = undefined;
    request?.abort();
    setExpansion(undefined);
    setFilter("");
    setSelectedEdge(undefined);
    setSelectedNode(undefined);
    setLocation(undefined);
  }

  function move(next: Stop[]) {
    const id = next[next.length - 1].id;
    if (id === focus && next.length === trail.length) return;
    const stops = next.map(({ id, title }) => ({ id, title: title ?? nodes.get(id)?.title }));
    const url = new URL(window.location.href);
    url.pathname = "/knowledge/graph";
    url.searchParams.set("focus", id);
    window.history.pushState({ textbookGraphTrail: stops }, "", url);
    setTrail(stops);
    resetSelection();
    pageTitle.current?.focus({ preventScroll: true });
  }

  function setCenter(stop: Stop) {
    if (stop.id !== focus) move([...trail, stop]);
  }

  function selectNode(id: string) {
    setSelectedNode(id);
    setSelectedEdge(undefined);
  }

  function jump(stop: Stop) {
    if (!nodes.has(stop.id)) { setCenter(stop); return; }
    setView("canvas");
    selectNode(stop.id);
    setLocation({ id: stop.id });
  }

  function selectRelation(edge: Edge) {
    setSelectedNode(edge.to === focus ? edge.from : edge.to);
    setSelectedEdge(edgeKey(edge));
  }

  function showDetails() {
    detail.current?.focus({ preventScroll: true });
    detail.current?.scrollIntoView({ block: "start" });
  }

  async function expand(id: string) {
    if (!workspace || !nodes.has(id) || workspace.branches.has(id) || branchRequest.current) return;
    const controller = new AbortController();
    branchRequest.current = controller;
    const timeout = setTimeout(() => controller.abort(), 8000);
    setExpansion({ id, state: "loading" });
    try {
      const branch = await fetchGraph(id, 1, controller.signal);
      if (branchRequest.current !== controller) return;
      if (!branch) throw new Error("Missing branch");
      const next = expandGraphWorkspace(workspace, branch);
      setResult((value) => value?.workspace === workspace ? { ...value, workspace: next } : value);
      setExpansion(next.graph.nodes.length === workspace.graph.nodes.length && next.graph.edges.length === workspace.graph.edges.length
        ? { id, state: "unchanged" } : undefined);
    } catch {
      if (branchRequest.current === controller) setExpansion({ id, state: "error" });
    } finally {
      clearTimeout(timeout);
      if (branchRequest.current === controller) branchRequest.current = undefined;
    }
  }

  function collapse(id: string) {
    if (!workspace) return;
    const next = collapseGraphWorkspace(workspace, id);
    setResult((value) => value?.workspace === workspace ? { ...value, workspace: next } : value);
    setExpansion(undefined);
    if (!next.graph.edges.some((edge) => edgeKey(edge) === selectedEdge)) setSelectedEdge(undefined);
  }

  return <main className="textbook-graph-page">
    <nav className="textbook-graph-actions" aria-label="图谱导航">
      <a className="textbook-graph-back" href="/knowledge/graph"><ArrowLeft size={16} aria-hidden="true" />图谱入口</a>
      <a className="textbook-graph-back" href={textbookCardHref(trail[0].id)}>返回原教材条目</a>
      <a className="textbook-graph-back" href="/knowledge/concepts">查找概念<ArrowRight size={14} aria-hidden="true" /></a>
    </nav>
    <header className="textbook-graph-heading">
      <h1 ref={pageTitle} tabIndex={-1}>教材知识图谱</h1>
      {trail.length > 1 && <div className="textbook-graph-actions">
        <Button variant="outline" size="sm" onClick={() => move(trail.slice(0, -1))}><ArrowLeft />上一个知识点</Button>
        <Button variant="ghost" size="sm" onClick={() => move(trail.slice(0, 1))}><ArrowLeftToLine />回到起点</Button>
      </div>}
    </header>
    {trail.length > 1 && <nav className="textbook-graph-trail" aria-label="探索路径">
      <ol>{trail.map(({ id, title }, index) => <li key={`${id}:${index}`}>
        {index > 0 && <ChevronRight size={13} aria-hidden="true" />}
        {index === trail.length - 1 ? <span aria-current="step">{title ?? nodes.get(id)?.title ?? "当前知识点"}</span>
          : <button type="button" onClick={() => move(trail.slice(0, index + 1))}>{title ?? nodes.get(id)?.title ?? "起点"}</button>}
      </li>)}</ol>
    </nav>}
    <div className="textbook-graph-toolbar">
      <div className="textbook-graph-actions" role="group" aria-label="展开深度">
        <span className="graph-depth-label">展开深度</span>
        {[1, 2].map((value) => <Button type="button" key={value} variant={depth === value ? "secondary" : "outline"} size="sm"
          aria-pressed={depth === value} onClick={() => { if (value !== depth) { setDepth(value); resetSelection(); } }}>
          {value} 跳
        </Button>)}
      </div>
      <label className="textbook-graph-filter">关系类型
        <select value={activeFilter ?? ""} disabled={!types.length}
          onChange={(event) => { setFilter(event.target.value); setSelectedEdge(undefined); }}>
          <option value="">全部关系</option>
          {types.map((type) => <option key={type} value={type}>{relationLabels[type]}</option>)}
        </select>
      </label>
      <GraphSearch nodes={nodes} onJump={jump} />
    </div>
    {!current && <p className="textbook-graph-status" role="status">正在读取知识关系…</p>}
    {current?.error && <div className="textbook-graph-status"><p role="alert">{current.error}</p>
      <Button variant="outline" size="sm" onClick={() => setAttempt((value) => value + 1)}>重试</Button></div>}
    {workspace && data && target && center && <div className="textbook-graph-layout">
      <section className="textbook-graph-diagram" aria-label="教材节点与关系">
        <header className="textbook-graph-diagram-head">
          <div><h2>{center.title}</h2><p aria-live="polite">{data.nodes.length} 个节点 · {edges.length} 条关系</p></div>
          <div className="textbook-graph-view-modes" role="group" aria-label="图谱显示方式">
            <Button type="button" variant={view === "canvas" ? "secondary" : "ghost"} size="sm"
              aria-pressed={view === "canvas"} onClick={() => setView("canvas")}><Network />画布视图</Button>
            <Button type="button" variant={view === "list" ? "secondary" : "ghost"} size="sm"
              aria-pressed={view === "list"} onClick={() => setView("list")}><LayoutList />关系列表</Button>
          </div>
        </header>
        {!data.edges.length && <p className="textbook-graph-isolated">这个条目暂无已收录的关系。</p>}
        <div hidden={view !== "canvas"}><TextbookGraphCanvas key={`${focus}:${depth}`} workspace={workspace} edges={edges}
          selectedNode={selectedNode} selectedEdge={selected ? selectedEdge : undefined} location={location}
          onNode={selectNode} onEdge={selectRelation} onExpand={expand} /></div>
        {view === "list" && data.edges.length > 0 && <GraphRelationList center={center} nodes={nodes} depth={depth} edges={edges} selected={selected}
            onSelect={selectRelation} onNode={selectNode} />}
        {(workspace.limited || data.truncated) && <p className="textbook-graph-limit" role="status">
          {workspace.limited ? `画布已达到展示上限（最多 ${graphCanvasCapacity} 个节点）。可收缩其他分支后继续。` : "部分关系已省略，可将目标知识点设为中心查看。"}
        </p>}
        <div className="textbook-graph-mobile-selection">
          <span>{target.title}</span>
          {!!target.practice?.length && <a className="graph-practice-jump" href="#graph-practice">真题 {target.practice.length}</a>}
          <Button type="button" variant="outline" size="sm" onClick={showDetails} aria-controls="textbook-graph-detail">
            查看详情<ArrowRight />
          </Button>
        </div>
      </section>
      <aside className="textbook-graph-inspector" aria-label="关系与教材出处">
        <div ref={detail} id="textbook-graph-detail" className="textbook-graph-detail" tabIndex={-1}>
          <h2 aria-live="polite">{target.title}</h2>
          <div className="textbook-graph-node-actions" aria-label="节点操作" role="group">
            {expanded ? <Button type="button" variant="outline" size="sm" disabled={expansion?.state === "loading"}
              onClick={() => collapse(target.id)}>收缩分支</Button> :
              <Button type="button" variant="outline" size="sm" disabled={expansion?.state === "loading"}
                onClick={() => void expand(target.id)}>{expansion?.id === target.id && expansion.state === "error" ? "重试展开" : "展开关联"}</Button>}
            <Button type="button" variant="ghost" size="sm" disabled={target.id === focus}
              onClick={() => setCenter(target)}>设为中心</Button>
            {!!target.practice?.length && <a className="graph-practice-jump" href="#graph-practice">关联真题 {target.practice.length}<ArrowRight size={14} /></a>}
          </div>
          {expansion?.state === "loading" && <p className="textbook-graph-expansion-status" role="status">正在展开 {nodes.get(expansion.id)?.title}…</p>}
          {expansion?.id === target.id && expansion.state === "error" && <p className="textbook-graph-expansion-status" role="alert">暂时无法展开此知识点，请重试。</p>}
          {expansion?.id === target.id && expansion.state === "unchanged" && <p className="textbook-graph-expansion-status" role="status">已收录的关联均在当前画布中。</p>}
          {selected && <>
            <p className="textbook-graph-direction"><span>{nodes.get(selected.from)?.title}</span><ArrowRight size={14} aria-hidden="true" /><span>{nodes.get(selected.to)?.title}</span></p>
            <p className="textbook-graph-basis">{relationLabels[selected.relation]} · {basisLabels[selected.basis]}</p>
            {selected.rationale && <p className="textbook-graph-rationale"><MathText value={selected.rationale} /></p>}
          </>}
          <SourceDetails node={target} focus={focus} />
        </div>
      </aside>
    </div>}
  </main>;
}
