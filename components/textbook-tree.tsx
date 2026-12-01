"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LibraryQuestionNode } from "@/components/library-question-node";
import type { LibraryDocument, LibraryNode } from "@/lib/knowledge-library";
import { libraryQuestionHref } from "@/lib/solve-links";
import { textbookCardKinds } from "@/lib/textbook-cards";

const pageSize = 5;
const categories = ["knowledge", "example", "exercise"] as const;
const kinds = { definition: "定义", theorem: "定理", method: "方法", pitfall: "易错点", counterexample: "反例", excerpt: "摘录" } as const;
type Category = typeof categories[number];
type KnowledgeKind = keyof typeof kinds;
type Entry = { node: LibraryNode; category: Category; subtype: KnowledgeKind };

function indexTree(nodes: LibraryNode[]) {
  const sections = new Map<string, { title: string; entries: Entry[] }>();
  for (const node of nodes) {
    if (node.kind === "question" || node.kind === "pdf-question") continue;
    const source = node.kind === "card" ? node.card.source : undefined;
    const key = source && "kind" in source && (source.kind === "textbook_pdf" || source.kind === "textbook_docx") && node.kind === "card" ? node.card.sourceId : node.group;
    const section = sections.get(key) ?? { title: node.group, entries: [] };
    const category = node.kind === "personal" ? node.category : source && "category" in source ? source.category : undefined;
    section.entries.push({ node, category: category ?? "knowledge", subtype: node.kind === "card" ? node.card.kind : "excerpt" });
    sections.set(key, section);
  }
  return sections;
}

function Pagination({ label, length, value, onChange }: { label: string; length: number; value: number; onChange: (page: number) => void }) {
  const pages = Math.ceil(length / pageSize);
  if (pages < 2) return null;
  return <label className="library-tree-pagination">{label}<select value={value} onChange={(event) => onChange(Number(event.target.value))}>
    {Array.from({ length: pages }, (_, index) => <option key={index} value={index}>{index + 1} / {pages}</option>)}
  </select></label>;
}

