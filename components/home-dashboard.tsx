import { HomeFormulaBackground } from "@/components/home-formula-background";
import { HomeFeatureGallery } from "@/components/home-feature-gallery";
import { questionSolveHref } from "@/lib/solve-links";
import "./home-dashboard.css";

const exampleQuestion = "求二次函数 $f(x)=x^2-4x+3$ 的零点和顶点，并结合函数图像说明。";

function HomeExample() {
  return (
    <figure className="home-example">
      <figcaption className="home-example-caption">
        <h2>求二次函数的零点和顶点</h2>
        <p className="home-example-equation"><i>f</i>(<i>x</i>) = <i>x</i><sup>2</sup> − 4<i>x</i> + 3</p>
      </figcaption>
      <svg className="home-example-plot" viewBox="0 0 330 190" aria-hidden="true" focusable="false">
        <path className="home-example-grid" d="M45 30H285 M45 62H285 M45 94H285 M45 158H285 M105 22V166 M225 22V166 M285 22V166" />
        <path className="home-example-axes" d="M22 126H306 M45 18V170" />
        <path className="home-example-guide" d="M165 22V158 M45 158H165" />
        <path className="home-example-curve" d="M45 30 Q165 286 285 30" />
        <g className="home-example-points">
          <circle cx="105" cy="126" r="4" /><circle cx="225" cy="126" r="4" /><circle cx="165" cy="158" r="4.5" />
        </g>
        <g className="home-example-ticks">
          <text x="38" y="141" textAnchor="end">0</text>
          <text x="105" y="146" textAnchor="middle">1</text>
          <text x="165" y="146" textAnchor="middle">2</text>
          <text x="225" y="146" textAnchor="middle">3</text>
          <text x="37" y="162" textAnchor="end">−1</text>
          <text x="311" y="131">x</text>
          <text x="41" y="14">y</text>
        </g>
      </svg>
      <div className="home-example-result">
        <dl>
          <div><dt>零点</dt><dd>1、3</dd></div>
          <div><dt>顶点</dt><dd>(2, −1)</dd></div>
        </dl>
        <a className="home-example-link" href={questionSolveHref(exampleQuestion)}>载入这道题</a>
      </div>
    </figure>
  );
}

export function HomeDashboard() {
  return (
    <main className="home-page w-full max-w-full overflow-x-hidden" aria-labelledby="home-heading">
      <HomeFormulaBackground />
      <section className="home-hero">
        <div className="home-hero-copy">
          <h1 id="home-heading" className="home-headline">
            大学数学<br />答疑与练习
          </h1>
          <div data-home-action className="home-action">
            <p className="home-description">高等数学、线性代数、概率统计。输入题目或拍照，查看分步解析。</p>
            <a href="/solve" className="home-start">开始答疑</a>
          </div>
        </div>
        <HomeExample />
      </section>
      <HomeFeatureGallery />
    </main>
  );
}
