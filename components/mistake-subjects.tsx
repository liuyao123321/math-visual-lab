import Image from "next/image";
import { ArrowUpRight } from "lucide-react";
import { mistakeSubject } from "@/lib/mistake-view";
import type { MistakeRecord } from "@/lib/math-schema";

const subjects = [
  { id: "calculus", title: "高等数学", tone: "forest", image: "calculus" },
  { id: "algebra", title: "线性代数", tone: "navy", image: "algebra" },
  { id: "probability", title: "概率统计", tone: "plum", image: "probability" },
  { id: "other", title: "其他科目", tone: "paper", image: null },
] as const;

export type MistakeSubjectId = (typeof subjects)[number]["id"];

function subjectId(record: MistakeRecord): MistakeSubjectId {
  switch (mistakeSubject(record.subject)) {
    case "高等数学": return "calculus";
    case "线性代数": return "algebra";
    case "概率统计":
    case "概率论":
    case "概率论与数理统计": return "probability";
    default: return "other";
  }
}

export function groupMistakes(all: readonly MistakeRecord[], visible: readonly MistakeRecord[]) {
  const groups = subjects.map((subject) => ({ ...subject, items: [] as MistakeRecord[] }));
  const byId = new Map(groups.map((group) => [group.id, group]));
  visible.forEach((item) => byId.get(subjectId(item))?.items.push(item));
  return groups.filter((group) => group.id !== "other" || all.some((item) => subjectId(item) === "other"));
}

export function MistakeSubjects({ groups, onOpen }: {
  groups: ReturnType<typeof groupMistakes>;
  onOpen: (id: MistakeSubjectId) => void;
}) {
  return (
    <section aria-label="按科目查看" className="mistake-subjects">
      {groups.map(({ id, title, tone, image, items }) => (
        <button type="button" key={id} className={`mistake-subject-entry mistake-card--${tone}`}
          data-subject={id} aria-label={`查看${title}错题`} onClick={() => onOpen(id)}>
          <span className="mistake-subject-heading">
            <span>{title}</span><ArrowUpRight size={19} aria-hidden="true" />
          </span>
          {image && <Image unoptimized src={`/mistakes/${image}.png`} alt="" width={726} height={291} decoding="async" />}
          <span className="mistake-subject-count">{items.length} 道错题</span>
          <span className="text-xs">{items.filter(item => item.mastery !== "mastered").length} 道待巩固</span>
        </button>
      ))}
    </section>
  );
}
