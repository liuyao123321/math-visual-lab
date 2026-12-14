import { MathFormula, MathText } from "@/components/math-formula";

export function SolutionAnswer({ latex, text, title = "最终答案", derivationHref }: {
  latex?: string;
  text?: string;
  title?: string;
  derivationHref?: string;
}) {
  return (
    <section className="solve-answer" aria-label={title}>
      <div className="solve-answer-header">
        <h3>{title}</h3>
        {derivationHref && <a href={derivationHref}>查看推导</a>}
      </div>
      {latex?.trim() && <MathFormula value={latex} />}
      {text?.trim() && <p className="solve-answer-text"><MathText value={text} /></p>}
    </section>
  );
}
