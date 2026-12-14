"use client";

import { useRef, useState, useEffect, type ReactNode } from "react";
import { ArrowLeft, BookOpen, ChevronLeft, ChevronRight, ExternalLink, FileText, ListOrdered, Network } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MathFormula, MathText } from "@/components/math-formula";
import { KnowledgeCard } from "@/components/knowledge-evidence";
import type { LibraryDocument, LibraryNode } from "@/lib/knowledge-library";
import { practiceOptionIds } from "@/lib/practice-schema";
import { practicePdfUrl } from "@/lib/practice-archive";
import { readReadingPosition } from "@/lib/reading-position";
import { TextbookChapterReader } from "@/components/textbook-chapter-reader";
import { libraryQuestionHref } from "@/lib/solve-links";

const questionLinkClass = "block rounded-sm underline decoration-current/35 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-ring";

export function LibraryNodeContent({ node }: { node: LibraryNode }) {
  if (node.kind === "card") return <KnowledgeCard card={node.card} showSourceLink={false} />;
  const href = libraryQuestionHref(node);
  if (node.kind === "personal") return <div className="space-y-3 text-sm leading-7">
    {node.ocrDraft ? <p className="whitespace-pre-wrap break-words">{node.text}</p> : href
      ? <a href={href} aria-label={`打开智能答疑：${node.title}`} className={questionLinkClass}><MathText value={node.text} /></a>
      : <MathText value={node.text} />}
    {node.formulas?.map((formula, index) => <MathFormula key={index} value={formula} />)}
    {!!node.conditions?.length && <ul className="list-disc pl-5">{node.conditions.map((condition, index) => <li key={index}><MathText value={condition} /></li>)}</ul>}
  </div>;
  if (node.kind === "pdf-question") {
    const { format, points, stem, options, topics, sourceNote, pages, answer, correctOption } = node.question;
    return <div className="space-y-3 text-sm leading-7">
      <p className="text-xs text-muted-foreground">{format}{points && ` · ${points} 分`}</p>
      <a href={href} aria-label={`打开智能答疑：${node.title}`} className={`${questionLinkClass} whitespace-pre-wrap break-words`}><MathText value={stem} /></a>
      {options && <ul className="space-y-1">
        {options.map((option, index) => <li key={practiceOptionIds[index]}>{practiceOptionIds[index]}. <MathText value={option} /></li>)}
      </ul>}
      <p className="text-xs text-muted-foreground"><span className="font-medium text-foreground">考查知识点</span>　{topics.join(" · ")}</p>
      {sourceNote && <p className="rounded-lg border p-2 text-xs text-muted-foreground"><MathText value={sourceNote} /></p>}
      {(answer || correctOption) && <details className="border-t pt-2">
        <summary className="cursor-pointer font-medium">参考答案</summary>
        {correctOption && <p className="font-medium">正确选项 {correctOption}</p>}
        {answer && <div className="whitespace-pre-wrap break-words"><MathText value={answer} /></div>}
      </details>}
      {node.pdfUrl && pages && <a href={node.pdfUrl} target="_blank" rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground underline underline-offset-4">
        原卷第 {pages.join("、")} 页 <ExternalLink className="size-3" aria-hidden="true" />
      </a>}
    </div>;
  }
  const { question } = node;
  const { original } = question;
  const choices = !original || original.format === "选择题" ? question.choices : undefined;
  return <div className="space-y-3 text-sm leading-7">
    <p className="text-xs text-muted-foreground">{original
      ? [original.format, original.points && `${original.points} 分`].filter(Boolean).join(" · ")
      : `${question.subject} · ${question.questionType} · ${question.difficulty}`}</p>
    <a href={href} aria-label={`打开智能答疑：${node.title}`} className={`${questionLinkClass} whitespace-pre-wrap break-words`}><MathText value={original?.stem ?? question.question} /></a>
    {choices && <ul className="space-y-1">
      {choices.options.map((option, index) => <li key={practiceOptionIds[index]}>{practiceOptionIds[index]}. <MathText value={option} /></li>)}
    </ul>}
    <p className="text-xs text-muted-foreground"><span className="font-medium text-foreground">考查知识点</span>　{question.topics.join(" · ")}</p>
    <details className="border-t pt-2"><summary className="cursor-pointer font-medium">提示与参考答案</summary>
      <p className="my-2"><MathText value={question.hint} /></p>
      {choices && <p className="font-medium">正确选项 {choices.correct}</p>}
      <MathFormula value={question.answerLatex} />
      <ul className="mt-2 list-disc pl-5">{question.expectedConcepts.map((item, index) => <li key={index}><MathText value={item} /></li>)}</ul>
    </details>
  </div>;
}

