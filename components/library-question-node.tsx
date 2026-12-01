import type { CSSProperties } from "react";
import { Eye } from "lucide-react";

export function LibraryQuestionNode({ title, href, style, selected, onPreview }: {
  title: string;
  href: string;
  style: CSSProperties;
  selected: boolean;
  onPreview: () => void;
}) {
  return <div className="library-node library-question-node" style={style} data-active={selected}>
    <a href={href} title={`${title} · 打开智能答疑`} className="library-question-node-link">{title}</a>
    <button type="button" aria-label={`预览 ${title}`} title="预览题目" aria-pressed={selected} onClick={onPreview}>
      <Eye className="size-4" aria-hidden="true" />
    </button>
  </div>;
}
