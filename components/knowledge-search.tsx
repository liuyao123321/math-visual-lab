"use client";
import { usageHeaders } from "@/lib/usage-client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, FileText, Network, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MathInputPreview } from "@/components/math-input-preview";
import { MathText } from "@/components/math-formula";
import { KnowledgeEvidence } from "@/components/knowledge-evidence";
import { KnowledgeRetrievalDetails, type KnowledgeSearchScope } from "@/components/knowledge-retrieval-details";
import { ragSnapshotSchema, serverTextbookId, type EvidenceCard, type RagSnapshot } from "@/lib/rag/schema";
import { textbookCatalog, readTextbookSelection, writeTextbookSelection } from "@/lib/textbooks";
import { readPersonalLibrary, PERSONAL_LIBRARY_EVENT, PERSONAL_LIBRARY_KEY, searchPersonalExcerpts, mergePersonalEvidence, emptyPersonalSnapshot, setPersonalAiConsent, type PersonalBook } from "@/lib/personal-library";
import { paperDocuments, PERSONAL_PAPERS_KEY, readPersonalPapers, searchPaperQuestions, textbookDocuments } from "@/lib/knowledge-library";
import { serverBookCardsSchema, textbookCoverUrl, type ServerBook } from "@/lib/server-textbooks";
import { LibraryGraph, LibraryNodeContent, LibraryShelf } from "@/components/knowledge-library-browser";
import { libraryQuestionHref } from "@/lib/solve-links";
import { emptyLibraryFilters, filterLibraryDocuments, LibraryFilterBar, type LibraryFilters } from "@/components/library-filters";
import type { PracticeArchive } from "@/lib/practice-archive";
import { previewSectionTitle, previewTextbookId } from "@/lib/textbook-reading";
import "./knowledge-library.css";

const views = [
  { id: "books", label: "查看教材", icon: BookOpen },
  { id: "papers", label: "查看试卷", icon: FileText },
  { id: "search", label: "检索", icon: Search },
] as const;

const emptyPracticeArchives: PracticeArchive[] = [];

