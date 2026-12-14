// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, it, vi } from "vitest";
import { sha256 } from "./common.mjs";
import { listServerBooks, readServerCards } from "../../lib/server-textbook-store.node";

const folder = mkdtempSync(join(tmpdir(), "mathlab-textbook-db-"));
const config = join(folder, "book.json");
const reviewPath = join(folder, "approved.json");
const demo = join(folder, "demo");
const db = join(folder, "test.sqlite");
const pdf = join(demo, "demo.pdf");
const cli = "tools/textbook-ingest/database.mjs";
const run = (...args: string[]) => spawnSync(process.execPath, args, {
  encoding: "utf8", env: { ...process.env, MATHLAB_TEXTBOOK_DB: db },
});
afterAll(() => {
  vi.unstubAllEnvs();
  const target = resolve(folder);
  if (dirname(target) === resolve(tmpdir()) && basename(target).startsWith("mathlab-textbook-db-")) {
    rmSync(target, { recursive: true, force: true });
  }
});
describe("PDF to backend textbook database", () => {
  it("extracts a real PDF, keeps drafts private, then atomically publishes reviewed cards", async () => {
    vi.stubEnv("MATHLAB_TEXTBOOK_DB", db);
    expect(run("tools/textbook-ingest/demo.mjs", demo).status).toBe(0);
    writeFileSync(config, JSON.stringify({ slug: "test-rolle", title: "数据库验收教材", edition: "自制", subject: "高等数学",
      permissionNote: "自制测试数据", sections: [{ page: 1, title: "4.4 Rolle's theorem" }] }));
    const prepared = run(cli, pdf, config);
    expect(prepared.status, prepared.stderr).toBe(0);
    expect(prepared.stdout).toContain('"draftCandidates": 1');
    expect(await listServerBooks()).toEqual([]);
    const item = { key: "rolle", sectionPage: 1, pageNumber: 1, pageEnd: 1, category: "knowledge",
      conditionState: "specified", reviewNote: "验收夹具，对照自制页的公式及三项条件。",
      card: { title: "罗尔定理", kind: "theorem", statement: "满足条件时，开区间内至少存在一点使导数为零。",
        keywords: ["罗尔定理"], formulas: ["f'(c)=0"], pitfalls: [], conditions: [
          { id: "continuous", text: "闭区间上连续。" }, { id: "differentiable", text: "开区间内可导。" },
          { id: "equal", text: "两端函数值相等。" },
        ] },
    };
    const reviewed = { sourceSha256: sha256(readFileSync(pdf)), reviewedBy: "自制验收数据", cards: [item] };
    writeFileSync(reviewPath, JSON.stringify({ ...reviewed, cards: [item, { ...item, key: "bad", pageEnd: 2 }] }));
    expect(run(cli, pdf, config, "--review", reviewPath).status).toBe(1);
    expect(await listServerBooks()).toEqual([]);
    writeFileSync(reviewPath, JSON.stringify(reviewed));
    for (let i = 0; i < 2; i++) {
      const published = run(cli, pdf, config, "--review", reviewPath);
      expect(published.status, published.stderr).toBe(0);
      expect(published.stdout).toContain('"publishedCount": 1');
    }
    const id = "db-book-test-rolle";
    expect(await listServerBooks()).toEqual([{ id, title: "数据库验收教材", subject: "高等数学", count: 1, pageCount: 1, hasCover: false }]);
    expect(await readServerCards([id])).toMatchObject([{ id: id + ":rolle", reviewStatus: "source_checked",
      conditions: item.card.conditions, source: { pageNumber: 1, section: "4.4 Rolle's theorem", category: "knowledge" } }]);
    expect(await readServerCards(["db-book-not-found"])).toEqual([]);
  }, 25000);
});
