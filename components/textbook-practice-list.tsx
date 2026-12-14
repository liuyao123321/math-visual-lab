import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { TextbookPracticeQuestion } from "@/lib/textbook-practice";
import "./textbook-practice-list.css";

export function TextbookPracticeList({ questions }: { questions?: readonly TextbookPracticeQuestion[] }) {
  if (!questions?.length) return null;
  return <section className="textbook-practice-list" aria-label="关联真题">
    <h2>关联真题</h2>
    <ul>{questions.map((question) => <li key={question.key}>
      <p className="textbook-practice-paper">{question.paperTitle}</p>
      <p className="textbook-practice-question">{question.questionTitle} · {question.format}</p>
      <p className="textbook-practice-reason">{question.rationale}</p>
      <div className="textbook-practice-actions">
        <Link href={question.solveHref} prefetch={false} aria-label={`练习原题：${question.paperTitle} ${question.questionTitle}`}>
          练习原题<ArrowUpRight size={14} aria-hidden="true" />
        </Link>
        {question.pdfHref && <a href={question.pdfHref} target="_blank" rel="noreferrer"
          aria-label={`查看原卷 PDF（新标签页）：${question.paperTitle} ${question.questionTitle}`}>
          原卷 PDF<ArrowUpRight size={14} aria-hidden="true" />
        </a>}
      </div>
    </li>)}</ul>
  </section>;
}
