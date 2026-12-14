import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HomeDashboard } from "@/components/home-dashboard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("editorial homepage", () => {
  it("shows the two-line headline and one native tutoring action", () => {
    render(<HomeDashboard />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("大学数学答疑与练习");
    expect(heading.querySelector("br")).toBeInTheDocument();
    const action = screen.getByRole("link", { name: "开始答疑" });
    expect(action).toHaveAttribute("href", "/solve");
    expect(screen.getAllByRole("link", { name: "开始答疑" })).toHaveLength(1);
  });
  it("opens the displayed function as an editable draft without submitting it", () => {
    render(<HomeDashboard />);
    const href = screen.getByRole("link", { name: "载入这道题" }).getAttribute("href")!;
    const url = new URL(href, "http://localhost");
    expect(url.pathname).toBe("/solve");
    expect(url.searchParams.get("draft")).toBe("1");
    expect(url.searchParams.has("auto")).toBe(false);
    expect(new URLSearchParams(url.hash.slice(1)).get("question")).toContain("f(x)=x^2-4x+3");
    expect(screen.getByText("1、3")).toBeInTheDocument();
    expect(screen.getByText("(2, −1)")).toBeInTheDocument();
  });
  it("leaves text and camera input in the tutor rather than duplicating them on the landing page", () => {
    render(<HomeDashboard />);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(screen.queryByText("输入错题")).not.toBeInTheDocument();
    expect(screen.queryByText("离线演示题")).not.toBeInTheDocument();
  });
  it("keeps the content visible without JavaScript animation", () => {
    render(<HomeDashboard />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).not.toHaveAttribute("style");
    expect(screen.getByRole("link", { name: "开始答疑" })).not.toHaveAttribute("style");
    expect(screen.getByRole("figure").querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
  it("omits the product film, playback controls, and chapter navigation", () => {
    render(<HomeDashboard />);
    expect(screen.queryByText("从一个问题，到一条清晰的思路。")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "演示播放控制" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "演示章节" })).not.toBeInTheDocument();
  });
  it("shows the static formula background without either playback button", () => {
    const { container } = render(<HomeDashboard />);
    const background = container.querySelector(".home-formula-background");
    expect(background).toHaveAttribute("aria-hidden", "true");
    expect(background?.querySelectorAll("textPath")).toHaveLength(12);
    expect(screen.queryByRole("button", { name: /公式背景|暂停预览|播放预览/ })).not.toBeInTheDocument();
  });
  it("exposes one keyboard link to each existing feature", () => {
    render(<HomeDashboard />);
    expect(screen.getByRole("link", { name: "数学知识库" })).toHaveAttribute("href", "/knowledge");
    expect(screen.getByRole("link", { name: "错题集" })).toHaveAttribute("href", "/mistakes");
    expect(screen.getByRole("link", { name: "学习报告" })).toHaveAttribute("href", "/report");
    expect(screen.getByRole("link", { name: "专项模拟" })).toHaveAttribute("href", "/practice");
    expect(screen.getByRole("heading", { name: "学习工具" })).toBeInTheDocument();
    expect(screen.queryByText("示例数据")).not.toBeInTheDocument();
    expect(screen.queryByText("参考答案")).not.toBeInTheDocument();
  });
  it("loops with a transform and hands off to native scroll during interaction", () => {
    vi.useFakeTimers();
    const observers: IntersectionObserverCallback[] = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: IntersectionObserverCallback) { observers.push(callback); }
      observe() {}
      disconnect() {}
    });
    const preference = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal("matchMedia", () => preference);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 400 } as DOMRect);
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    const animation = { currentTime: 0, cancel: vi.fn() };
    const animate = vi.fn(() => animation);
    const originalAnimate = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "animate");
    Object.defineProperty(HTMLElement.prototype, "animate", { value: animate, configurable: true });

    try {
      const { container, unmount } = render(<HomeDashboard />);
      const rail = screen.getByRole("group", { name: "横向浏览学习工具" });
      const section = rail.closest("section");
      const setVisible = (isIntersecting: boolean) => {
        observers[0]([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);
      };
      expect(animate).not.toHaveBeenCalled();
      expect(screen.queryByRole("button", { name: /卡片动画/ })).not.toBeInTheDocument();
      expect(container.querySelectorAll("[data-loop-copy] a:not([tabindex='-1'])")).toHaveLength(0);

      setVisible(true);
      expect(animate).toHaveBeenCalledWith(
        [{ transform: "translateX(0)" }, { transform: "translateX(-400px)" }],
        { duration: 400 / 48 * 1000, iterations: Infinity },
      );
      expect(section).toHaveAttribute("data-loop-ready");

      animation.currentTime = 1250;
      fireEvent.wheel(rail, { deltaX: 30 });
      expect(animation.cancel).toHaveBeenCalledTimes(1);
      expect(rail.scrollLeft).toBe(60);
      rail.scrollLeft = 90;
      fireEvent.scroll(rail);
      vi.advanceTimersByTime(750);
      expect(animate).toHaveBeenCalledTimes(2);
      expect(animation.currentTime).toBe(1875);
      expect(rail.scrollLeft).toBe(0);

      setVisible(false);
      expect(animation.cancel).toHaveBeenCalledTimes(2);
      setVisible(true);
      vi.spyOn(document, "hidden", "get").mockReturnValue(true);
      fireEvent(document, new Event("visibilitychange"));
      expect(animation.cancel).toHaveBeenCalledTimes(3);
      vi.spyOn(document, "hidden", "get").mockReturnValue(false);
      fireEvent(document, new Event("visibilitychange"));
      expect(animate).toHaveBeenCalledTimes(4);

      preference.matches = true;
      preference.dispatchEvent(new Event("change"));
      expect(animation.cancel).toHaveBeenCalledTimes(4);
      expect(section).not.toHaveAttribute("data-loop-ready");
      unmount();
    } finally {
      if (originalAnimate) Object.defineProperty(HTMLElement.prototype, "animate", originalAnimate);
      else Reflect.deleteProperty(HTMLElement.prototype, "animate");
    }
  });
});
