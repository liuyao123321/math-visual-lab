import { HomeFeatureGalleryMotion } from "./home-feature-gallery-motion";
import "./home-feature-gallery.css";

const features = [
  { id: "knowledge", title: "数学知识库", href: "/knowledge", description: "查教材、试卷和知识点之间的关系。" },
  { id: "mistakes", title: "错题集", href: "/mistakes", description: "重做收藏的题目，回看错因和笔记。" },
  { id: "report", title: "学习报告", href: "/report", description: "回顾你的学习记录和近期进展。" },
  { id: "practice", title: "专项模拟", href: "/practice", description: "按知识点或近期答疑记录做一组四选一练习。" },
] as const;

const textbookCovers = [
  "db-book-engineering-analysis-1",
  "db-book-linear-algebra-geometry",
  "db-book-probability-statistics-5",
];

const activityPreview = [0, 1, 0, 0, 2, 1, 0, 2, 0, 1, 0, 0, 3, 1, 1, 2, 0, 3, 2, 0, 3, 1, 2, 3];

function FeaturePreview({ id }: { id: (typeof features)[number]["id"] }) {
  switch (id) {
    case "knowledge":
      return <div className="feature-preview feature-books" aria-hidden="true">
        {textbookCovers.map((cover) => (
          <img key={cover} src={"/textbook-covers/" + cover + ".jpg"} alt="" width="48" height="66" loading="lazy" decoding="async" />
        ))}
      </div>;
    case "mistakes":
      return <div className="feature-preview feature-correction" aria-hidden="true">
        <div><span>错因</span> 求导漏乘内层导数</div>
        <p>(sin 2<i>x</i>)′ = <strong>2</strong> cos 2<i>x</i></p>
      </div>;
    case "report":
      return <div className="feature-preview feature-activity" aria-hidden="true">
        <span>学习活动</span>
        <div className="feature-activity-grid">
          {activityPreview.map((level, index) => <span key={index} data-level={level} />)}
        </div>
      </div>;
    case "practice":
      return <div className="feature-preview feature-options" aria-hidden="true">
        <p><i>P</i>(<i>A</i>) = 1/4，求 <i>P</i>(<i>A</i><sup>c</sup>)</p>
        <div>{["1/4", "1/2", "3/4", "1"].map((answer, index) => (
          <span key={answer}><small>{"ABCD"[index]}</small>{answer}</span>
        ))}</div>
      </div>;
  }
}

function FeatureGalleryGroup({ copy = false }: { copy?: boolean }) {
  return (
    <div
      className="feature-gallery-group"
      data-loop-copy={copy ? "" : undefined}
      aria-hidden={copy || undefined}
    >
      {features.map(({ id, title, href, description }) => (
        <a className="feature-gallery-card" key={id} data-feature={id} href={href}
          aria-labelledby={copy ? undefined : "home-feature-" + id}
          aria-describedby={copy ? undefined : "home-feature-description-" + id}
          tabIndex={copy ? -1 : undefined}>
          <div className="feature-card-copy">
            <h3 id={copy ? undefined : "home-feature-" + id}>{title}</h3>
            <p id={copy ? undefined : "home-feature-description-" + id}>{description}</p>
          </div>
          <FeaturePreview id={id} />
        </a>
      ))}
    </div>
  );
}

export function HomeFeatureGallery() {
  return (
    <HomeFeatureGalleryMotion>
      <FeatureGalleryGroup />
      <FeatureGalleryGroup copy />
    </HomeFeatureGalleryMotion>
  );
}
