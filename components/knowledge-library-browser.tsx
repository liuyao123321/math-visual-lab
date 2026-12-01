"use client";

import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, ExternalLink, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MathFormula, MathText } from "@/components/math-formula";
import { KnowledgeCard } from "@/components/knowledge-evidence";
import type { LibraryDocument, LibraryNode } from "@/lib/knowledge-library";
import { practiceOptionIds } from "@/lib/practice-schema";
import { practicePdfUrl } from "@/lib/practice-archive";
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
    const { format, points, stem, options, topics, sourceNote, pages } = node.question;
    return <div className="space-y-3 text-sm leading-7">
      <p className="text-xs text-muted-foreground">{format}{points && ` · ${points} 分`}</p>
      <a href={href} aria-label={`打开智能答疑：${node.title}`} className={`${questionLinkClass} whitespace-pre-wrap break-words`}><MathText value={stem} /></a>
      {options && <ul className="space-y-1">
        {options.map((option, index) => <li key={practiceOptionIds[index]}>{practiceOptionIds[index]}. <MathText value={option} /></li>)}
      </ul>}
      <p className="text-xs text-muted-foreground"><span className="font-medium text-foreground">考查知识点</span>　{topics.join(" · ")}</p>
      {sourceNote && <p className="rounded-lg border p-2 text-xs text-muted-foreground"><MathText value={sourceNote} /></p>}
      {node.pdfUrl && <a href={node.pdfUrl} target="_blank" rel="noopener noreferrer"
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

export function LibraryShelf({ documents, kind, onOpen }: {
  documents: LibraryDocument[]; kind: "教材" | "试卷"; onOpen: (id: string) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(0);
  const active = Math.min(cursor, documents.length - 1);
  const Icon = kind === "教材" ? BookOpen : FileText;
  function move(offset: number) {
    const track = rail.current;
    const cover = track?.querySelectorAll("button")[active + offset];
    if (track && cover) {
      const left = cover.offsetLeft + cover.offsetWidth / 2 - track.clientWidth / 2;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      track.scrollTo({ left, behavior: reduced ? "instant" : "smooth" });
    }
  }
  if (!documents.length) return <p className="rounded-xl border p-6 text-sm text-muted-foreground">这里还没有已收录的{kind}。</p>;
  return <section aria-label={`${kind}封面书架`} className="library-shelf" data-kind={kind === "教材" ? "textbook" : "paper"}>
    <div className="library-shelf-bar">
      <h2 className="text-xl font-semibold">{kind} <span className="ml-2 text-sm font-normal text-muted-foreground">{documents.length} 份</span></h2>
      <div className="flex gap-2">
        <Button variant="outline" size="icon" onClick={() => move(-1)} disabled={active <= 0} aria-label={`上一份${kind}`}><ArrowLeft /></Button>
        <Button variant="outline" size="icon" onClick={() => move(1)} disabled={active >= documents.length - 1} aria-label={`下一份${kind}`}><ArrowRight /></Button>
      </div>
    </div>
    <div ref={rail} className="library-rail" onScroll={(event) => {
      const track = event.currentTarget;
      const center = track.scrollLeft + track.clientWidth / 2;
      const nearest = Array.from(track.querySelectorAll("button")).reduce((best, cover, index) => {
        const distance = Math.abs(cover.offsetLeft + cover.offsetWidth / 2 - center);
        return distance < best.distance ? { index, distance } : best;
      }, { index: 0, distance: Infinity });
      setCursor(nearest.index);
    }}>
      {documents.map((doc, index) => <button key={doc.id} type="button" className="library-cover"
        data-active={index === active} data-tone={index % 3} onFocus={() => setCursor(index)} onClick={() => onOpen(doc.id)}>
        <span className="flex items-center justify-between gap-2 text-xs"><Icon size={19} aria-hidden="true" />{doc.personal ? "本地" : doc.archive ? "PDF" : "内置"}</span>
        <span className="library-cover-title">{doc.title}</span>
        <span className="text-xs">{doc.subject} · {doc.archive && !doc.nodes.length ? `${doc.archive.files.length} 份文件`
          : kind === "试卷" ? `${doc.nodes.length} 道题` : `${doc.publishedCount ?? doc.nodes.length} 个节点`}</span>
        {doc.coverUrl && (
          // The book title remains the accessible name and the visible fallback.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={doc.coverUrl} alt="" loading="lazy" decoding="async" className="library-cover-image"
            onError={(event) => { event.currentTarget.hidden = true; }} />
        )}
      </button>)}
    </div>
  </section>;
}

const nodesPerPage = 5;
export function LibraryGraph({ document, kind, onBack, initialSection }: {
  document: LibraryDocument; kind: "教材" | "试卷"; onBack: () => void; initialSection?: string;
}) {
  if (kind === "教材") return <TextbookChapterReader document={document} initialSection={initialSection} onBack={onBack} />;
  return <PaperGraph document={document} onBack={onBack} />;
}

function PaperGraph({ document, onBack }: { document: LibraryDocument; onBack: () => void }) {
  const kind = "试卷";
  const questionsByTopic = new Map<string, LibraryNode[]>();
  for (const node of document.nodes) {
    if (node.kind !== "question" && node.kind !== "pdf-question") continue;
    const topics = new Set(node.question.topics.map((topic) => topic.trim()).filter(Boolean));
    if (topics.size === 0) topics.add("未标注知识点");
    for (const topic of topics) {
      const questions = questionsByTopic.get(topic);
      if (questions) questions.push(node);
      else questionsByTopic.set(topic, [node]);
    }
  }
  const topics = [...questionsByTopic.keys()];
  const [selection, setSelection] = useState<{ topic: string; node?: string; nodePage: number }>({ topic: "", nodePage: 0 });
  const activeTopic = questionsByTopic.has(selection.topic) ? selection.topic : topics[0] ?? "";
  const currentNodes = questionsByTopic.get(activeTopic) ?? [];
  const topicPage = Math.floor(topics.indexOf(activeTopic) / nodesPerPage);
  const shownTopics = topics.slice(topicPage * nodesPerPage, (topicPage + 1) * nodesPerPage);
  const shownNodes = currentNodes.slice(selection.nodePage * nodesPerPage, (selection.nodePage + 1) * nodesPerPage);
  const node = shownNodes.find((item) => item.id === selection.node) ?? shownNodes[0];
  const y = (index: number, total: number) => (index + 1) * 100 / (total + 1);
  const branchY = y(shownTopics.indexOf(activeTopic), shownTopics.length);
  function selectTopic(topic: string) {
    setSelection({ topic, nodePage: 0 });
  }
  return <section aria-label={`${kind}知识图`} className="space-y-5">
    <Button variant="ghost" onClick={onBack}><ArrowLeft />返回{kind}</Button>
    <h2 className="break-words text-2xl font-semibold">{document.title}</h2>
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
      {topics.length > nodesPerPage && <label className="flex flex-wrap items-center gap-2 text-sm">
        跳到知识点
        <select className="min-h-10 min-w-0 max-w-full rounded-md border bg-background px-2" value={activeTopic}
          onChange={(event) => selectTopic(event.target.value)}>
          {topics.map((topic) => <option key={topic}>{topic}</option>)}
        </select>
      </label>}
      <div className="library-graph-layout">
        <div className="library-graph" role="group" aria-label="试卷、知识点与题目节点">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {shownTopics.map((topic, index) => <path key={topic} d={`M 13 50 C 24 50, 27 ${y(index, shownTopics.length)}, 48 ${y(index, shownTopics.length)}`} data-active={activeTopic === topic} />)}
            {shownNodes.map((item, index) => <path key={item.id} d={`M 48 ${branchY} C 67 ${branchY}, 69 ${y(index, shownNodes.length)}, 84 ${y(index, shownNodes.length)}`} data-active={node?.id === item.id} />)}
          </svg>
          <span className="library-node library-root" style={{ left: "13%", top: "50%" }}>{kind}</span>
          {shownTopics.map((topic, index) => <button type="button" className="library-node" key={topic} style={{ left: "48%", top: `${y(index, shownTopics.length)}%` }}
            aria-pressed={activeTopic === topic} title={topic} onClick={() => selectTopic(topic)}>
            <span className="line-clamp-2 whitespace-normal wrap-anywhere">{topic}</span>
          </button>)}
          {shownNodes.map((item, index) => <button key={item.id} type="button"
            className="library-node focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            style={{ left: "84%", top: `${y(index, shownNodes.length)}%` }} title={item.title}
            aria-pressed={node?.id === item.id} onClick={() => setSelection({ topic: activeTopic, nodePage: selection.nodePage, node: item.id })}>
            <span className="line-clamp-2 whitespace-normal wrap-anywhere">{item.title}</span>
          </button>)}
        </div>
        <article className="min-w-0 space-y-3 rounded-xl border bg-card p-5" aria-label="节点详情">
          <h3 className="break-words text-lg font-semibold">{node?.title ?? "选择节点"}</h3>
          {node && <LibraryNodeContent node={node} />}
        </article>
      </div>
      {currentNodes.length > nodesPerPage && <label className="flex items-center gap-2 text-sm">题目页
        <select className="min-h-10 rounded-md border bg-background px-2" value={selection.nodePage}
          onChange={(event) => setSelection({ topic: activeTopic, nodePage: Number(event.target.value) })}>
          {Array.from({ length: Math.ceil(currentNodes.length / nodesPerPage) }, (_, index) => <option key={index} value={index}>{index + 1}</option>)}
        </select>
      </label>}
    </>}
  </section>;
}
