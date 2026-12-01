import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KnowledgeSearch } from "./knowledge-search";
import { readTextbookSelection, writeTextbookSelection } from "@/lib/textbooks";
import type { EvidenceCard, RagSnapshot } from "@/lib/rag/schema";
import { readPersonalLibrary, savePersonalBook } from "@/lib/personal-library";
import { personalBookFixture as personalBook } from "@/testdata/personal-library";
import { testTextbook, testTextbookCard } from "@/testdata/textbook";
import samplePapers from "@/data/practice/papers.json";
import { importPersonalPapers, readPersonalPapers } from "@/lib/knowledge-library";
import type { PracticeArchive } from "@/lib/practice-archive";
import { pdfPracticeTranscriptions } from "@/lib/pdf-practice-questions";
import { previewTextbookId } from "@/lib/textbook-reading";
const snapshot: RagSnapshot = { version: 1, knowledgeBaseVersion: "test-fixture", status: "no_match", retrievalMode: "none",
  vectorStatus: "not_requested", message: "测试情境：未覆盖该知识", cards: [], usedKnowledgeIds: [], retrievalMs: 0 };
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function renderSearch() {
  render(<KnowledgeSearch serverBooks={[testTextbook]} />);
  fireEvent.click(screen.getByRole("button", { name: "检索" }));
}
describe("math knowledge library", () => {
  it("shows the restored final proof with its original format, source page and full answer draft", () => {
    const id = "bupt-advanced-a-2024-autumn-final-a";
    const title = samplePapers.find((entry) => entry.id === id)!.paper.title;
    const exam: PracticeArchive = {
      id, title, subject: "高等数学", academicYear: "2024-2025", examType: "期末",
      files: [{ id: pdfPracticeTranscriptions.get(id)!.pdfSha256, name: "final.pdf", label: "原卷 PDF", pageCount: 3 }],
    };
    render(<KnowledgeSearch practiceArchives={[exam]} />);
    fireEvent.click(screen.getByRole("button", { name: "查看试卷" }));
    const shelf = screen.getByRole("region", { name: "试卷封面书架" });
    const cover = within(shelf).getByRole("button", { name: (name) => name.includes(title) });
    expect(cover).toHaveTextContent("17 道题");
    fireEvent.click(cover);
    const graph = within(screen.getByRole("region", { name: "试卷知识图" }));
    fireEvent.change(graph.getByLabelText("跳到知识点"), { target: { value: "积分不等式" } });
    expect(graph.getByRole("button", { name: "积分不等式", pressed: true })).toBeInTheDocument();
    expect(graph.getByRole("button", { name: "第八题" })).toHaveAttribute("aria-pressed", "true");
    const detail = within(graph.getByRole("article", { name: "节点详情" }));
    expect(detail.getByText("证明题 · 8 分")).toBeInTheDocument();
    expect(detail.getByText(/积分不等式/)).toBeInTheDocument();
    expect(detail.getByRole("link", { name: "原卷第 2 页" })).toHaveAttribute("href", expect.stringMatching(/#page=2$/));
    const target = detail.getByRole("link", { name: "打开智能答疑：第八题" }).getAttribute("href")!;
    expect(new URLSearchParams(target.split("#")[1]).get("question")).toContain("（2）");
    expect(detail.queryByText("提示与参考答案")).not.toBeInTheDocument();
  });

  it("opens the original preview section and can find a card in any chapter of the book", async () => {
    const book = { ...testTextbook, id: previewTextbookId, count: 3 };
    const makeCard = (key: string, title: string, section: string, pageNumber: number): EvidenceCard => ({
      ...testTextbookCard, id: book.id + ":" + key, sourceId: book.id + ":s" + pageNumber, title, keywords: [title],
      source: { kind: "textbook_pdf", textbookId: book.id, title: book.title, fileName: "preview-fixture.pdf",
        section, pageNumber, pageEnd: pageNumber, category: "knowledge" },
    });
    const first = makeCard("ch5-spaces", "欧氏距离", "第五章 · 第一节 欧氏空间", 10);
    const third = makeCard("ch5-partial-derivative", "偏导数", "第五章 · 第三节 多元数量值函数的导数与微分", 31);
    const other = makeCard("ch6-integral", "重积分", "第六章 · 第一节 重积分", 143);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: [first, third, other] })));
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const originalScroll = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    try {
      render(<KnowledgeSearch serverBooks={[book]} openChapterPreview />);
      const chapter = await screen.findByRole("region", { name: "教材阅读" });
      expect(within(chapter).getByRole("heading", { name: third.source.section.replace("第五章 · ", "") })).toBeInTheDocument();
      expect(within(chapter).getByText("已收录 3 节 · 3 条")).toBeInTheDocument();
      fireEvent.change(within(chapter).getByRole("searchbox", { name: "本书查找" }), { target: { value: "重积分" } });
      fireEvent.click(within(chapter).getByRole("button", { name: /重积分第六章/ }));
      expect(document.getElementById(other.id)).toHaveFocus();
      const directory = within(chapter).getByRole("navigation", { name: "本书目录" });
      expect(within(directory).getByRole("button", { name: "第六章" })).toHaveAttribute("aria-expanded", "true");
      expect(within(directory).getByRole("button", { name: "第一节 重积分" })).toHaveAttribute("aria-current", "location");
      fireEvent.click(within(chapter).getByRole("button", { name: "上一节" }));
      expect(within(chapter).getByRole("heading", { name: "第三节 多元数量值函数的导数与微分" })).toHaveFocus();
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScroll;
    }
  });

  it("combines shelf search and filters, preserves each tab's selection, and opens one archived PDF per paper", () => {
    savePersonalBook(personalBook);
    const exam: PracticeArchive = {
      id: "fixture-midterm", title: "2025—2026 数学分析期中卷", subject: "高等数学", academicYear: "2025-2026", examType: "期中",
      files: [{ id: "a".repeat(64), name: "test-midterm.pdf", label: "原卷及参考答案", pageCount: 3 }],
    };
    render(<KnowledgeSearch serverBooks={[testTextbook]} practiceArchives={[exam]} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "搜索教材" }), { target: { value: "线性代数" } });
    expect(screen.queryByRole("button", { name: /测试教材/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "过滤" }));
    fireEvent.change(screen.getByLabelText("来源"), { target: { value: "内置" } });
    expect(screen.getByText("没有符合过滤条件的教材。")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByLabelText("来源"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "取消来源：内置" }));
    expect(screen.getByRole("button", { name: /线性代数讲义/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "查看试卷" }));
    expect(screen.getByRole("searchbox", { name: "搜索试卷" })).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "过滤" }));
    fireEvent.change(screen.getByLabelText("学年"), { target: { value: "2025-2026" } });
    fireEvent.change(screen.getByLabelText("考试类型"), { target: { value: "期中" } });
    fireEvent.keyDown(screen.getByLabelText("考试类型"), { key: "Escape" });
    const shelf = screen.getByRole("region", { name: "试卷封面书架" });
    expect(within(shelf).queryByRole("button", { name: /导入示例卷/ })).not.toBeInTheDocument();
    fireEvent.click(within(shelf).getByRole("button", { name: /数学分析期中卷/ }));
    const files = screen.getByRole("region", { name: "试卷 PDF" });
    expect(within(files).getAllByRole("link")).toHaveLength(1);
    expect(within(files).getByRole("link", { name: /原卷及参考答案/ })).toHaveAttribute("href", `/api/knowledge/practice-pdf?id=${exam.files[0].id}`);
    fireEvent.click(screen.getByRole("button", { name: "返回试卷" }));
    expect(screen.getByRole("button", { name: "取消学年：2025-2026" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "清除过滤" }));
    expect(screen.getByRole("button", { name: /导入示例卷/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "查看教材" }));
    expect(screen.getByRole("searchbox", { name: "搜索教材" })).toHaveValue("线性代数");
  });

  it("browses both shelves and opens their distinct node graphs", () => {
    savePersonalBook(personalBook);
    render(<KnowledgeSearch />);
    expect(screen.getByRole("heading", { name: "数学知识库" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /线性代数讲义/ }));
    expect(screen.getByRole("region", { name: "教材阅读" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "PDF 第 3 页" })).toHaveTextContent("矩阵乘法一般不满足交换律");
    fireEvent.click(screen.getByRole("button", { name: "查看试卷" }));
    fireEvent.click(screen.getByRole("button", { name: /导入示例卷/ }));
    expect(screen.getByRole("region", { name: "试卷知识图" })).toBeInTheDocument();
    expect(screen.getByText("提示与参考答案")).toBeInTheDocument();
  });

  it("joins the scanned upper-calculus final with its structured questions in one shelf entry", () => {
    const exam: PracticeArchive = {
      id: "bupt-analysis-2026-fall-final-a", title: "数学分析（上）期末试卷（A 卷）",
      subject: "高等数学", academicYear: "2025-2026", examType: "期末",
      files: [{ id: "a".repeat(64), name: "original-final.pdf", label: "A 卷原版扫描件", pageCount: 2 }],
    };
    render(<KnowledgeSearch practiceArchives={[exam]} />);
    fireEvent.click(screen.getByRole("button", { name: "查看试卷" }));
    const shelf = screen.getByRole("region", { name: "试卷封面书架" });
    const sourceTitle = samplePapers.find(({ id }) => id === exam.id)!.paper.title;
    const entry = within(shelf).getByRole("button", { name: (name) => name.includes(sourceTitle) });
    expect(entry).toHaveTextContent("19 道题");
    fireEvent.click(entry);
    const graph = screen.getByRole("region", { name: "试卷知识图" });
    expect(within(graph).getByRole("link", { name: /A 卷原版扫描件/ })).toBeInTheDocument();
    expect(within(graph).getByRole("heading", { name: "第1题" })).toBeInTheDocument();
    expect(within(graph).getByText("提示与参考答案")).toBeInTheDocument();
  });

  it("shows original exam forms and topics alongside answers without the provenance footer", () => {
    render(<KnowledgeSearch />);
    fireEvent.click(screen.getByRole("button", { name: "查看试卷" }));
    fireEvent.click(screen.getByRole("button", { name: /2016.*《数学分析》期末试卷/ }));
    const graph = screen.getByRole("region", { name: "试卷知识图" });
    const detail = within(graph).getByRole("article", { name: "节点详情" });
    expect(within(graph).getByRole("button", { name: "第一题第1小题" })).toHaveAttribute("aria-pressed", "true");
    const nodeMap = within(graph).getByRole("group", { name: "试卷、知识点与题目节点" });
    expect(within(nodeMap).queryByRole("link")).not.toBeInTheDocument();
    expect(within(nodeMap).getByRole("button", { name: "第八题" })).toBeInTheDocument();
    const selectedLink = within(detail).getByRole("link", { name: "打开智能答疑：第一题第1小题" });
    const solveUrl = new URL(selectedLink.getAttribute("href")!, "http://localhost");
    expect(solveUrl.pathname).toBe("/solve");
    const question = new URLSearchParams(solveUrl.hash.slice(1)).get("question");
    expect(question).toContain("＿＿＿＿");
    expect(question).not.toMatch(/\nA\.|单选改编/);
    expect(within(detail).getByRole("heading", { name: "第一题第1小题" })).toBeInTheDocument();
    expect(graph).not.toHaveTextContent("单选改编");
    expect(detail).toHaveTextContent("填空题");
    expect(detail).toHaveTextContent("＿＿＿＿");
    expect(detail).toHaveTextContent(/考查知识点.*比较判别法/);
    fireEvent.click(within(detail).getByText("提示与参考答案"));
    expect(detail).not.toHaveTextContent(/正确选项|PDF 第|原卷大题/);
    fireEvent.click(within(nodeMap).getByRole("button", { name: "比较判别法" }));
    const nextNode = within(nodeMap).getByRole("button", { name: "第一题第2小题" });
    fireEvent.click(nextNode);
    expect(nextNode).toHaveAttribute("aria-pressed", "true");
    expect(within(detail).getByRole("heading", { name: "第一题第2小题" })).toBeInTheDocument();
    expect(within(detail).getByRole("link", { name: "打开智能答疑：第一题第2小题" }))
      .not.toHaveAttribute("href", solveUrl.pathname + solveUrl.search + solveUrl.hash);
    fireEvent.change(within(graph).getByLabelText("跳到知识点"), { target: { value: "绝对收敛" } });
    expect(within(nodeMap).getByRole("button", { name: "第一题第2小题", pressed: true })).toBeInTheDocument();
    expect(within(nodeMap).getByRole("button", { name: "第八题" })).toBeInTheDocument();
    fireEvent.change(within(graph).getByLabelText("跳到知识点"), { target: { value: "隐函数求导" } });
    expect(within(nodeMap).getByRole("button", { name: "隐函数求导", pressed: true })).toBeInTheDocument();
    expect(detail).toHaveTextContent("解答题");
    expect(detail).toHaveTextContent("在点");
    expect(detail).toHaveTextContent(/考查知识点.*隐函数求导/);
    expect(detail).not.toHaveTextContent("以下哪组");
  });
  it("submits with Ctrl+Enter and shows the question and evidence above the composer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: snapshot }))));
    renderSearch();
    const input = screen.getByLabelText("检索课程知识的问题");
    fireEvent.change(input, { target: { value: "导数的定义是什么？" } });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    await screen.findByText("测试情境：未覆盖该知识");
    expect(screen.getByRole("region", { name: "教材检索对话" })).toHaveTextContent("导数的定义是什么？");
    expect(screen.getByRole("region", { name: "教材检索对话" })).toHaveTextContent("知识检索结果");
    expect(input).toHaveValue("导数的定义是什么？");
    expect(screen.getByRole("main").lastElementChild).toBe(screen.getByRole("form", { name: "教材知识检索" }));
  });
  it("keeps personal matches available when all-materials public search fails", async () => {
    savePersonalBook(personalBook);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    renderSearch();
    fireEvent.change(screen.getByLabelText("检索课程知识的问题"), { target: { value: "矩阵乘法" } });
    fireEvent.submit(screen.getByRole("form", { name: "教材知识检索" }));
    await screen.findByText(/公共课程检索暂不可用/);
    expect(screen.getByText(/线性代数讲义 · PDF第3页/)).toBeVisible();
  });
  it("searches a personal PDF without sending the query or private pages to any server, then restores selection", async () => {
    savePersonalBook(personalBook); writeTextbookSelection(personalBook.id);
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    renderSearch();
    expect(screen.getByLabelText("检索教材")).toHaveValue(personalBook.id);
    fireEvent.change(screen.getByLabelText("检索课程知识的问题"), { target: { value: "矩阵乘法" } });
    fireEvent.submit(screen.getByRole("form", { name: "教材知识检索" }));
    await screen.findByText("知识检索结果");
    fireEvent.click(screen.getByText(/线性代数讲义 · PDF第3页/));
    expect(screen.getByText(/矩阵乘法一般不满足交换律/)).toBeVisible();
    expect(screen.queryByText(/未经教师复核|test-linear-algebra.pdf|非印刷页码/)).not.toBeInTheDocument();
    expect(fetcher).not.toHaveBeenCalled();
    cleanup(); renderSearch();
    expect(screen.getByLabelText("检索教材")).toHaveValue(personalBook.id);
  });
  it("keeps old local records manageable with no client-side intake", () => {
    savePersonalBook(personalBook);
    const before = readPersonalLibrary().books;
    render(<KnowledgeSearch />);
    expect(screen.queryByRole("button", { name: "上传 PDF 教材" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "修改" }));
    expect(screen.getByRole("button", { name: "移除这份个人教材" })).toBeInTheDocument();
    expect(screen.queryByLabelText("上传试卷 JSON")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "上传 PDF 教材" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("导入教材 OCR 索引")).not.toBeInTheDocument();
    expect(readPersonalLibrary().books).toEqual(before);
  });
  it("searches exam questions by type without calling the textbook API when the scope is papers", () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    renderSearch();
    fireEvent.change(screen.getByLabelText("检索范围"), { target: { value: "papers" } });
    fireEvent.change(screen.getByLabelText("检索课程知识的问题"), { target: { value: "切线方程" } });
    fireEvent.submit(screen.getByRole("form", { name: "教材知识检索" }));
    expect(screen.getByRole("region", { name: "试卷检索结果" })).toHaveTextContent("切线方程");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("still lets the user manage a previously imported paper", () => {
    const sample = { ...samplePapers[0], id: "local-test-paper", paper: { ...samplePapers[0].paper, title: "本地测试试卷" } };
    importPersonalPapers([sample]);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<KnowledgeSearch />);
    fireEvent.click(screen.getByRole("button", { name: "修改" }));
    expect(screen.getByText(/本地测试试卷 ·/)).toBeInTheDocument();
    expect(readPersonalPapers().papers).toHaveLength(1);
    fireEvent.click(screen.getAllByRole("button", { name: "移除此题" })[0]);
    expect(readPersonalPapers().papers[0].paper.questions).toHaveLength(sample.paper.questions.length - 1);
    fireEvent.click(screen.getByRole("button", { name: "移除整份试卷" }));
    expect(readPersonalPapers().papers).toEqual([]);
  });
  it("groups textbook and supplemental notes by section and displays their card subtypes", async () => {
    const id = "db-book-ui-fixture";
    const source = { kind: "textbook_pdf", textbookId: id, title: "后台验收教材", section: "第二章 · 曲线积分", fileName: "fixture.pdf", pageNumber: 12, pageEnd: 13, category: "knowledge" };
    const card = { id: id + ":line", sourceId: id + ":s10", source, title: "第二型线积分", kind: "definition",
      statement: "对有向曲线积分。", keywords: ["线积分"], formulas: [], conditions: [], pitfalls: [], reviewStatus: "source_checked" };
    const theorem = { ...card, id: id + ":formula", kind: "theorem", title: "线积分参数公式", statement: "可用曲线参数计算。",
      formulas: ["x=t", "y=t^2"], conditions: [{ id: "piecewise", text: "曲线分段光滑。" }] };
    const example = { ...card, id: id + ":example", kind: "excerpt", title: "沿圆周的线积分", keywords: ["圆周"],
      source: { ...source, category: "example" } };
    const note = { ...theorem, id: id + ":note", title: "线积分的计算补充", source: {
      kind: "textbook_docx", textbookId: id, title: source.title, section: source.section,
      fileName: "fixture.docx", category: "knowledge", sha256: "a".repeat(64), images: [2, 3],
    } };
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [card, theorem, example, note] })));
    vi.stubGlobal("fetch", fetcher);
    render(<KnowledgeSearch serverBooks={[{ id, title: source.title, subject: "高等数学", count: 4, pageCount: 30 }]} />);
    fireEvent.click(screen.getByRole("button", { name: /后台验收教材/ }));
    await screen.findByRole("region", { name: "教材阅读" });
    expect(screen.getByRole("button", { name: "曲线积分" })).toHaveAttribute("aria-current", "location");
    const definition = screen.getByRole("article", { name: "第二型线积分" });
    expect(definition).toHaveTextContent("对有向曲线积分");
    expect(definition).toHaveTextContent("PDF 第 12–13 页");
    expect(definition).not.toHaveTextContent("fixture.pdf");
    expect(screen.getByRole("article", { name: theorem.title })).toHaveTextContent("曲线分段光滑");
    expect(screen.getByRole("article", { name: note.title })).toHaveTextContent("补充讲义 · 图 2、3");
    const index = screen.getByRole("complementary", { name: "本节速查" });
    fireEvent.click(within(index).getByRole("button", { name: "线积分参数公式 · 公式 2" }));
    await waitFor(() => expect(document.getElementById(theorem.id + "-formula-1")).toHaveFocus());
    fireEvent.click(within(definition).getByText("查看关系"));
    const related = await within(definition).findByRole("group", { name: "同节条目" });
    fireEvent.click(within(related).getByRole("button", { name: theorem.title }));
    await waitFor(() => expect(screen.getByRole("article", { name: theorem.title })).toHaveFocus());
    fireEvent.click(within(index).getByRole("button", { name: "例题与习题" }));
    fireEvent.click(within(index).getByRole("button", { name: example.title }));
    const exercise = screen.getByRole("article", { name: example.title });
    await waitFor(() => expect(exercise.querySelector("details")).toHaveAttribute("open"));
    expect(within(exercise).getByRole("link", { name: "打开智能答疑" })).toHaveAttribute("href", expect.stringContaining("/solve?draft=1#question="));
    expect(fetcher.mock.calls[0][0]).toBe("/api/knowledge/textbook?id=" + id);
  });
  it("restores the user's selected textbook and searches without any model credential", async () => {
    writeTextbookSelection(testTextbook.id);
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: snapshot })));
    vi.stubGlobal("fetch", fetcher);
    renderSearch();
    expect(screen.getByLabelText("检索教材")).toHaveValue(testTextbook.id);
    fireEvent.change(screen.getByLabelText("检索课程知识的问题"), { target: { value: "导数定义" } });
    fireEvent.submit(screen.getByRole("form", { name: "教材知识检索" }));
    await screen.findByText("测试情境：未覆盖该知识");
    const sent = fetcher.mock.calls[0][1];
    expect(JSON.parse(sent.body)).toEqual({ query: "导数定义", mode: "text", textbookIds: [testTextbook.id] });
    expect(sent.headers.Authorization).toBeUndefined();
  });
  it("persists a changed selection and clears stale results when switching textbooks", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: snapshot }))));
    renderSearch();
    fireEvent.change(screen.getByLabelText("检索教材"), { target: { value: testTextbook.id } });
    expect(readTextbookSelection()).toBe(testTextbook.id);
    fireEvent.change(screen.getByLabelText("检索课程知识的问题"), { target: { value: "极值条件" } });
    fireEvent.submit(screen.getByRole("form", { name: "教材知识检索" }));
    await screen.findByText("测试情境：未覆盖该知识");
    fireEvent.change(screen.getByLabelText("检索教材"), { target: { value: "all" } });
    expect(screen.queryByText("测试情境：未覆盖该知识")).not.toBeInTheDocument();
    expect(screen.getByLabelText("检索课程知识的问题")).toHaveValue("极值条件");
    cleanup(); renderSearch();
    expect(screen.getByLabelText("检索教材")).toHaveValue("all");
  });
  it("ignores late responses after the selection changes", async () => {
    let resolve!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => new Promise<Response>((done) => { resolve = done; })));
    renderSearch();
    fireEvent.change(screen.getByLabelText("检索课程知识的问题"), { target: { value: "导数定义" } });
    fireEvent.submit(screen.getByRole("form", { name: "教材知识检索" }));
    fireEvent.change(screen.getByLabelText("检索教材"), { target: { value: testTextbook.id } });
    resolve(new Response(JSON.stringify({ data: snapshot })));
    await waitFor(() => expect(screen.getByRole("button", { name: "检索知识库" })).toBeEnabled());
    expect(screen.queryByText("测试情境：未覆盖该知识")).not.toBeInTheDocument();
  });
  it("preserves the question and selected textbook after request failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    renderSearch();
    fireEvent.change(screen.getByLabelText("检索教材"), { target: { value: testTextbook.id } });
    fireEvent.change(screen.getByLabelText("检索课程知识的问题"), { target: { value: "导数定义" } });
    fireEvent.submit(screen.getByRole("form", { name: "教材知识检索" }));
    await screen.findByRole("alert");
    expect(screen.getByLabelText("检索课程知识的问题")).toHaveValue("导数定义");
    expect(screen.getByLabelText("检索教材")).toHaveValue(testTextbook.id);
  });
});