export function KnowledgeSearch({ serverBooks = [], serverCatalogError = false, catalogCoverIds, practiceArchives = emptyPracticeArchives, practiceArchiveError = false, openChapterPreview = false, initialBookId, initialEntryId }: {
  serverBooks?: ServerBook[]; serverCatalogError?: boolean; catalogCoverIds?: string[];
  practiceArchives?: PracticeArchive[]; practiceArchiveError?: boolean;
  openChapterPreview?: boolean;
  initialBookId?: string;
  initialEntryId?: string;
} = {}) {
  const [view, setView] = useState<(typeof views)[number]["id"]>("books");
  const [openId, setOpenId] = useState(initialBookId ?? (openChapterPreview ? previewTextbookId : ""));
  const [paperView, setPaperView] = useState<"list" | "covers">("list");
  const [returnId, setReturnId] = useState("");
  const [fromShelf, setFromShelf] = useState(false);
  function openFromShelf(id: string) {
    setFromShelf(true);
    setOpenId(id);
    document.documentElement.scrollIntoView?.({ block: "start", behavior: "instant" });
  }
  function backToShelf() {
    setReturnId(openId);
    setOpenId("");
    setServerDetail(null);
  }
  const [shelfFilters, setShelfFilters] = useState<Record<"books" | "papers", LibraryFilters>>({ books: emptyLibraryFilters, papers: emptyLibraryFilters });
  const [scope, setScope] = useState<KnowledgeSearchScope>("all");
  const [paperState, setPaperState] = useState<ReturnType<typeof readPersonalPapers>>({ papers: [], error: "" });
  const [serverDetail, setServerDetail] = useState<{ id: string; cards?: EvidenceCard[]; error?: string } | null>(null);
  const [detailRetry, setDetailRetry] = useState(0);
  const [query, setQuery] = useState("");
  const [textbookId, setTextbookId] = useState("all");
  const [ready, setReady] = useState(false);
  const [result, setResult] = useState<RagSnapshot | null>(null);
  const [localRetrieval, setLocalRetrieval] = useState<{ books: number; excerpts: number } | null>(null);
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [storageError, setStorageError] = useState(false);
  const [books, setBooks] = useState<PersonalBook[]>([]);
  const [libraryError, setLibraryError] = useState("");
  const requestId = useRef(0);
  const activeRequest = useRef<AbortController | null>(null);
  const browsableBooks = useMemo(() => books.filter((book) => !book.ocrDraft), [books]);
  const textbooks = useMemo(() => textbookDocuments(browsableBooks, catalogCoverIds), [browsableBooks, catalogCoverIds]);
  const papers = useMemo(() => paperDocuments(paperState.papers, practiceArchives), [paperState.papers, practiceArchives]);
  const paperRetrieval = useMemo(() => submittedQuery && scope !== "books" ? searchPaperQuestions(submittedQuery, papers) : null, [submittedQuery, scope, papers]);
  const localOnly = textbookId.startsWith("local-pdf-");
  const resetRequest = useCallback(() => {
    requestId.current++;
    activeRequest.current?.abort();
  }, []);
  const reset = useCallback(() => {
    resetRequest();
    setBusy(false); setResult(null); setLocalRetrieval(null); setSubmittedQuery(""); setError("");
  }, [resetRequest]);
  useEffect(() => {
    const reload = () => { const state = readPersonalLibrary(); setBooks(state.books); setLibraryError(state.error); reset(); setTextbookId(readTextbookSelection()); };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Restore browser-only books and exam records after hydration.
    reload(); setPaperState(readPersonalPapers()); setReady(true);
    const sync = (event: StorageEvent) => {
      if (event.key === null || event.key === "mathlab.textbook-selection.v1" || event.key === PERSONAL_LIBRARY_KEY) reload();
      if (event.key === null || event.key === PERSONAL_PAPERS_KEY) setPaperState(readPersonalPapers());
    };
    window.addEventListener("storage", sync);
    window.addEventListener(PERSONAL_LIBRARY_EVENT, reload);
    return () => { resetRequest(); window.removeEventListener("storage", sync); window.removeEventListener(PERSONAL_LIBRARY_EVENT, reload); };
  }, [reset, resetRequest]);
  useEffect(() => {
    if (view !== "books" || !serverTextbookId.test(openId)) return;
    const controller = new AbortController();
    let current = true;
    const timer = setTimeout(() => controller.abort(), 6000);
    void (async () => {
      try {
        const response = await fetch("/api/knowledge/textbook?id=" + encodeURIComponent(openId), { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("无法读取教材");
        const payload = await response.json() as { data?: unknown };
        const cards = serverBookCardsSchema.parse(payload.data);
        if (!cards.length || cards.some((card) => !("textbookId" in card.source) || card.source.textbookId !== openId)) throw new Error("教材编号不一致");
        if (current) setServerDetail({ id: openId, cards });
      } catch {
        if (current) setServerDetail({ id: openId, error: "暂时无法读取教材内容。" });
      } finally { clearTimeout(timer); }
    })();
    return () => { current = false; clearTimeout(timer); controller.abort(); };
  }, [view, openId, detailRetry]);
  function selectTextbook(value: string) {
    reset(); setTextbookId(value); setStorageError(!writeTextbookSelection(value));
  }
  async function search(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !ready || query.trim().length < 2) return;
    const id = ++requestId.current;
    activeRequest.current?.abort();
    const searchQuery = query.trim();
    setError(""); setResult(null); setLocalRetrieval(null); setSubmittedQuery(searchQuery);
    if (scope === "papers") return;
    setBusy(true);
    const controller = new AbortController();
    activeRequest.current = controller;
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const localBooks = textbookId === "all" ? browsableBooks : browsableBooks.filter(({ id }) => id === textbookId);
      const excerpts = searchPersonalExcerpts(searchQuery, localBooks);
      setLocalRetrieval({ books: localBooks.length, excerpts: excerpts.length });
      let base = emptyPersonalSnapshot(localOnly ? [textbookId] : undefined);
      let publicUnavailable = false;
      if (!localOnly) {
        try {
          const response = await fetch("/api/knowledge", { method: "POST", headers: { "Content-Type": "application/json", ...usageHeaders() }, body: JSON.stringify({ query: searchQuery, mode: "text", ...(textbookId !== "all" ? { textbookIds: [textbookId] } : {}) }), signal: controller.signal });
          const payload = await response.json() as { message?: string; data?: unknown };
          if (!response.ok) throw new Error(payload.message ?? "知识检索失败。");
          base = ragSnapshotSchema.parse(payload.data);
        } catch (caught) { if (!excerpts.length) throw caught; publicUnavailable = true; }
      }
      const parsed = ragSnapshotSchema.parse(mergePersonalEvidence(base, searchQuery, excerpts, textbookId !== "all" ? [textbookId] : undefined));
      if (id === requestId.current) {
        setResult(parsed);
        if (publicUnavailable) setError("公共课程检索暂不可用。");
      }
    } catch (caught) { if (id === requestId.current) setError(caught instanceof Error && caught.name === "AbortError" ? "检索超时，请稍后重试。" : "检索失败，请重试。"); }
    finally { clearTimeout(timer); if (id === requestId.current) setBusy(false); }
  }
  function updateAiConsent(id: string, allowed: boolean) {
    try {
      setPersonalAiConsent(id, allowed);
    } catch (caught) {
      setLibraryError(caught instanceof Error ? caught.message : "教材答疑授权保存失败。");
    }
  }
  const isShelf = view === "books" || view === "papers";
  const documents = view === "books" ? [...textbooks, ...serverBooks.map((book) => ({
    id: book.id, title: book.title, subject: book.subject, personal: false, publishedCount: book.count,
    coverUrl: book.hasCover ? textbookCoverUrl(book.id) : undefined,
    description: `已收录 ${book.count} 张已核对卡片 · 原 PDF 共 ${book.pageCount} 页`,
    nodes: (serverDetail?.id === book.id ? serverDetail.cards ?? [] : []).map((card) => ({
      kind: "card" as const, id: card.id, title: card.title, group: card.source.section, card,
    })),
  }))] : papers;
  const openDocument = documents.find((item) => item.id === openId);
  const openPersonalBook = view === "books" && openDocument?.personal
    ? browsableBooks.find((book) => book.id === openDocument.id)
    : undefined;
  const shelfKind = view === "books" ? "教材" : "试卷";
  const shelfView = view === "books" ? "books" : "papers";
  const activeFilters = shelfFilters[shelfView];
  const visibleDocuments = isShelf ? filterLibraryDocuments(documents, activeFilters) : [];
  const wideChapter = view === "books" && !!openDocument;
  return <main className={"mx-auto min-w-0 px-4 py-7 sm:px-8 sm:py-10 " + (wideChapter ? "max-w-[1440px]" : "max-w-6xl")}>
    <div role="group" aria-label="知识库功能">
    <div className="library-heading">
      <h1 className="text-3xl font-semibold sm:text-4xl">数学知识库</h1>
      <div className="flex flex-wrap items-center gap-4">
        <a href="/knowledge/graph"><Network size={17} aria-hidden="true" />教材知识图谱</a>
        <a href="/knowledge/concepts"><BookOpen size={17} aria-hidden="true" />教材概念</a>
      </div>
    </div>
    <div className="library-tabs">
      {views.map(({ id, label, icon: Icon }) => <button key={id} type="button"
        aria-pressed={view === id} onClick={() => { if (view !== id) reset(); setReturnId(""); setView(id); setOpenId(""); setServerDetail(null); }}><Icon aria-hidden="true" size={17} />{label}</button>)}
    </div>
    </div>
    {libraryError && <p role="alert" className="mt-4 text-sm text-destructive">{libraryError}</p>}
    {paperState.error && <p role="alert" className="mt-4 text-sm text-destructive">{paperState.error}</p>}
    {serverCatalogError && <p role="alert" className="mt-4 text-sm text-destructive">{textbooks.length ? "后台教材暂时无法读取，本地已存教材仍可查看。" : "教材库暂时无法读取，请稍后重试。"}</p>}
    {view === "papers" && practiceArchiveError && <p role="alert" className="mb-4 text-sm text-destructive">试卷 PDF 档案暂时无法读取，题库试卷仍可查看。</p>}
    {isShelf && (openDocument
      ? serverTextbookId.test(openDocument.id) && !openDocument.nodes.length
        ? <section className="space-y-3"><Button variant="ghost" onClick={backToShelf}>返回教材</Button>
          <h2 className="text-xl font-semibold">{openDocument.title}</h2>
          {serverDetail?.id === openId && serverDetail.error
            ? <><p role="alert">{serverDetail.error}</p><Button variant="outline" onClick={() => { setServerDetail(null); setDetailRetry((value) => value + 1); }}>重试</Button></>
            : <p role="status">正在读取教材卡片…</p>}
        </section>
        : <LibraryGraph key={openDocument.id} document={openDocument} kind={shelfKind} onBack={backToShelf}
          textbookActions={openPersonalBook && <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={openPersonalBook.allowAiUse}
              onChange={(event) => updateAiConsent(openPersonalBook.id, event.target.checked)} />
            允许将匹配教材摘录发送给 DeepSeek（最多 4 条）
          </label>}
          initialSection={!fromShelf && openChapterPreview && openDocument.id === previewTextbookId ? previewSectionTitle : undefined}
          initialEntry={!fromShelf && openDocument.id === initialBookId ? initialEntryId : undefined} />
      : <>
        {view === "books" && initialBookId && openId === initialBookId && !serverCatalogError &&
          <p role="status" className="mb-4 text-sm text-muted-foreground">当前教材库找不到链接所指的教材。</p>}
        {openChapterPreview && !serverCatalogError && !serverBooks.some(({ id }) => id === previewTextbookId) &&
          <p role="status" className="mb-4 text-sm text-muted-foreground">当前环境尚未加载《工科数学分析基础（下册）》的第五章数据。</p>}
        <LibraryFilterBar kind={shelfKind} documents={documents} count={visibleDocuments.length} value={activeFilters}
          paperView={paperView} onPaperView={setPaperView}
          onChange={(filters) => setShelfFilters((previous) => ({ ...previous, [shelfView]: filters }))} />
        {documents.length > 0 && visibleDocuments.length === 0
          ? <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">没有符合过滤条件的{shelfKind}。</p>
          : <LibraryShelf key={view} documents={visibleDocuments} kind={shelfKind} onOpen={openFromShelf}
              list={view === "papers" && paperView === "list"} returnId={returnId} ready={ready} />}
      </>)}
    {view === "search" && <>
    <section aria-label="教材检索对话" className="mt-6 min-w-0">
      {submittedQuery && <div className="mb-4 ml-auto w-fit max-w-[90%] rounded-2xl rounded-br-sm bg-secondary px-4 py-3 text-sm"><p className="sr-only">本次检索问题</p><p className="whitespace-pre-wrap break-words"><MathText value={submittedQuery} /></p></div>}
      {busy && <p role="status" className="py-3 text-sm text-muted-foreground">正在检索课程资料…</p>}
      {error && <p role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">{error}{!result && " 输入与教材选择已保留。"}</p>}
      {submittedQuery && <KnowledgeRetrievalDetails key={submittedQuery} query={submittedQuery} scope={scope} result={result}
        papers={paperRetrieval} local={localRetrieval} localOnly={localOnly} busy={busy} error={error} />}
      {result && <KnowledgeEvidence rag={result} preview />}
      {paperRetrieval && <section aria-label="试卷检索结果" className="my-4 space-y-2 rounded-xl border bg-card p-4">
        <h3 className="text-sm font-semibold">试卷检索结果</h3>
        {!paperRetrieval.matches.length && <p className="text-sm text-muted-foreground">没有匹配的试卷题目。</p>}
        {paperRetrieval.matches.map(({ id, document, node }) => <article key={id} className="rounded-lg border px-3 py-2">
          <h4 className="text-sm font-medium"><a href={libraryQuestionHref(node)} className="text-primary underline underline-offset-4">{document.title} · {node.title} · {node.group}</a></h4>
          <details className="mt-2 text-sm"><summary className="cursor-pointer">预览题目</summary>
            <div className="mt-3"><LibraryNodeContent node={node} /></div>
          </details>
        </article>)}
      </section>}
    </section>
    <form aria-label="教材知识检索" onSubmit={search} className="mt-5 min-w-0 rounded-2xl border bg-card p-3 focus-within:border-ring sm:p-4" aria-busy={busy}>
      <label className="block"><span className="px-2 text-sm font-medium">想查什么知识？</span><Textarea aria-label="检索课程知识的问题" placeholder="例如：导数为零的点一定是极值点吗？" value={query} maxLength={2000} onChange={(event) => { reset(); setQuery(event.target.value); }} onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} className="mt-1 min-h-20 max-h-48 resize-y overflow-y-auto border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent" /></label>
      <MathInputPreview value={query} />
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-t pt-3">
        <label className="space-y-1 text-xs text-muted-foreground">检索范围<select value={scope} onChange={(event) => { reset(); setScope(event.target.value as KnowledgeSearchScope); }} className="block h-10 rounded-lg border bg-background px-2 text-sm text-foreground"><option value="all">教材和试卷</option><option value="books">只查教材</option><option value="papers">只查试卷</option></select></label>
        {scope !== "papers" && <label className="min-w-0 flex-1 basis-48 space-y-1 sm:max-w-sm"><span className="text-xs text-muted-foreground">检索教材</span>
          <select aria-label="检索教材" value={textbookId} disabled={!ready} onChange={(event) => selectTextbook(event.target.value)} className="h-10 w-full min-w-0 rounded-lg border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <option value="all">全部已收录教材</option>
            {textbookCatalog.textbooks.map((book) => <option key={book.id} value={book.id} disabled={book.status !== "available"}>{book.title}{book.status !== "available" ? "（待收录）" : ""}</option>)}
            {serverBooks.map((book) => <option key={book.id} value={book.id}>{book.title}</option>)}
            {browsableBooks.map((book) => <option key={book.id} value={book.id}>{book.title}（个人PDF）</option>)}
          </select>
        </label>}
        <div className="ml-auto flex items-center gap-3"><span className="text-xs tabular-nums text-muted-foreground">{query.length}/2000</span><Button type="submit" title="Ctrl / ⌘ + Enter 提交" disabled={!ready || busy || query.trim().length < 2}><Search />{busy ? "正在检索" : "检索知识库"}</Button></div>
      </div>
      {storageError && <p role="alert" className="mt-3 text-sm text-amber-800 dark:text-amber-200">浏览器无法保存教材偏好：当前检索仍按此选择进行，但无法同步到后续答疑。</p>}
    </form>
    </>}
  </main>;
}
