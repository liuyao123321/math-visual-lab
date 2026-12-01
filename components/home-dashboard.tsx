import { ArrowUpRight } from "lucide-react";
import { HomeFormulaBackground } from "@/components/home-formula-background";
import { HomeFeatureGallery } from "@/components/home-feature-gallery";

export function HomeDashboard() {
  return (
    <main className="home-page w-full max-w-full overflow-x-hidden" aria-labelledby="home-heading">
      <HomeFormulaBackground />
      <section className="home-hero">
        <h1 id="home-heading" className="home-headline mx-auto w-full max-w-6xl">
          <span data-home-line>把每一道难题，</span>
          <span data-home-line className="home-headline-last">变成真正的理解。
            <svg className="home-pencil" viewBox="0 0 740 32" preserveAspectRatio="none" aria-hidden="true" focusable="false">
              <path d="M9 25 C156 5 307 4 414 9 S630 12 729 26 M20 25 C245 8 442 4 719 25" />
            </svg>
          </span>
        </h1>
        <div data-home-action className="home-action">
          <p className="home-description">分步解析，过程点拨。沿着你的思路，找到下一步。</p>
          <a href="/solve" className="home-start">开始答疑<ArrowUpRight aria-hidden="true" className="size-5" /></a>
        </div>
      </section>
      <HomeFeatureGallery />
    </main>
  );
}
