import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TextbookGraphView } from "./textbook-graph-view";
import { graphCards, testTextbookCard } from "@/testdata/textbook";
import type { TextbookGraphData } from "@/lib/textbook-graph";

const [start, far, other] = graphCards;
const related = testTextbookCard;
const edge = { from: start.id, to: related.id, relation: "uses", basis: "checked_card_content",
  rationale: "测试用关系理由。" } as const;
const reverse = { ...edge, from: related.id, to: start.id, relation: "contrasts_with" } as const;
const second = { ...edge, from: related.id, to: far.id, relation: "illustrates", rationale: "第二跳理由。" } as const;

function graph(focus: string, depth = 1): TextbookGraphData {
  const cards = focus === related.id || depth === 2 ? [start, related, far] : focus === other.id ? [other] : [start, related];
  const edges = cards.length === 1 ? [] : cards.length === 3 ? [edge, reverse, second] : [edge, reverse];
  return { focus, depth, truncated: false, edges, nodes: cards.map((card) => ({
    ...card, distance: card.id === focus ? 0 : card.id === far.id && focus === start.id ? 2 : 1,
    ...(card.id === related.id ? { concepts: [{ id: "fixture-concept", name: "测试概念", role: "application" as const }] } : {}),
    ...(card.id === far.id ? { practice: [{
      key: "practice", paperTitle: "测试卷", questionTitle: "第一题", format: "填空题", rationale: "考点对应关系。",
      solveHref: "/solve?draft=1#question=fixture", pdfHref: "/fixture.pdf#page=2",
    }] } : {}),
  })) };
}

function setup() {
  window.history.replaceState(null, "", `/knowledge/graph?focus=${encodeURIComponent(start.id)}`);
  const fetcher = vi.fn(async (url: string) => {
    const params = new URL(url, "http://localhost").searchParams;
    if (params.has("q")) return Response.json({ data: { nodes: graph(other.id).nodes, truncated: false } });
    return Response.json({ data: graph(params.get("focus")!, Number(params.get("depth"))) });
  });
  vi.stubGlobal("fetch", fetcher);
  const { container } = render(<TextbookGraphView initialFocus={start.id} />);
  return { fetcher, container };
}

const canvas = () => screen.findByRole("group", { name: "知识点关系画布" });
const node = (id: string) => document.querySelector<SVGGElement>(`[data-graph-node="${id}"]`)!;
const centerId = () => new URL(window.location.href).searchParams.get("focus");

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