function documentSize(doc: LibraryDocument, kind: "教材" | "试卷") {
  if (kind === "教材") return (doc.publishedCount ?? doc.nodes.length) + " 条";
  if (doc.archive && !doc.nodes.length) return doc.archive.files.length + " 份 PDF";
  return doc.nodes.length + " 道题";
}

export function LibraryShelf({ documents, kind, onOpen, list, returnId, ready }: {
  documents: LibraryDocument[]; kind: "教材" | "试卷"; onOpen: (id: string) => void;
  list: boolean; returnId?: string; ready: boolean;
}) {
  const previous = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!previous.current) return;
    previous.current.focus({ preventScroll: true });
    previous.current.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, []);
  const Icon = kind === "教材" ? BookOpen : FileText;
  if (!documents.length) return <p className="rounded-xl border p-6 text-sm text-muted-foreground">这里还没有已收录的{kind}。</p>;
  if (list) return <section aria-label="试卷列表" className="library-paper-list">
    <ul>{documents.map((doc) => <li key={doc.id}>
      <button type="button" ref={returnId === doc.id ? previous : undefined} onClick={() => onOpen(doc.id)}>
        <FileText aria-hidden="true" size={19} />
        <span className="paper-title">{doc.title}</span>
        <span>{doc.subject}</span>
        <span>{doc.personal ? "本地" : doc.archive && doc.nodes.length ? "含原卷 PDF" : ""}</span>
        <span className="paper-size">{documentSize(doc, kind)}</span>
        <ChevronRight size={17} aria-hidden="true" />
      </button>
    </li>)}</ul>
  </section>;
  return <section aria-label={kind + "封面书架"} className="library-shelf" data-kind={kind === "教材" ? "textbook" : "paper"}>
    {documents.map((doc, index) => {
      const resume = kind === "教材" && ready ? readReadingPosition(doc.id) : null;
      const progress = doc.personal ? doc.nodes.find(({ id }) => id === resume?.entry)?.group : resume?.section;
      const size = documentSize(doc, kind);
      return <button key={doc.id} type="button" ref={returnId === doc.id ? previous : undefined}
        className="library-volume" onClick={() => onOpen(doc.id)}>
        <span className="library-cover" data-tone={index % 3}>
          <span className="flex items-center justify-between gap-2 text-xs"><Icon size={19} aria-hidden="true" />{doc.personal ? "本地" : doc.archive ? "PDF" : "内置"}</span>
          <span className="library-cover-title">{doc.title}</span>
          <span className="text-xs">{doc.subject} · {size}</span>
          {doc.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={doc.coverUrl} alt="" loading="lazy" decoding="async" className="library-cover-image"
              onError={(event) => { event.currentTarget.hidden = true; }} />
          )}
        </span>
        {kind === "教材" && <span className="library-caption">
          {doc.coverUrl && <strong aria-hidden="true">{doc.title}</strong>}
          {progress ? <span className="library-progress" title={progress}>继续阅读 · {progress}</span>
            : doc.coverUrl && <span aria-hidden="true">{doc.subject} · {size}</span>}
        </span>}
      </button>;
    })}
  </section>;
}

const nodesPerPage = 5;
export function LibraryGraph({ document, kind, onBack, initialSection, initialEntry, textbookActions }: {
  document: LibraryDocument; kind: "教材" | "试卷"; onBack: () => void; initialSection?: string; initialEntry?: string; textbookActions?: ReactNode;
}) {
  if (kind === "教材") return <TextbookChapterReader document={document} initialSection={initialSection} initialEntry={initialEntry} onBack={onBack} actions={textbookActions} />;
  return <PaperGraph document={document} onBack={onBack} />;
}

type PaperQuestion = Extract<LibraryNode, { kind: "question" | "pdf-question" }>;

function questionFormat(node: PaperQuestion) {
  return node.kind === "pdf-question" ? node.question.format : node.question.original?.format ?? node.group;
}

