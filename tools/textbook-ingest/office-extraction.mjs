import { spawnSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { digest, optionalJson, save, sha256 } from "./common.mjs";

const supported = new Set([".docx", ".pptx", ".doc", ".ppt"]);
const parser = fileURLToPath(new URL("./extract-office.py", import.meta.url));

export async function extractOffice({ manifest, file }, inputPath, extension, bytes) {
  if (!supported.has(extension)) throw new Error("支持 PDF、DOCX、PPTX、DOC 和 PPT 文件。");
  const state = { manifestHash: digest(manifest), sourceSha256: sha256(bytes), format: extension.slice(1), extractorVersion: 1 };
  const previous = await optionalJson(file("extraction.json"));
  if (previous && digest(previous) !== digest(state)) throw new Error("教材、清单或提取器已变化，请建立新批次。");

  const result = spawnSync(process.env.TEXTBOOK_PYTHON || "python", [parser, inputPath, String(manifest.firstPage), String(manifest.lastPage)], {
    encoding: "utf8", timeout: 180_000, maxBuffer: 24 * 1024 * 1024, windowsHide: true,
    env: { ...process.env, PYTHONUTF8: "1" },
  });
  if (result.error || result.status !== 0) throw new Error(result.stderr?.trim() || result.error?.message || "Office 提取失败。");
  if (sha256(await readFile(inputPath)) !== state.sourceSha256) throw new Error("教材在提取期间发生变化，请重新开始。");

  const { unit, pages } = JSON.parse(result.stdout);
  await mkdir(file("pages"), { recursive: true });
  await save(file("extraction.json"), state);
  for (const { number, lines, issue } of pages) {
    const blocks = lines.map((text, index) => ({ id: `p${number}-b${index + 1}`, text }));
    await save(file(`pages/${number}.json`), { number, unit, sourceSha256: state.sourceSha256,
      method: state.format, blocks, issue, status: blocks.length ? "extracted" : "needs_review" });
  }
  console.log(`已提取 ${pages.length} 个${unit === "slide" ? "幻灯片" : "正文分组"}单元，${pages.filter((page) => page.issue).length} 个带核对提示。`);
}
