import { main, save, verifyExtraction } from "./common.mjs";
import { formulaReview } from "./formula-review-report.mjs";

await main("formula-review", "node tools/textbook-ingest/formula-review.mjs <批次目录> [页码...]", async (context, args) => {
  const selected = new Set(args.map(Number));
  const { manifest, file } = context;
  if ([...selected].some((n) => !Number.isInteger(n) || n < manifest.firstPage || n > manifest.lastPage)) throw new Error("公式核对页码必须处于本批次范围内。");
  const { state, pages } = await verifyExtraction(context);
  const report = formulaReview(pages.filter((page) => !selected.size || selected.has(page.number)));
  const output = selected.size ? "formula-review-selection.json" : "formula-review.json";
  await save(file(output), { ...report, pdfSha256: state.pdfSha256 ?? state.sourceSha256 });
  console.log(JSON.stringify(report.summary, null, 2));
});