// The library has already merged the original and PDF-only questions in paper
// order. Group adjacent parts for display without renumbering gaps or letters.
function QuestionDirectory({ questions, active, onSelect }: {
  questions: PaperQuestion[]; active: PaperQuestion; onSelect: (question: PaperQuestion) => void;
}) {
  const directory = useRef<HTMLElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const list = directory.current, button = selected.current;
    if (!list || !button) return;
    const bounds = list.getBoundingClientRect(), item = button.getBoundingClientRect();
    if (item.top < bounds.top || item.bottom > bounds.bottom) {
      list.scrollTop += item.top - bounds.top - (list.clientHeight - item.height) / 2;
    }
  }, [active.id]);
  const groups: { title: string; parts: { node: PaperQuestion; label: string }[] }[] = [];
  for (const node of questions) {
    const match = node.title.match(/^(第.+?题)第(\d+|[a-z])小题$/i);
    const letter = node.title.match(/^([一二三四五六七八九十]+)-([a-z])$/i);
    const title = match?.[1] ?? (letter ? `第${letter[1]}题` : node.title);
    const label = match?.[2] ?? letter?.[2] ?? "";
    const previous = groups.at(-1);
    if (label && previous?.title === title && previous.parts[0].label) previous.parts.push({ node, label });
    else groups.push({ title, parts: [{ node, label }] });
  }
  return <nav className="paper-directory" aria-label="原卷题号" ref={directory}>
    {groups.map(({ title, parts }) => {
      const format = questionFormat(parts[0].node);
      const divided = Boolean(parts[0].label);
      return <div className="paper-section" key={parts[0].node.id}>
        {divided && <div className="paper-section-title">
          <strong>{title}</strong>
          {parts.every(({ node }) => questionFormat(node) === format) && <span>{format}</span>}
        </div>}
        <div className={divided ? "paper-parts" : undefined}>
          {parts.map(({ node, label }) => <button key={node.id} type="button"
            ref={node === active ? selected : undefined}
            aria-label={node.title} aria-current={node === active ? "step" : undefined}
            onClick={() => onSelect(node)}>
            {label || <><strong>{title}</strong><span>{format}</span></>}
          </button>)}
        </div>
      </div>;
    })}
  </nav>;
}

