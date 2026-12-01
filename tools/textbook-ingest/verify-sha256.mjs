import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

const manifestPath = path.resolve(process.argv[2] ?? "SHA256SUMS.txt");
const directory = path.dirname(manifestPath);
let ok = 0;
const failures = [];
for (const line of readFileSync(manifestPath, "utf8").split(/\r?\n/)) {
  if (!line.trim()) continue;
  const match = line.trim().match(/^([0-9a-f]{64})\s+\*?(.+)$/i);
  if (!match) { failures.push(`无法解析：${line}`); continue; }
  const [, expected, name] = match;
  try {
    const actual = createHash("sha256").update(readFileSync(path.resolve(directory, name))).digest("hex");
    if (actual === expected.toLowerCase()) ok++;
    else failures.push(`哈希不一致：${name}`);
  } catch (error) {
    failures.push(`无法读取：${name}（${error.code ?? error.message}）`);
  }
}
if (failures.length) {
  console.error(`校验失败 ${failures.length} 项：`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`校验通过：${ok} 个文件。`);
}