describe("interactive textbook graph", () => {
  it("defaults to unique SVG nodes and distinct directed paths, preserves edge details and provides the relationship list", async () => {
    setup();
    const surface = await canvas();
    expect(surface.querySelectorAll("[data-graph-node]")).toHaveLength(2);
    expect(screen.getByRole("list", { name: "教材图例" }).children).toHaveLength(2);
    const paths = [...surface.querySelectorAll(".textbook-graph-wire-stroke")];
    expect(new Set(paths.map((path) => path.getAttribute("d"))).size).toBe(2);
    expect(paths.every((path) => path.getAttribute("marker-end")?.startsWith("url("))).toBe(true);
    fireEvent.click(within(surface).getByRole("button", { name: /贝叶斯公式 到 费马定理.*用到/ }));
    expect(screen.getByText(edge.rationale)).toBeVisible();
    const href = screen.getByRole("link", { name: "阅读教材原条目" }).getAttribute("href")!;
    expect(new URL(href, "http://localhost").searchParams.get("entry")).toBe(related.id);
    expect(screen.getByRole("link", { name: "测试概念" })).toHaveAttribute("href",
      `/knowledge/concepts?id=fixture-concept&from=${encodeURIComponent(start.id)}`);
    fireEvent.click(screen.getByRole("button", { name: "关系列表" }));
    expect(screen.getByRole("region", { name: "1 跳关系" })).toBeVisible();
    expect(screen.queryByRole("group", { name: "知识点关系画布" })).not.toBeInTheDocument();
  });

  it("double-clicks to merge a one-hop branch, keeps existing nodes, shows practice, then collapses and reopens the branch", async () => {
    const { fetcher } = setup();
    await canvas();
    const original = node(start.id);
    fireEvent.doubleClick(node(related.id));
    await waitFor(() => expect(node(far.id)).toBeInTheDocument());
    expect(node(start.id)).toBe(original);
    expect(centerId()).toBe(start.id);
    expect(fetcher.mock.calls[1][0]).toContain(`focus=${encodeURIComponent(related.id)}&depth=1`);
    fireEvent.click(node(far.id));
    expect(screen.getByRole("list", { name: "节点类型" })).toHaveTextContent("定理");
    expect(node(start.id)).toHaveAttribute("data-dimmed", "false");
    expect(document.querySelectorAll('[data-path="true"]')).toHaveLength(2);
    expect(screen.getByRole("link", { name: /关联真题 1/ })).toHaveAttribute("href", "#graph-practice");
    expect(screen.getByRole("link", { name: /练习原题/ })).toHaveAttribute("href", "/solve?draft=1#question=fixture");
    expect(screen.getByRole("link", { name: /原卷 PDF/ })).toHaveAttribute("href", "/fixture.pdf#page=2");
    fireEvent.click(node(related.id));
    fireEvent.click(screen.getByRole("button", { name: "收缩分支" }));
    expect(node(far.id)).toBeNull();
    expect(node(start.id)).toBe(original);
    fireEvent.click(screen.getByRole("button", { name: "展开关联" }));
    await waitFor(() => expect(node(far.id)).toBeInTheDocument());
  });

  it("centers on a canvas search result without fetching, then loads an external result and keeps browser navigation synchronized", async () => {
    const { fetcher } = setup();
    const surface = await canvas();
    const world = surface.querySelector(".textbook-graph-world")!;
    const before = world.getAttribute("style");
    const search = screen.getByRole("region", { name: "图内搜索" });
    const input = within(search).getByRole("searchbox");
    fireEvent.change(input, { target: { value: "费马" } });
    fireEvent.click(within(screen.getByRole("list", { name: "画布内定位" })).getByRole("button", { name: /费马定理/ }));
    await waitFor(() => expect(world.getAttribute("style")).not.toBe(before));
    expect(node(related.id)).toHaveAttribute("aria-pressed", "true");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(centerId()).toBe(start.id);

    fireEvent.change(input, { target: { value: other.title } });
    fireEvent.click(within(search).getByRole("button", { name: "搜索全库" }));
    const results = await screen.findByRole("list", { name: "全库搜索结果" });
    fireEvent.click(within(results).getByRole("button"));
    await waitFor(() => expect(node(other.id)).toHaveAttribute("data-focus", "true"));
    expect(centerId()).toBe(other.id);
    window.history.back();
    await waitFor(() => expect(node(start.id)).toHaveAttribute("data-focus", "true"));
    window.history.forward();
    await waitFor(() => expect(node(other.id)).toHaveAttribute("data-focus", "true"));
    fireEvent.click(screen.getByRole("button", { name: "回到起点" }));
    await waitFor(() => expect(node(start.id)).toHaveAttribute("data-focus", "true"));
  });

  it("lets a selected node become the center and retains depth switching, filtering and breadcrumb navigation", async () => {
    const { fetcher } = setup();
    await canvas();
    fireEvent.click(screen.getByRole("button", { name: "2 跳" }));
    await waitFor(() => expect(node(far.id)).toBeInTheDocument());
    expect(fetcher.mock.calls[1][0]).toContain("depth=2");
    const filter = screen.getByRole("combobox", { name: "关系类型" });
    expect(within(filter).getAllByRole("option").map((option) => option.textContent)).toEqual(["全部关系", "用到", "辨析", "说明"]);
    fireEvent.change(filter, { target: { value: "illustrates" } });
    expect(screen.queryByRole("button", { name: /贝叶斯公式 到 费马定理.*用到/ })).not.toBeInTheDocument();
    expect(node(start.id)).toBeInTheDocument();
    fireEvent.keyDown(node(related.id), { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "设为中心" }));
    await waitFor(() => expect(node(related.id)).toHaveAttribute("data-focus", "true"));
    expect(centerId()).toBe(related.id);
    expect(within(screen.getByRole("navigation", { name: "探索路径" })).getByText(related.title)).toHaveAttribute("aria-current", "step");
    fireEvent.click(screen.getByRole("button", { name: "上一个知识点" }));
    await waitFor(() => expect(node(start.id)).toHaveAttribute("data-focus", "true"));
  });

  it("retries base graph and expansion failures independently", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ data: graph(start.id) }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ data: graph(related.id) }));
    vi.stubGlobal("fetch", fetcher);
    render(<TextbookGraphView initialFocus={start.id} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("暂时无法读取知识关系");
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    await canvas();
    fireEvent.click(node(related.id));
    fireEvent.click(screen.getByRole("button", { name: "展开关联" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("暂时无法展开此知识点");
    expect(node(start.id)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试展开" }));
    await waitFor(() => expect(node(far.id)).toBeInTheDocument());
  });
});