function PaperGraph({ document, onBack }: { document: LibraryDocument; onBack: () => void }) {
  const kind = "试卷";
  const questions = document.nodes.filter((node): node is PaperQuestion => node.kind === "question" || node.kind === "pdf-question");
  const questionsByTopic = new Map<string, PaperQuestion[]>();
  for (const node of questions) {
    const topics = new Set(node.question.topics.map((topic) => topic.trim()).filter(Boolean));
    if (topics.size === 0) topics.add("未标注知识点");
    for (const topic of topics) {
      const questions = questionsByTopic.get(topic);
      if (questions) questions.push(node);
      else questionsByTopic.set(topic, [node]);
    }
  }
  const topics = [...questionsByTopic.keys()];
  const [byNumber, setByNumber] = useState(false);
  const [selection, setSelection] = useState<{ topic: string; node?: string }>({ topic: "" });
  const activeTopic = questionsByTopic.has(selection.topic) ? selection.topic : topics[0] ?? "";
  const currentNodes = questionsByTopic.get(activeTopic) ?? [];
  const topicPage = Math.floor(topics.indexOf(activeTopic) / nodesPerPage);
  const shownTopics = topics.slice(topicPage * nodesPerPage, (topicPage + 1) * nodesPerPage);
  const node = currentNodes.find((item) => item.id === selection.node) ?? currentNodes[0];
  const nodePage = Math.floor(currentNodes.indexOf(node) / nodesPerPage);
  const shownNodes = currentNodes.slice(nodePage * nodesPerPage, (nodePage + 1) * nodesPerPage);
  const index = questions.indexOf(node);
  const y = (index: number, total: number) => (index + 1) * 100 / (total + 1);
  const branchY = y(shownTopics.indexOf(activeTopic), shownTopics.length);
  function selectQuestion(item: PaperQuestion) {
    const topic = currentNodes.includes(item) ? activeTopic : item.question.topics.map((name) => name.trim()).find(Boolean) ?? "未标注知识点";
    setSelection({ topic, node: item.id });
  }
  return <section aria-label={`${kind}知识图`} className="space-y-5">
    <Button variant="ghost" onClick={onBack}><ArrowLeft />返回{kind}</Button>
    <h2 className="break-words text-2xl font-semibold">{document.title}</h2>
    {document.sourceUrl && <a href={document.sourceUrl} target="_blank" rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 text-sm underline underline-offset-4">
      BYR Docs 来源 <ExternalLink className="size-4" aria-hidden="true" />
    </a>}
    {document.sourceNote && <p className="text-sm text-muted-foreground">{document.sourceNote}</p>}
    {document.archive && <section aria-label="试卷 PDF" className="divide-y rounded-xl border bg-card px-4">
      {document.archive.files.map((file) => <a key={file.id} href={practicePdfUrl(file.id)} target="_blank" rel="noopener noreferrer"
        className="flex min-h-14 items-center gap-3 py-3 text-sm hover:underline focus-visible:outline-2 focus-visible:outline-ring">
        <FileText className="size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 break-words font-medium">{file.label}</span>
        <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
      </a>)}
    </section>}
    {topics.length === 0 ? <p className="text-sm text-muted-foreground">{document.archive
      ? "这份试卷目前只收录了 PDF 原卷。" : "这份试卷暂时没有可查看的题目。"}</p> : <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="试卷浏览方式" className="paper-layout-toggle">
          <button type="button" aria-pressed={!byNumber} onClick={() => setByNumber(false)}>
            <Network size={16} aria-hidden="true" />按知识点
          </button>
          <button type="button" aria-pressed={byNumber} onClick={() => setByNumber(true)}>
            <ListOrdered size={17} aria-hidden="true" />按题号
          </button>
        </div>
        {byNumber ? <div role="group" aria-label="顺序翻题" className="flex items-center gap-1 text-sm">
          <Button variant="ghost" disabled={index === 0} onClick={() => selectQuestion(questions[index - 1])}><ChevronLeft />上一题</Button>
          <span className="tabular-nums text-muted-foreground" aria-live="polite">{index + 1} / {questions.length}</span>
          <Button variant="ghost" disabled={index === questions.length - 1} onClick={() => selectQuestion(questions[index + 1])}>下一题<ChevronRight /></Button>
        </div> : topics.length > nodesPerPage && <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
          跳到知识点
          <select className="min-h-10 min-w-0 max-w-full rounded-md border bg-background px-2" value={activeTopic}
            onChange={(event) => setSelection({ topic: event.target.value })}>
            {topics.map((topic) => <option key={topic}>{topic}</option>)}
          </select>
        </label>}
      </div>
      <div className={byNumber ? "paper-order-layout" : "library-graph-layout"}>
        {byNumber ? <>
          <QuestionDirectory questions={questions} active={node} onSelect={selectQuestion} />
          <label className="paper-jump">跳到题号
            <select value={node.id} onChange={(event) => selectQuestion(questions[event.target.selectedIndex])}>
              {questions.map((item) => <option key={item.id} value={item.id}>{item.title} · {questionFormat(item)}</option>)}
            </select>
          </label>
        </> : <div className="library-graph" role="group" aria-label="试卷、知识点与题目节点">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {shownTopics.map((topic, index) => <path key={topic} d={`M 13 50 C 24 50, 27 ${y(index, shownTopics.length)}, 48 ${y(index, shownTopics.length)}`} data-active={activeTopic === topic} />)}
            {shownNodes.map((item, index) => <path key={item.id} d={`M 48 ${branchY} C 67 ${branchY}, 69 ${y(index, shownNodes.length)}, 84 ${y(index, shownNodes.length)}`} data-active={node?.id === item.id} />)}
          </svg>
          <span className="library-node library-root" style={{ left: "13%", top: "50%" }}>{kind}</span>
          {shownTopics.map((topic, index) => <button type="button" className="library-node" key={topic} style={{ left: "48%", top: `${y(index, shownTopics.length)}%` }}
            aria-pressed={activeTopic === topic} title={topic} onClick={() => setSelection({ topic })}>
            <span className="line-clamp-2 whitespace-normal wrap-anywhere">{topic}</span>
          </button>)}
          {shownNodes.map((item, index) => <button key={item.id} type="button"
            className="library-node focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            style={{ left: "84%", top: `${y(index, shownNodes.length)}%` }} title={item.title}
            aria-pressed={node?.id === item.id} onClick={() => selectQuestion(item)}>
            <span className="line-clamp-2 whitespace-normal wrap-anywhere">{item.title}</span>
          </button>)}
        </div>}
        <article className="min-w-0 space-y-3 rounded-xl border bg-card p-5" aria-label="节点详情">
          <h3 aria-live="polite" className="break-words text-lg font-semibold">{node.title}</h3>
          <LibraryNodeContent key={node.id} node={node} />
        </article>
      </div>
      {!byNumber && currentNodes.length > nodesPerPage && <label className="flex items-center gap-2 text-sm">题目页
        <select className="min-h-10 rounded-md border bg-background px-2" value={nodePage}
          onChange={(event) => selectQuestion(currentNodes[Number(event.target.value) * nodesPerPage])}>
          {Array.from({ length: Math.ceil(currentNodes.length / nodesPerPage) }, (_, index) => <option key={index} value={index}>{index + 1}</option>)}
        </select>
      </label>}
    </>}
  </section>;
}
