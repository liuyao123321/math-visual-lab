import { access, mkdir, readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { digest, inputFile, main, optionalJson, root, save, sha256 } from "./common.mjs";
import { extractOffice } from "./office-extraction.mjs";
import { findFormulaRegions, ocrRows, pdfTextRows, useOcr } from "./pdf-layout.mjs";

const require = createRequire(import.meta.url);
const pdfVersion = require("pdfjs-dist/package.json").version;

await main("extract", "node tools/textbook-ingest/extract.mjs <批次目录>", async (context, args) => {
  if (args.length) throw new Error("不支持额外参数。");
  const { manifest, file } = context;
  const inputPath = inputFile(context);
  if ((await stat(inputPath)).size > 100 * 1024 * 1024) throw new Error("教材文件超过 100 MB，请先分卷。");
  const bytes = await readFile(inputPath);
  const extension = path.extname(inputPath).toLowerCase();
  if (extension !== ".pdf") return extractOffice(context, inputPath, extension, bytes);
  if (!bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"))) throw new Error(`文件缺少 PDF 签名：${inputPath}`);
  const fingerprint = sha256(bytes);
  if (manifest.pdfSha256 && manifest.pdfSha256 !== fingerprint) {
    throw new Error(`清单中的 pdfSha256 与实际文件不一致：${fingerprint}`);
  }
  const baseline = { manifestHash: digest(manifest), pdfSha256: fingerprint, pdfVersion };
  const previous = await optionalJson(file("extraction.json"));
  // Old batch block IDs are review references. Resume them in legacy mode;
  // new batches get layout evidence without rewriting those references.
  const legacy = previous && digest(previous) === digest(baseline);
  const state = legacy ? baseline : { ...baseline, layoutVersion: 2 };
  if (previous && digest(previous) !== digest(state)) throw new Error("PDF、清单或提取器已变化，请建立新批次。");
  const { getDocument, Util } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const packageDirectory = path.dirname(require.resolve("pdfjs-dist/package.json"));
  const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false,
    standardFontDataUrl: `${path.join(packageDirectory, "standard_fonts")}/`,
    wasmUrl: `${path.join(packageDirectory, "wasm")}/`,
    cMapUrl: `${path.join(packageDirectory, "cmaps")}/`, cMapPacked: true });
  let ocr;
  async function recognize(page) {
    if (!ocr) {
      const langPath = path.join(root, "public/vendor/ocr/lang");
      const languages = manifest.ocrLanguage ?? "chi_sim+eng";
      await Promise.all(languages.split("+").map((language) => access(path.join(langPath, `${language}.traineddata.gz`))));
      const { createWorker } = await import("tesseract.js");
      ocr = await createWorker(languages, 1, { langPath, cacheMethod: "none" });
    }
    const { createCanvas } = await import("@napi-rs/canvas");
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(legacy ? 2.5 : 3, 2600 / Math.max(base.width, base.height)) });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;
    const png = canvas.toBuffer("image/png");
    const result = await ocr.recognize(png, {}, { blocks: !legacy });
    const text = result.data.text.trim().replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, "");
    if (legacy) return { text, confidence: result.data.confidence };
    const rows = ocrRows(result.data, canvas.width, canvas.height);
    // Sparse pass over the right margin can recover formula labels that layout
    // OCR drops or appends to nearby prose. Keep real source coordinates.
    const left = Math.floor(canvas.width * .74);
    let marginRows = [], layoutWarnings = [];
    try {
      const gutter = createCanvas(canvas.width - left, canvas.height);
      gutter.getContext("2d").drawImage(canvas, -left, 0);
      const margin = await ocr.recognize(gutter.toBuffer("image/png"), {
        tessedit_pageseg_mode: "11", tessedit_char_whitelist: "0123456789.．·-()（） ",
      }, { blocks: true });
      marginRows = ocrRows(margin.data, canvas.width, canvas.height, left);
    } catch {
      layoutWarnings = ["页边公式编号补扫失败，已保留全页识别，请对照原页。"];
    }
    return { text, rows, marginRows, layoutWarnings, confidence: result.data.confidence };
  }
  let issues = 0;
  try {
    const pdf = await task.promise;
    if (manifest.lastPage > pdf.numPages) throw new Error(`PDF 只有 ${pdf.numPages} 页。`);
    await mkdir(file("pages"), { recursive: true });
    await save(file("extraction.json"), state);
    for (let number = manifest.firstPage; number <= manifest.lastPage; number++) {
      const output = file(`pages/${number}.json`);
      const cached = await optionalJson(output);
      if (cached?.pdfSha256 === state.pdfSha256 && cached.number === number && cached.status === "extracted"
        && cached.layoutVersion === state.layoutVersion) continue;
      let page;
      let result;
      try {
        page = await pdf.getPage(number);
        const content = await page.getTextContent();
        let method = "pdf-text";
        let confidence;
        let text = content.items.map((item) => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
        let rows = legacy ? [] : pdfTextRows(content.items, page.getViewport({ scale: 1 }), Util.transform);
        let marginRows = [];
        let layoutWarnings = [];
        if (manifest.ocr && (legacy ? !text : useOcr(rows))) {
          const recognized = await recognize(page);
          ({ text, confidence } = recognized); rows = recognized.rows ?? []; marginRows = recognized.marginRows ?? [];
          layoutWarnings = recognized.layoutWarnings ?? [];
          method = "ocr";
        }
        if (!legacy && !manifest.ocr && rows.length && useOcr(rows)) layoutWarnings.push("文字层稀疏或损坏，建议开启 OCR 或核对原页。");
        if (!rows.length) rows = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((text) => ({ text }));
        rows = rows.map((row, index) => ({ ...row, id: `p${number}-b${index + 1}` }));
        const blocks = rows.map(({ id, text, box, group }) => ({ id, text, box, group }));
        result = { status: blocks.length ? "extracted" : "needs_review", method, blocks, confidence,
          ...(!legacy ? { formulaRegions: findFormulaRegions(number, rows, marginRows), layoutWarnings } : {}),
          issue: blocks.length ? null : "无文字，检查空白页或启用 OCR 后创建新批次。" };
      } catch (error) {
        result = { status: "failed", method: null, blocks: [], issue: error.message };
      } finally { page?.cleanup(); }
      await save(output, { number, pdfSha256: state.pdfSha256, layoutVersion: state.layoutVersion, ...result });
      if (result.status !== "extracted") issues++;
      console.log(`PDF 第 ${number}/${manifest.lastPage} 页 ${result.status}`);
    }
  } finally {
    try { await ocr?.terminate(); } finally { await task.destroy(); }
  }
  console.log(`提取检查点已保存，${issues} 页待处理。`);
});
