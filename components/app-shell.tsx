"use client";

/* eslint-disable @next/next/no-html-link-for-pages -- Full document navigation preserves reliable hosted routing. */

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { BookOpen, BookOpenCheck, ChartColumn, ClipboardList, FlaskConical, Settings } from "lucide-react";
import { cn } from "@/lib/utils";
import { TutorNavigation } from "@/components/tutor-navigation";

const navItems = [
  { href: "/knowledge", label: "数学知识库", icon: BookOpen },
  { href: "/mistakes", label: "错题集", icon: BookOpenCheck },
  { href: "/report", label: "学习报告", icon: ChartColumn },
  { href: "/practice", label: "专项模拟", icon: ClipboardList },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const shell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    // A soft keyboard can shrink the visible area without resizing the layout.
    // Keep navigation available during pinch zoom and with a hardware keyboard.
    const syncViewport = () => {
      shell.current?.toggleAttribute("data-keyboard", viewport.scale === 1 && window.innerHeight - viewport.height > 120);
    };
    syncViewport();
    viewport.addEventListener("resize", syncViewport);
    return () => viewport.removeEventListener("resize", syncViewport);
  }, []);
  return (
    <div ref={shell} className={cn("app-shell min-h-svh bg-background text-foreground", pathname === "/" && "app-shell-home")}>
      <header className="site-header sticky top-0 z-40">
        <div className="site-header-inner">
          <a href="/" className="site-brand" aria-label="首页" aria-current={pathname === "/" ? "page" : undefined}>
            <span className="site-brand-icon"><FlaskConical aria-hidden="true" /></span>
            <span>知数实验室</span>
          </a>
          <nav className="site-navigation" aria-label="主导航">
            <TutorNavigation active={pathname.startsWith("/solve")} />
            {navItems.map(({ href, label, icon: Icon }) => (
              <a key={href} href={href} aria-label={label} aria-current={pathname.startsWith(href) ? "page" : undefined}>
                <Icon aria-hidden="true" />
                <span>{href === "/knowledge" ? <><span className="site-nav-prefix">数学</span>知识库</> : label}</span>
              </a>
            ))}
          </nav>
          <nav className="site-header-actions" aria-label="网站工具">
            <a href="/feedback" className="site-feedback" aria-current={pathname.startsWith("/feedback") ? "page" : undefined}>问题反馈</a>
            <a href="/settings" className="site-settings" aria-current={pathname.startsWith("/settings") ? "page" : undefined}>
              <Settings aria-hidden="true" className="size-4" /><span>设置</span>
            </a>
          </nav>
        </div>
      </header>
      {children}
    </div>
  );
}
