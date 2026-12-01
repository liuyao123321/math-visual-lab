import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { atomicWrite, digest, inputFile, json, main, sha256 } from "./common.mjs";

const require = createRequire(import.meta.url);
const packageDirectory = path.dirname(require.resolve("pdfjs-dist/package.json"));

await main("render", "node tools/textbook-ingest/render.mjs <批次目录> [--formulas] [页码...]", async (context, rawArgs) => {
  const { manifest, file } = context;
  const renderFormulas = rawArgs.includes("--formulas");
  const args = rawArgs.filter((arg) => arg !== "--formulas");
  const input = inputFile(context);
  if (path.extname(input).toLowerCase() !== ".pdf") {
    throw new Error("页图渲染仅支持 PDF；Office 文件请用原应用打开核对。");
  }
  const pages = args.length ? args.map(Number)
    : Array.from({ length: manifest.lastPage - manifest.firstPage + 1 }, (_, index) => manifest.firstPage + index);
  if (pages.some((number) => !Number.isInteger(number) || number < manifest.firstPage || number > manifest.lastPage)) {
    throw new Error(`页码必须是 ${manifest.firstPage}–${manifest.lastPage} 之间的整数。`);
  }
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { createCanvas } = await import("@napi-rs/canvas");
  const bytes = await readFile(input);
  let fingerprint;
  if (renderFormulas) {
    const state = await json(file("extraction.json"));
    fingerprint = sha256(bytes);
    if (state.pdfSha256 !== fingerprint || state.manifestHash !== digest(manifest) || state.layoutVersion !== 2) {
      throw new Error("公式区域需使用该 PDF 同一批次的布局提取记录，旧批次请用新目录重新提取。");
    }
    await mkdir(file("review-formulas"), { recursive: true });
  }
  const task = getDocument({
    data: new Uint8Array(bytes), isEvalSupported: false,
    standardFontDataUrl: `${path.join(packageDirectory, "standard_fonts")}/`,
    cMapUrl: `${path.join(packageDirectory, "cmaps")}/`, cMapPacked: true,
  });
  const pdf = await task.promise;
  await mkdir(file("review-pages"), { recursive: true });
  try {
    for (const number of pages) {
      const page = await pdf.getPage(number);
      try {
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(2.5, 2600 / Math.max(base.width, base.height)) });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;
        const output = file(`review-pages/p${number}.png`);
        await atomicWrite(output, canvas.toBuffer("image/png"));
        console.log(`${output} ${Math.ceil(viewport.width)}x${Math.ceil(viewport.height)}`);
        if (renderFormulas) {
          const record = await json(file(`pages/${number}.json`));
          if (record.number !== number || record.pdfSha256 !== fingerprint || record.layoutVersion !== 2) throw new Error("页码或布局版本不匹配。");
          for (const region of record.formulaRegions ?? []) {
            const { x0, y0, x1, y1 } = region.reviewBox;
            if (!new RegExp("^p" + number + "-f[1-9][0-9]*$").test(region.id) ||
              ![x0, y0, x1, y1].every((v) => Number.isFinite(v) && v >= 0 && v <= 1) || x1 <= x0 || y1 <= y0) {
              throw new Error("公式复核区域无效：" + region.id);
            }
            const left = Math.floor(x0 * canvas.width), top = Math.floor(y0 * canvas.height);
            // Leave a little visual context below unnumbered formulas, whose
            // detected text box may stop above a bracket or fraction stem.
            const bottom = region.equationNumber ? y1 : Math.min(1, y1 + .009);
            const width = Math.ceil(x1 * canvas.width) - left, height = Math.ceil(bottom * canvas.height) - top;
            const crop = createCanvas(width, height);
            crop.getContext("2d").drawImage(canvas, left, top, width, height, 0, 0, width, height);
            await atomicWrite(file(`review-formulas/${region.id}.png`), crop.toBuffer("image/png"));
          }
        }
      } finally { page.cleanup(); }
    }
  } finally { await task.destroy(); }
});
