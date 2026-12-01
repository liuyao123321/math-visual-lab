# 内置教材入库工具包

这套工具将 PDF、PowerPoint 和 Word 教材转成知数实验室现有 RAG 语料、教材目录和向量索引。整理人和复核人可通过同一个批次目录交接。运行需要 Node.js 22.13+、Python 3、项目依赖和本地 RAG 编码环境。

**网站后台 PDF 数据库流程见 [教材数据库操作手册](DATABASE.md)**。它直接写 SQLite，不需要重建打包语料文件或导入浏览器 JSON。下文的 stage/publish 保留用于单独维护打包语料。

| 文件 | 用途 |
|---|---|
| `manifest.example.json` | 教材版本、出处、处理页码和主题模板 |
| `extract.mjs` | 根据文件后缀选择 PDF.js 或 Office 提取器，保存原文和检查点 |
| `formula-review.mjs` | 独立输出公式候选、编号疑点和页码覆盖报告，不写正式知识库 |
| `extract-office.py` | 在本机读取 Word 正文及 PowerPoint 幻灯片，旧格式通过 LibreOffice 转换 |
| `draft.mjs` | 按条目标题生成可编辑的候选卡 |
| `review.mjs` | 校验复核结果、原文定位、项目 Schema 和 LaTeX |
| `stage.mjs` | 合并到暂存目录，离线重建索引并生成交付摘要 |
| `publish.mjs` | 核对交付包与当前项目，显式写入时先备份 |
| `render.mjs` | 渲染原页核验图；加 `--formulas` 单独裁出待核对的公式区域 |
| `verify-sha256.mjs` | 校验交接包的 `SHA256SUMS.txt`，兼容 CRLF 行尾 |
| `demo.mjs` | 生成一页自制练习 PDF 和演练清单 |
| [工作流程规范](工作流程规范.md) | 审核标准、恢复、入库验收与回滚 |

在 `math-lab` 目录运行。依赖尚未安装时按项目 README 安装。首次缺少 RAG 编码环境时按 [RAG 环境说明](../../RAG.md) 执行 `npm run rag:setup`。如果需要扫描页 OCR，先运行 `node scripts/prepare-pdf-worker.mjs` 准备项目自带的本地语言文件。

## 先跑一遍样例

以下命令适用于 PowerShell，`$batch` 应指向一个尚未存在的目录。

```powershell
$batch = 'work/textbook-ingest/demo'
node tools/textbook-ingest/demo.mjs $batch
node tools/textbook-ingest/extract.mjs $batch
node tools/textbook-ingest/draft.mjs $batch
```

打开 `$batch/demo.pdf` 和 `$batch/draft.json`。核对标题、结论、公式和三条适用条件。把该候选的 `disposition` 改成 `approve`，并在 `reason` 写明核对结果，例如 `已对照第 1 页，结论、公式和三项适用条件一致`。然后执行下列命令。

```powershell
node tools/textbook-ingest/review.mjs $batch '样例复核人'
node tools/textbook-ingest/stage.mjs $batch
node tools/textbook-ingest/publish.mjs $batch
```

查看 `$batch/delivery/summary.json` 和生成的语料。演练批次只能预检，写入命令会拒绝它。

## 导入正式教材

```powershell
$batch = 'work/textbook-ingest/calculus-mean-value-001'
New-Item -ItemType Directory -Path $batch
Copy-Item tools/textbook-ingest/manifest.example.json "$batch/manifest.json"
```

把原件放进批次目录，在 `manifest.json` 的 `file` 填相对文件名或绝对路径。旧批次的 `pdf` 字段仍可使用。`coverage` 填本批实际范围；`stage` 会与教材目录中已有范围去重合并，因此不必重复抄写前几批的范围。`sourceId` 对应唯一书名、章节及链接。`firstPage` 和 `lastPage` 都从 1 计数，含义随格式而定。清单还接受可选的 `pdfSha256`、`preparedAt`、`scope`、`sectionUrls`；提供 `pdfSha256` 时 `extract` 会与实际文件核对。

| 输入 | `firstPage` / `lastPage` 的含义 | 提取方式 |
|---|---|---|
| `.pdf` | PDF 文件页码，封面也计数 | 本地文本提取。扫描 PDF 可设 `ocr: true`，`ocrLanguage` 可选 `chi_sim`、`eng` 或 `chi_sim+eng`。 |
| `.pptx` / `.ppt` | 按演示文稿顺序的幻灯片编号 | 读取幻灯片正文和表格文字。图形、公式对象和演讲备注需要对照原件补齐所需内容。 |
| `.docx` / `.doc` | 正文分组编号，每 40 个顶层正文块为一组 | 读取正文段落和表格文字。Word 的排版页码需要人工对照记录。 |

