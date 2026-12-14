"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ChevronDown, GitBranch, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MathFormula, MathText } from "@/components/math-formula";
import type { LibraryDocument } from "@/lib/knowledge-library";
import { textbookReading, textbookRelations, textbookSearch, textbookSectionGroups, type TextbookEntry } from "@/lib/textbook-reading";
import { textbookCardId, textbookGraphHref } from "@/lib/textbook-links";
import { readReadingPosition, saveReadingPosition } from "@/lib/reading-position";
import "./textbook-chapter-reader.css";

type Reading = ReturnType<typeof textbookReading>;
type ReadingSection = Reading["sections"][number];
type ReaderTarget = { id: string; formula?: number };

const kindLabels = {
  definition: "定义", theorem: "定理", method: "方法", pitfall: "易错点", counterexample: "反例", excerpt: "摘录",
};
const relationLabels = {
  prerequisite: "前置知识", justification: "依据", application: "应用", contrast: "辨析", alternative: "另一种方法",
  requires: "前置知识", uses: "用到", special_case_of: "特例", generalizes: "推广自", alternative_to: "另一种方法",
  contrasts_with: "辨析", parallel_treatment: "相近表述", illustrates: "说明", counterexample_to_converse: "逆命题反例",
};
const formulaId = (id: string, index: number) => id + "-formula-" + index;