const y = (index: number, count: number) => (index + 1) * 100 / (count + 1);
const position = (index: number, count: number) => ({ "--tree-y": y(index, count) + "%" }) as CSSProperties;
const line = (x1: number, y1: number, x2: number, y2: number) => {
  const control = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${control} ${y1}, ${control} ${y2}, ${x2} ${y2}`;
};
export function TextbookTree({ document, onBack, renderNode }: { document: LibraryDocument; onBack: () => void; renderNode: (node: LibraryNode) => ReactNode }) {
  const sections = indexTree(document.nodes);
  const ids = [...sections.keys()];
  const [selection, setSelection] = useState<{ section?: string; category?: Category; subtype?: KnowledgeKind; node?: string; sectionPage: number; nodePage: number }>({ sectionPage: 0, nodePage: 0 });
  const sectionId = sections.has(selection.section ?? "") ? selection.section! : ids[0];
  const section = sections.get(sectionId);
  const entries = section?.entries ?? [];
  const branches = categories.filter((category) => category !== "exercise" || entries.some((entry) => entry.category === category));
  const category = selection.category ?? branches.find((branch) => entries.some((entry) => entry.category === branch)) ?? "knowledge";
  const categoryEntries = entries.filter((entry) => entry.category === category);
  const subtypes = category === "knowledge" ? (Object.keys(kinds) as KnowledgeKind[]).filter((type) => categoryEntries.some((entry) => entry.subtype === type)) : [];
  const subtype = selection.subtype ?? subtypes[0];
  const leaves = category === "knowledge" ? categoryEntries.filter((entry) => entry.subtype === subtype) : categoryEntries;
  const shownSections = ids.slice(selection.sectionPage * pageSize, (selection.sectionPage + 1) * pageSize);
  const shownLeaves = leaves.slice(selection.nodePage * pageSize, (selection.nodePage + 1) * pageSize);
  const selected = (shownLeaves.find(({ node }) => node.id === selection.node) ?? shownLeaves[0])?.node;
  const sectionY = y(shownSections.indexOf(sectionId), shownSections.length);
  const categoryY = y(branches.indexOf(category), branches.length);
  const subtypeY = y(subtype ? subtypes.indexOf(subtype) : 0, subtypes.length);
  function chooseSection(id: string, page = selection.sectionPage) { setSelection({ section: id, sectionPage: page, nodePage: 0 }); }
  return <section aria-label="教材知识图" className="space-y-5">
    <Button variant="ghost" onClick={onBack}><ArrowLeft />返回教材</Button>
    <div><h2 className="break-words text-2xl font-semibold">{document.title}</h2><p className="mt-1 text-sm text-muted-foreground">{document.description}</p></div>
    {!section ? <p className="rounded-xl border p-5 text-muted-foreground">这份教材暂时没有已收录的知识卡。</p> : <>
      <div className="library-graph library-tree" role="group" aria-label="教材、章节、分类和卡片">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {shownSections.map((id, index) => <path key={id} d={line(6, 50, 24, y(index, shownSections.length))} data-active={sectionId === id} />)}
          {branches.map((branch, index) => <path key={branch} d={line(24, sectionY, 46, y(index, branches.length))} data-active={category === branch} />)}
          {subtypes.map((type, index) => <path key={type} d={line(46, categoryY, 62, y(index, subtypes.length))} data-active={subtype === type} />)}
          {shownLeaves.map(({ node }, index) => <path key={node.id} d={line(subtypes.length ? 62 : 46, subtypes.length ? subtypeY : categoryY, 85, y(index, shownLeaves.length))} data-active={selected?.id === node.id} />)}
        </svg>
        <div className="library-tree-column" data-column="root"><span className="library-node library-root" style={position(0, 1)}>教材</span></div>
        <div className="library-tree-column" data-column="sections" role="group" aria-label="章节">
          {shownSections.map((id, index) => <button key={id} type="button" className="library-node" style={position(index, shownSections.length)}
            title={sections.get(id)?.title} aria-pressed={sectionId === id} onClick={() => chooseSection(id)}>{sections.get(id)?.title}</button>)}
        </div>
        <div className="library-tree-column" data-column="categories" role="group" aria-label="条目分类">
          {branches.map((branch, index) => <button key={branch} type="button" className="library-node" style={position(index, branches.length)}
            aria-pressed={category === branch} onClick={() => setSelection({ section: sectionId, sectionPage: selection.sectionPage, category: branch, nodePage: 0 })}>{textbookCardKinds[branch]}</button>)}
        </div>
        {!!subtypes.length && <div className="library-tree-column" data-column="subtypes" role="group" aria-label="知识点类型">
          {subtypes.map((type, index) => <button key={type} type="button" className="library-node" style={position(index, subtypes.length)}
            aria-pressed={subtype === type} onClick={() => setSelection({ section: sectionId, sectionPage: selection.sectionPage, category, subtype: type, nodePage: 0 })}>{kinds[type]}</button>)}
        </div>}
        <div className="library-tree-column" data-column="leaves" role="group" aria-label="卡片">
          {shownLeaves.map(({ node }, index) => {
            const href = libraryQuestionHref(node);
            const style = position(index, shownLeaves.length);
            const select = () => setSelection({ ...selection, node: node.id });
            return href ? <LibraryQuestionNode key={node.id} title={node.title} href={href} style={style} selected={selected?.id === node.id} onPreview={select} />
              : <button key={node.id} type="button" className="library-node" style={style} title={node.title} aria-pressed={selected?.id === node.id} onClick={select}>{node.title}</button>;
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 empty:hidden">
        <Pagination label="章节页" length={ids.length} value={selection.sectionPage} onChange={(page) => chooseSection(ids[page * pageSize], page)} />
        <Pagination label="卡片页" length={leaves.length} value={selection.nodePage} onChange={(page) => setSelection({ ...selection, node: undefined, nodePage: page })} />
      </div>
      <article className="min-w-0 space-y-3 rounded-xl border bg-card p-5" aria-label="节点详情">
        {selected ? <><p className="text-xs text-muted-foreground">{section.title}</p><h3 className="break-words text-lg font-semibold">{selected.title}</h3>{renderNode(selected)}</>
          : <p className="text-sm text-muted-foreground">本节尚未收录{textbookCardKinds[category]}。</p>}
      </article>
    </>}
  </section>;
}
