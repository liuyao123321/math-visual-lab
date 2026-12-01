import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { root, save } from "./common.mjs";

const directory = path.resolve(process.argv[2] ?? path.join(root, "work/textbook-ingest/demo"));
const lines = [
  "Theorem 4.4: Rolle's theorem",
  "Under the listed conditions, there is an interior point where f' is zero.",
  "Formula: f'(c)=0",
  "Condition: f is continuous on [a,b], with a<b.",
  "Condition: f is differentiable on (a,b).",
  "Condition: f(a)=f(b).",
  "Keywords: Rolle, derivative, equal endpoints",
];
const escaped = (line) => line.replace(/[()\\]/g, "\\$&");
const stream = `BT /F1 12 Tf 45 760 Td ${lines.map((line, index) => `${index ? "0 -22 Td " : ""}(${escaped(line)}) Tj`).join("\n")} ET`;
const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
  "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`];
let pdf = "%PDF-1.4\n";
const offsets = objects.map((object, index) => {
  const offset = Buffer.byteLength(pdf);
  pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  return `${String(offset).padStart(10, "0")} 00000 n `;
});
const xref = Buffer.byteLength(pdf);
pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.join("\n")}\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
await mkdir(path.dirname(directory), { recursive: true });
await mkdir(directory);
await writeFile(path.join(directory, "demo.pdf"), pdf, { flag: "wx" });
await save(path.join(directory, "manifest.json"), {
  batchId: "ingest-demo", textbookId: "openstax-calculus-1", title: "OpenStax · Calculus Volume 1",
  edition: "自制演练 PDF，内容参照第 4.4 节", subject: "高等数学", sourceId: "ingest-demo-rolle",
  section: "4.4 The Mean Value Theorem · 导入演练", sourceUrl: "https://openstax.org/books/calculus-volume-1/pages/4-4-the-mean-value-theorem",
  coverage: "导数、单调性与极值（部分章节，非全书）", permissionNote: "自制演练 PDF，仅作流程验证。",
  preparedBy: "demo-author", topicIds: ["calculus.derivative.mean-value-theorems"], pdf: "demo.pdf", firstPage: 1, lastPage: 1, demo: true,
});
console.log(directory);
