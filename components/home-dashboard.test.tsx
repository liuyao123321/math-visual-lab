import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HomeDashboard } from "@/components/home-dashboard";

afterEach(cleanup);

describe("editorial homepage", () => {
  it("shows the two-line headline and one native tutoring action", () => {
    render(<HomeDashboard />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("把每一道难题，变成真正的理解。");
    expect(heading.querySelectorAll("[data-home-line]")).toHaveLength(2);
    const action = screen.getByRole("link", { name: "开始答疑" });
    expect(action).toHaveAttribute("href", "/solve");
    expect(screen.getAllByRole("link", { name: "开始答疑" })).toHaveLength(1);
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
    expect(heading.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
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
  });
});