function reveal(element: HTMLElement) {
  const detail = (element.closest("article") ?? element).querySelector<HTMLDetailsElement>("details[data-question]");
  if (detail) detail.open = true;
  element.focus({ preventScroll: true });
  element.scrollIntoView?.({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}

function Relations({ entry, section, reading, jump, label }: {
  entry: TextbookEntry; section: ReadingSection; reading: Reading; jump: (target: ReaderTarget) => void; label: string;
}) {
  const [open, setOpen] = useState(false);
  const relations = open ? textbookRelations(entry, section, reading) : null;
  return <details className="chapter-relations" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{label === "查看关系" && <GitBranch size={14} aria-hidden="true" />}{label}</summary>
    {relations && <div className="chapter-relation-map">
      {relations.verified.length > 0 && <ul aria-label="已核对的关系">
        {relations.verified.map(({ entry: target, relation, rationale }) => <li key={target.id}>
          <span>{relationLabels[relation]}</span><div>
            <button type="button" onClick={() => jump({ id: target.id })}>{target.title}</button>
            {rationale && <p className="chapter-relation-rationale"><MathText value={rationale} /></p>}
          </div>
        </li>)}
      </ul>}
      {relations.sameSection.length > 0 && <div role="group" aria-label="同节条目">
        <p className="chapter-relation-label">同节</p>
        <ul>{relations.sameSection.map((target) => <li key={target.id}>
          <button type="button" onClick={() => jump({ id: target.id })}>{target.title}</button>
        </li>)}</ul>
      </div>}
      {!relations.verified.length && !relations.sameSection.length && <p>本节暂无可跳转的相关条目。</p>}
    </div>}
  </details>;
}

function Entry({ entry, section, reading, jump, grouped }: {
  entry: TextbookEntry; section: ReadingSection; reading: Reading;
  jump: (target: ReaderTarget) => void; grouped: boolean;
}) {
  const question = entry.category !== "knowledge";
  const graphCard = textbookCardId(entry.id);
  const Heading = grouped ? "h5" : "h4";
  const titleId = entry.id + "-title";
  const content = <div className="chapter-entry-content">
    <p className="chapter-statement"><MathText value={entry.statement} /></p>
    {entry.formulas.length > 0 && <div className="chapter-formulas">
      {entry.formulas.map((formula, index) => <div key={index} id={formulaId(entry.id, index)} tabIndex={-1}
        className="chapter-formula-target"><MathFormula value={formula} /></div>)}
    </div>}
    {entry.conditions.length > 0 && <div className="chapter-conditions">
      <p className="font-semibold">适用条件</p>
      <ul>{entry.conditions.map((condition, index) => <li key={index}><MathText value={condition} /></li>)}</ul>
    </div>}
    {entry.pitfalls.map((pitfall, index) => <p key={index} className="chapter-pitfall"><MathText value={pitfall} /></p>)}
    {entry.href && <a className="chapter-action-link" href={entry.href}>打开智能答疑 <ArrowRight size={15} aria-hidden="true" /></a>}
  </div>;
  return <article id={entry.id} aria-labelledby={titleId} tabIndex={-1} className="chapter-entry" data-category={entry.category}>
    {question ? <details data-question>
      <summary><Heading>
        <span className="chapter-entry-kind">{entry.category === "example" ? "例题" : "课后题"}</span>
        <span id={titleId}>{entry.title}</span><ChevronDown aria-hidden="true" size={17} />
      </Heading></summary>
      {content}
    </details> : <>
      <div className="chapter-entry-heading"><span className="chapter-entry-kind">{kindLabels[entry.kind]}</span><Heading id={titleId}>{entry.title}</Heading></div>
      {content}
    </>}
    <footer className="chapter-entry-footer">
      <span>{entry.origin}</span>
      {graphCard && <a href={textbookGraphHref(graphCard)} className="chapter-graph-link">
        <GitBranch size={14} aria-hidden="true" />查看关系
      </a>}
      {!question && <Relations entry={entry} section={section} reading={reading} jump={jump} label={graphCard ? "本书关联" : "查看关系"} />}
    </footer>
  </article>;
}

export function TextbookChapterReader({ document, initialSection, initialEntry, onBack, actions }: {
  document: LibraryDocument; initialSection?: string; initialEntry?: string; onBack: () => void; actions?: ReactNode;
}) {
  const reading = useMemo(() => textbookReading(document), [document]);
  const search = useMemo(() => textbookSearch(reading), [reading]);
  const { sections, chapters, entries } = reading;
  const [bookmark] = useState(() => initialSection || initialEntry ? null : readReadingPosition(document.id));
  const initialTarget = entries.get(initialEntry ?? bookmark?.entry ?? "");
  const initialIndex = initialTarget?.sectionIndex ?? Math.max(0, sections.findIndex(({ id }) => id === initialSection));
  const [selection, setSelection] = useState(() => sections[initialIndex]?.id);
  const [expandedChapter, setExpandedChapter] = useState<string | undefined>(() => sections[initialIndex]?.chapter);
  const [indexMode, setIndexMode] = useState<"formulas" | "examples">("formulas");
  const [showContents, setShowContents] = useState(false);
  const [showIndex, setShowIndex] = useState(false);
  const [query, setQuery] = useState("");
  const pendingJump = useRef<string | null>(initialTarget?.entry.id ?? null);
  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const index = Math.max(0, sections.findIndex(({ id }) => id === selection));
  const section = sections[index];
  const groups = useMemo(() => section ? textbookSectionGroups(section.entries) : [], [section]);
  const ordered = groups.flatMap(({ entries }) => entries);
  const formulaGroups = groups.flatMap((group) => {
    const items = group.entries.filter((entry) => entry.category === "knowledge" && entry.formulas.length);
    if (!items.length) return [];
    return group.title ? [{ title: group.title, items }] : items.map((entry) => ({ title: entry.title, items: [entry] }));
  });
  const examples = ordered.filter(({ category }) => category !== "knowledge").map(({ id, title }) => ({ id, label: title }));
  const matches = search(query);

  function show(targetId: string) {
    const target = targetId ? window.document.getElementById(targetId) : heading.current;
    if (target && root.current?.contains(target)) reveal(target);
  }
  function choose(next: number, targetId = "") {
    setShowContents(false);
    setShowIndex(false);
    setExpandedChapter(sections[next].chapter);
    if (next === index) {
      // Let a mobile disclosure close before measuring where to scroll.
      requestAnimationFrame(() => show(targetId));
    } else {
      pendingJump.current = targetId;
      setSelection(sections[next].id);
    }
  }
  function jump({ id, formula }: ReaderTarget) {
    const target = entries.get(id);
    if (target) {
      saveReadingPosition(document.id, { entry: id, section: document.personal ? undefined : sections[target.sectionIndex].id });
      choose(target.sectionIndex, formula === undefined ? id : formulaId(id, formula));
    }
  }
  const firstEntry = section?.entries[0]?.id;
  const sectionId = section?.id;
  useEffect(() => {
    if (!firstEntry || !sectionId || !root.current) return;
    const remember = (entry: string) => saveReadingPosition(document.id, {
      entry, section: document.personal ? undefined : sectionId,
    });
    remember(pendingJump.current?.replace(/-formula-\d+$/, "") || firstEntry);
    if (typeof IntersectionObserver === "undefined") return;
    // Track the card crossing the reading line, without a scroll handler.
    const line = Math.round(window.innerHeight * .35);
    const observer = new IntersectionObserver((changes) => {
      const current = changes.find((item) => item.isIntersecting);
      if (current) remember(current.target.id);
    }, { rootMargin: "-" + line + "px 0px -" + (window.innerHeight - line - 1) + "px 0px" });
    root.current.querySelectorAll("article.chapter-entry").forEach((entry) => observer.observe(entry));
    return () => observer.disconnect();
  }, [document.id, document.personal, firstEntry, sectionId]);
  useEffect(() => {
    const target = pendingJump.current;
    if (target === null) return;
    pendingJump.current = null;
    show(target);
  }, [section?.id]);
  useEffect(() => {
    const header = window.document.querySelector(".site-header");
    const reader = root.current;
    if (!header || !reader) return;
    const measure = () => reader.style.setProperty("--chapter-header-height", header.getBoundingClientRect().height + "px");
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  return <section ref={root} className="chapter-reader" aria-label="教材阅读">
    <div className="chapter-toolbar">
      <Button variant="ghost" onClick={onBack}><ArrowLeft />返回教材</Button>
      {actions}
    </div>
    <header className="chapter-header">
      <h2>{document.title}</h2>
      <span className="chapter-coverage">已收录 {sections.length} 节 · {entries.size} 条</span>
    </header>
    {initialEntry && !initialTarget && <p role="status" className="chapter-empty">本书找不到链接所指的条目。</p>}
    {!section ? <p className="chapter-empty">这份教材暂时没有已收录的内容。</p> : <div className="chapter-layout">
      <aside className="chapter-left" aria-label="目录与查找">
        <button type="button" className="chapter-mobile-toggle chapter-contents-toggle" aria-controls="chapter-contents"
          aria-expanded={showContents} onClick={() => setShowContents(!showContents)}>本书目录与查找 <ChevronDown size={17} aria-hidden="true" /></button>
        <div id="chapter-contents" className="chapter-contents" data-open={showContents}>
          <div className="chapter-search">
            <label htmlFor="chapter-search">本书查找</label>
            <div><Search size={16} aria-hidden="true" /><input id="chapter-search" type="search" value={query}
              placeholder="搜索本书内容" onChange={(event) => setQuery(event.target.value)} /></div>
            {query.trim() && <div className="chapter-search-results">
              {matches.length ? <ul>{matches.map(({ entry, sectionIndex }) => <li key={entry.id}>
                <button type="button" onClick={() => jump({ id: entry.id })}>
                  {entry.title}<small>{sections[sectionIndex].id}</small>
                </button>
              </li>)}</ul> : <p role="status">本书未找到相关条目。</p>}
            </div>}
          </div>
          <nav aria-label="本书目录" className="chapter-directory">
            <h3>本书目录</h3>
            {[...chapters].map(([chapter, indices], chapterIndex) => <div key={chapter}>
              <button type="button" className="chapter-directory-title" aria-controls={"chapter-directory-" + chapterIndex}
                aria-expanded={expandedChapter === chapter} data-current={section.chapter === chapter}
                onClick={() => setExpandedChapter(expandedChapter === chapter ? undefined : chapter)}>
                {chapter}<ChevronDown size={14} aria-hidden="true" />
              </button>
              <ul id={"chapter-directory-" + chapterIndex} hidden={expandedChapter !== chapter}>
                {indices.map((sectionIndex) => <li key={sections[sectionIndex].id}>
                  <button type="button" aria-current={sectionIndex === index ? "location" : undefined}
                    onClick={() => choose(sectionIndex)}>{sections[sectionIndex].title}</button>
                </li>)}
              </ul>
            </div>)}
          </nav>
        </div>
      </aside>
      <aside className="chapter-right" aria-label="本节速查">
        <button type="button" className="chapter-mobile-toggle chapter-index-toggle" aria-controls="chapter-index"
          aria-expanded={showIndex} onClick={() => setShowIndex(!showIndex)}>本节速查 <ChevronDown size={17} aria-hidden="true" /></button>
        <div id="chapter-index" className="chapter-index" data-open={showIndex}>
          <div role="group" aria-label="速查内容" className="chapter-index-controls">
            <button type="button" aria-pressed={indexMode === "formulas"} onClick={() => setIndexMode("formulas")}>公式速查</button>
            <button type="button" aria-pressed={indexMode === "examples"} onClick={() => setIndexMode("examples")}>例题与习题</button>
          </div>
          <div key={section.id + indexMode} className="chapter-index-items">
            {indexMode === "formulas" ? formulaGroups.map(({ title, items }, i) => {
              const count = items.reduce((sum, entry) => sum + entry.formulas.length, 0);
              return <details className="formula-group" key={items[0].id} open={i === 0 || formulaGroups.length <= 3}>
                <summary><ChevronDown size={14} aria-hidden="true" /><span>{title}</span><small>{count}</small></summary>
                {items.map((entry) => <div key={entry.id}>
                  {entry.title !== title && <h4>{entry.title}</h4>}
                  {entry.formulas.map((value, formula) => <button type="button" key={formula}
                    aria-label={entry.title + " · 公式 " + (formula + 1)}
                    onClick={() => jump({ id: entry.id, formula })}>
                    <MathFormula value={value} block={false} />
                    <ArrowDown size={13} aria-hidden="true" />
                  </button>)}
                </div>)}
              </details>;
            }) : examples.map((target) => <button key={target.id} type="button" onClick={() => jump(target)}>
              <span>{target.label}</span><ArrowDown size={13} aria-hidden="true" />
            </button>)}
            {!(indexMode === "formulas" ? formulaGroups : examples).length && <p role="status">本节暂无{indexMode === "formulas" ? "独立公式" : "例题或习题"}。</p>}
          </div>
        </div>
      </aside>
      <div className="chapter-body">
        <header className="chapter-section-heading">
          <h3 tabIndex={-1} ref={heading}>{section.title}</h3>
          {section.chapter !== "其他内容" && section.chapter !== section.title && <p>{section.chapter}</p>}
          {groups.some(({ title }) => !!title) && <nav className="chapter-group-index" aria-label="本节知识点">
            {groups.map(({ title }, groupIndex) => <a href={"#chapter-topic-" + groupIndex} key={title}>{title}</a>)}
          </nav>}
        </header>
        {groups.map(({ title, entries }, groupIndex) => <section key={title} className="chapter-topic" id={"chapter-topic-" + groupIndex}>
          {title && <h4 className="chapter-topic-heading">{title}</h4>}
          {entries.map((entry) => <Entry key={entry.id} entry={entry} section={section} reading={reading} jump={jump} grouped={!!title} />)}
        </section>)}
        <nav aria-label="切换小节" className="chapter-section-footer">
          {index > 0 && <Button variant="outline" onClick={() => choose(index - 1)}><ArrowLeft />上一节</Button>}
          {index + 1 < sections.length && <Button variant="outline" onClick={() => choose(index + 1)}>下一节<ArrowRight /></Button>}
        </nav>
      </div>
    </div>}
  </section>;
}
