import { ArrowUpRight, BarChart3, BookOpen, BookOpenCheck, ClipboardList, Search } from "lucide-react";
import { renderFormula, splitMathText } from "@/lib/formula";
import { examples } from "@/lib/examples";
import papers from "@/data/practice/papers.json";
import { practiceQuestionText, questionSolveHref } from "@/lib/solve-links";
import "./home-feature-gallery.css";

const tangentStep = examples[1].steps[3];
const quadratic = examples[0];
const exam = papers[0].paper.questions[0];
const examParts = splitMathText(exam.question);

// These formulas are from the site's built-in examples. Only KaTeX output is used as HTML.
function PreviewFormula({ value, block = true }: { value: string; block?: boolean }) {
  let markup: string;
  try {
    markup = renderFormula(value, block);
  } catch {
    return <span>{value}</span>;
  }
  return <span className={block ? "feature-formula" : undefined} dangerouslySetInnerHTML={{ __html: markup }} />;
}

const features = [
  { id: "knowledge", title: "数学知识库", href: "/knowledge", icon: BookOpen, preview: KnowledgePreview },
  { id: "mistakes", title: "错题集", href: "/mistakes", icon: BookOpenCheck, preview: MistakesPreview },
  { id: "report", title: "学习报告", href: "/report", icon: BarChart3, preview: ReportPreview },
  { id: "practice", title: "专项模拟", href: "/practice", icon: ClipboardList, preview: PracticePreview },
];

function KnowledgePreview() {
  return <>
    <div className="feature-preview-toolbar">
      <span>查看教材</span><span>查看试卷</span><span className="feature-cue">检索</span>
    </div>
    <div className="feature-preview-field"><Search aria-hidden="true" />{exam.questionType}</div>
    <div className="feature-preview-result">
      <strong>{tangentStep.basis}</strong>
      <PreviewFormula value={tangentStep.formulas[0]} />
      <small>检索示例</small>
    </div>
  </>;
}

function MistakesPreview() {
  return <>
    <div className="feature-preview-field"><Search aria-hidden="true" />{quadratic.questionType}</div>
    <div className="feature-preview-result feature-mistake">
      <strong><a href={`/solve?example=${quadratic.id}`} className="underline underline-offset-4">{quadratic.normalizedQuestion}</a></strong>
      <small>错因 · {quadratic.commonMistakes[0]}</small>
      <div className="feature-preview-toolbar">
        <span>{quadratic.subject}</span>
        <span className="feature-status">已掌握</span>
      </div>
    </div>
  </>;
}

const reportTopics = [
  { title: "导数", count: 3 },
  { title: "函数零点", count: 2 },
  { title: "定积分", count: 1 },
];

function ReportPreview() {
  return <>
    <div className="feature-report-heading"><strong>薄弱知识点</strong><small>示例数据</small></div>
    <div className="feature-preview-chart">
      {reportTopics.map(({ title, count }) =>
        <div className="feature-chart-row" key={title}>
          <span>{title}</span><span className="feature-bar-track"><span className="feature-bar" style={{ width: `${count / 3 * 100}%` }} /></span><small>{count}</small>
        </div>
      )}
    </div>
    <small>按尚未掌握的错题数量排序</small>
  </>;
}

function PracticePreview() {
  return <>
    <div className="feature-preview-toolbar"><span className="feature-cue">匹配题型 · {exam.questionType}</span></div>
    <div className="feature-preview-result">
      <strong><a href={questionSolveHref(practiceQuestionText(exam))} aria-label={exam.question} className="underline underline-offset-4">{examParts.map(({ kind, value }, index) =>
        kind === "math" ? <PreviewFormula key={index} value={value} block={false} /> : value
      )}</a></strong>
      <div className="feature-practice-answer">
        <small>参考答案</small><PreviewFormula value={exam.answerLatex} />
      </div>
    </div>
  </>;
}

export function HomeFeatureGallery() {
  return (
    <section className="home-feature-gallery" aria-label="学习工具预览">
      <div className="feature-gallery-group">
        {features.map(({ id, title, href, icon: Icon, preview: Preview }) => (
          <article className="feature-gallery-card" key={id} data-feature={id}>
            <a href={href} aria-label={title} className="feature-card-title">
              <span className="feature-card-icon"><Icon aria-hidden="true" /></span>
              <h2>{title}</h2>
              <ArrowUpRight aria-hidden="true" className="feature-card-arrow" />
            </a>
            <div className="feature-card-preview"><Preview /></div>
          </article>
        ))}
      </div>
    </section>
  );
}
