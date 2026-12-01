# 教材 PDF 后台入库

从 math-lab 目录运行，使用 Node.js 22.13+ 和项目依赖。扫描教材可先运行 `node scripts/prepare-pdf-worker.mjs` 准备本地 OCR 数据。命令在本机执行，不发送 PDF、不使用学生密钥、不发布网站。

~~~powershell
node tools/textbook-ingest/database.mjs '教材.pdf' '教材配置.json'
node tools/textbook-ingest/database.mjs '教材.pdf' '教材配置.json' --review '复核卡片.json'
~~~

第一条命令处理整份文件，支持 100 MB 以内 PDF，不设人工页数上限。计算 PDF 指纹，按页保存提取检查点，按显式标题产生待审条目。教材、章节及候选先写入数据库，**候选不进入前台和 RAG**。没有清晰标题的页面、公式错读、多栏和跨页版面均需核对原件，候选数量不代表教材覆盖率。

新提取批次会额外生成 `formula-review.json`：公式候选与标题候选独立，记录原页、公式标号、建议核对区域、OCR 文字提示和可能相关的条目。旧提取记录不会被静默重算，报告会标出仍缺布局证据的页。公式核对与验收步骤见 [公式提取与核验](FORMULA-REVIEW.md)。

第二条命令复用提取检查点，把维护者实际核对过的卡片校验后一次写入。可按章节逐步增加卡片。重复运行不重复写入，同 ID 的不同内容会拒绝覆盖，保护已有引用；撤回和版本替换尚未实现。

## 配置文件

~~~json
{
  "slug": "analysis-vol-2",
  "title": "工程数学分析下册",
  "subject": "高等数学",
  "edition": "指定版次",
  "permissionNote": "记录授权来源及使用范围",
  "ocr": true,
  "sections": [{"page": 1, "title": "第一章 · 曲线积分"}]
}
~~~

页码使用 PDF 文件页码，从封面计数。sections 可为数组、指向目录 JSON 的相对文件名，或省略以尝试识别章节。正式全书导入建议提供核对过的目录。sourceSha256 可锁定源文件版本。checkpoints 可列出同一 PDF 的旧提取批次文件夹（相对配置文件），但只允许复用指纹一致且覆盖全书的记录。

## 复核文件

在 `.local-server/textbook-jobs/<slug>/candidates.json` 查看提取报告及候选，对照原 PDF 整理正式卡片。未被识别到标题的条目也可按原件补录。使用报告中的 fileSha256 填写复核文件的 sourceSha256。

~~~json
{
  "sourceSha256": "替换成报告中的64位SHA-256",
  "reviewedBy": "填写复核人",
  "cards": [{
    "key": "rolle-theorem",
    "sectionPage": 1,
    "pageNumber": 1,
    "pageEnd": 1,
    "category": "knowledge",
    "conditionState": "specified",
    "reviewNote": "逐项核对了结论、公式及适用条件",
    "card": {
      "title": "罗尔定理",
      "kind": "theorem",
      "statement": "满足定理条件时，开区间内存在一点，其导数为零。",
      "keywords": ["罗尔定理", "导数"],
      "formulas": ["f'(c)=0"],
      "conditions": [
        {"id": "continuous", "text": "在非退化闭区间上连续。"},
        {"id": "differentiable", "text": "在对应开区间内可导。"},
        {"id": "equal", "text": "两端函数值相等。"}
      ],
      "pitfalls": []
    }
  }]
}
~~~

上例用于说明字段。知识点使用现行 KnowledgeCard 结构；例题和课后题分别使用 category 为 example、exercise，底层 kind 为 excerpt。条件为空须核对原文后填写 none_verified；不能确认的条目留在候选，不得标记已核对。

同一教材可补录来自 DOCX 笔记图片的知识卡。复核文件根部加入 `notes`，其中 `file` 为文件路径（相对路径以复核文件为基准），`sha256` 为笔记指纹；相应卡片加 `noteImages`，按笔记正文图片出现顺序从 1 起编号，按升序填写。此类卡片的 `pageNumber` 和 `pageEnd` 填对应教材节的 `sectionPage`，用于数据库排序；页面显示笔记文件名和图号。可直接对照教材原页的卡片仍填原 PDF 页码。

## 存储与网站

- 数据库是 `.local-server/textbooks.sqlite`；可用 MATHLAB_TEXTBOOK_DB 设置其他路径。后台和网站须使用同一路径。不要移动仍在使用的 WAL 数据库。
- 表关系为教材 → 章节 → 候选 / 正式卡片。正式卡有稳定编号、原文页码、条目类别、现有知识卡结构及审核台账。可按稳定编号扩展跨章节关系和向量索引；树的父子关系并不等同于数学语义知识图谱。
- 本地 Windows Node 模式下，刷新「数学知识库 → 查看教材」。书架仅显示已发布卡片的教材，点开封面按需读取章节和卡片。旧浏览器资料仍可管理，旧 OCR 草稿不参与教材展示和检索。
- 正式后台卡片进入关键词检索和答疑 RAG。课后题可在知识库检索，但不作为答疑依据。旧向量索引不变，新教材暂无向量。线上 Worker 尚未接入这份 SQLite，不对外开放教材写入。
- 试卷仍通过原有后台工具整理，本命令仅处理教材；课后题不会自动进入专项模拟题库。