`.docx` 和 `.pptx` 仅用 Python 标准库。旧版 `.doc` 和 `.ppt` 需要已安装的 LibreOffice。工具会尝试从 PATH 或 Windows 默认安装目录找到它。也可将 `TEXTBOOK_SOFFICE` 设为 `soffice.com` 或 `soffice` 的完整路径，或者先把原件另存为新版格式。若 Python 命令名称不同，可设置 `TEXTBOOK_PYTHON`。[LibreOffice 命令参数](https://help.libreoffice.org/latest/en-US/text/shared/guide/start_parameters.html)

按样例依次执行 `extract`、`draft`、`review`、`stage` 和 `publish`，每一步成功后再继续。前两步由整理人完成，审核时提供另一位同学的名字。原件没有清晰条目标题时，可在 `draft.json` 按原文块手工拆分和分类。对照原件核对公式、图示和定理适用条件，再通过审核。原文定位保存在批次提取记录和审核台账，网站按现有关键词检索和来源链接展示。

复核前可执行 `node tools/textbook-ingest/render.mjs <批次目录>` 生成全部页图，或附加页码只渲染指定页（例如 `... <批次目录> 52 53`），输出在 `review-pages/`。`review` 会用本地编码器预检每张卡的 512 token 上限，超限会直接报出卡片 ID；若编码环境不可用则只警告。仅做流程演练、使用非人工复核人时，需要显式加 `--allow-automated-review`。

默认暂停有待核对内容的批次。如果团队决定部分发布，可用 `review ... --allow-partial`，并把实际覆盖写入清单，再用该清单重新建立批次。修订已存在的同来源知识卡时使用 `stage ... --replace-cards`，先核对卡片 ID 和差异。

暂存和预检完成后，检查 `delivery/summary.json`、候选与旧数据差异，停止本地开发服务器，再执行写入。`stage` 始终以当前项目语料为基线，同一教材的多批交付包不会自动叠加；若有多批待发布，请按章节顺序逐批 `stage` → `publish`。`stage` 会扫描同教材的其余批次，并提示尚未合并进当前语料的卡片。

```powershell
node tools/textbook-ingest/publish.mjs $batch --apply
```

写入目标是当前项目的三个文件 `data/knowledge/derivatives.json`、`data/knowledge/textbooks.json` 和 `data/rag-index/vectors.json`。备份位于批次内。执行后启动网站并按 [工作流程规范](工作流程规范.md) 验收。新增学科或章节若超出现有检索范围，还需更新项目的范围判定和评测题。

## 将试卷题目加入专项模拟

试卷使用同一套 PDF 提取工具。题库接口按**单题**记录学科、题型、知识点和出处。专项模拟按用户最近一次成功答疑自动选题，同学科内先取同题型，再补充共享具体知识点的题，最多 8 道。

1. 按模板创建试卷批次。`batchId` 为唯一试卷批次编号，`subject` 与答疑分类一致，例如「高等数学」。`title` 填试卷名，`section` 可填年份、场次或来源说明。运行 `extract.mjs`。
2. 从 `pages/` 整理题干，逐题对照 PDF 和答案。创建批次文件 `reviewed-practice.json`，顶层填写 `pdfSha256`（复制 `extraction.json` 中的值）、`reviewedBy` 和 `questions`。每道题参照 [示例卷](../../data/practice/papers.json) 的 `paper.questions`，另加 `sourcePages`，例如 `[2, 3]` 表示题干横跨 PDF 文件第 2、3 页。每题须填写 `subject`、`questionType` 与 `topics`，题型和知识点尽量用答疑中的标准术语。试卷可收录 1–500 道题。
3. 将每道题整理为单选题。`choices.options` 按 A、B、C、D 顺序填写四个不同的选项，每个最多 240 字符。公式用 LaTeX 定界符标记。`choices.correct` 填唯一正确的字母，并核对其内容与 `answerLatex` 一致。运行 `node tools/textbook-ingest/import-practice.mjs $batch` 预检。检查 `practice-entry.json`，再用 `node tools/textbook-ingest/import-practice.mjs $batch --apply` 写入项目题库。重复写入相同批次会跳过，已有同编号的不同内容需要重新编号。
4. 更新项目后，用对应题型完成一次智能答疑，再进入专项模拟验证匹配题目、来源和参考答案。图形题应先整理成能独立作答的文字题，公式和答案仍由复核人逐题确认。
