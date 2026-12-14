import { matchPractice, practiceQuestionFromBank, type PracticeBasis } from "./imported-practice";
import { practiceTextKey, type PracticeTopic } from "./practice-training";
import { simulationPracticeBank } from "./simulation-practice";

const chapters = [
  { id: "chapter:multivariable", subject: "高等数学", label: "多元函数微分", tags: /多元函数|二元函数|偏导|全微分|隐函数|雅可比|方向导数|梯度|条件极值|条件最值|曲面切平面/ },
  { id: "chapter:multiple-integrals", subject: "高等数学", label: "重积分", tags: /重积分|极坐标积分|柱坐标|球坐标|交换积分次序|极坐标换元/ },
  { id: "chapter:vector-integrals", subject: "高等数学", label: "曲线与曲面积分", tags: /曲[线面]积分|路径无关|格林|高斯|斯托克斯|通量|旋度|散度/ },
  { id: "chapter:series", subject: "高等数学", label: "无穷级数", tags: /级数|收敛半径|收敛域|收敛区间|一致收敛|傅里叶/ },
  { id: "chapter:limits", subject: "高等数学", label: "极限与连续", tags: /极限|无穷[小大]|间断|连续性|数列收敛/ },
  { id: "chapter:single-variable", subject: "高等数学", label: "一元函数微积分", tags: /导数|可导|中值定理|罗尔|定积分|积分换元|反常积分|分部积分|泰勒|切线方程|旋转体/ },
  { id: "chapter:la-matrix", subject: "线性代数", label: "行列式与矩阵", tags: /行列式|矩阵(?!的相似)|伴随|初等|分块/ },
  { id: "chapter:la-vector", subject: "线性代数", label: "向量与线性方程组", tags: /向量|方程组|秩|空间直线/ },
  { id: "chapter:la-eigen", subject: "线性代数", label: "特征值、相似与二次型", tags: /特征|相似|换基|二次型|二次曲面|合同|惯性/ },
  { id: "chapter:prob-basics", subject: "概率统计", label: "随机事件与概率分布", tags: /事件|二项分布|正态分布|概率密度|最大值|最小值|分位数/ },
  { id: "chapter:prob-limit", subject: "概率统计", label: "中心极限定理与抽样分布", tags: /中心极限|切比雪夫|t分布|F分布|样本均值/ },
  { id: "chapter:prob-inference", subject: "概率统计", label: "参数估计与假设检验", tags: /置信区间|估计|无偏|显著性|第一类错误|检验/ },
];

const bank = simulationPracticeBank.flatMap(({ source, paper }) => paper.questions.map((question) => ({
  subject: question.subject,
  tags: [question.questionType, ...question.topics],
  question: practiceQuestionFromBank(question, question.choices, source, question.id),
})));
type BankEntry = typeof bank[number];
type PracticeQuestion = BankEntry["question"];

function chapterMatches(chapter: typeof chapters[number], tags: string[], subject?: string) {
  if (subject && subject !== chapter.subject) return false;
  if (chapter.id === "chapter:single-variable" && chapters[0].tags.test(tags.join(" "))) return false;
  return tags.includes(chapter.label) || tags.some((tag) => chapter.tags.test(tag));
}

function hasTopic(entry: BankEntry, id: string) {
  const chapter = chapters.find((chapter) => chapter.id === id);
  return chapter ? chapterMatches(chapter, entry.tags, entry.subject) : entry.tags.some((tag) => practiceTextKey(tag) === id);
}

const chapterLabelKeys = new Set(chapters.map(({ label }) => practiceTextKey(label)));
const availableLabels = new Map<string, { id: string; label: string; subject: string }>();
for (const { subject, tags } of bank) {
  const listed = subject === "高等数学" ? tags : tags.slice(1);
  for (const tag of listed) {
    const key = practiceTextKey(tag);
    const scoped = `${subject}\0${key}`;
    if (!availableLabels.has(scoped)) availableLabels.set(scoped, { id: key, label: tag, subject });
  }
}
// Share only opaque indices with the picker so overlapping topics count once.
const questionKeys = new Map<string, number>();
const bankKeys = bank.map(({ question }) => {
  const key = practiceTextKey(question.question);
  if (!questionKeys.has(key)) questionKeys.set(key, questionKeys.size);
  return questionKeys.get(key)!;
});

function catalogItem(id: string, label: string, subject: string, chapter = false): PracticeTopic {
  const keys = [...new Set(bankKeys.filter((_, index) => bank[index].subject === subject && hasTopic(bank[index], id)))];
  const group = chapters.find((item) => chapterMatches(item, [label], subject))?.label ?? "其他知识点";
  return { id, label, subject, count: keys.length, keys, ...(chapter ? { chapter: true } : { group }) };
}

export const practiceTopicCatalog: PracticeTopic[] = [
  ...chapters.map(({ id, label, subject }) => catalogItem(id, label, subject, true)),
  ...Array.from(availableLabels.values()).filter(({ id }) => !chapterLabelKeys.has(id))
    .map(({ id, label, subject }) => catalogItem(id, label, subject))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "zh-CN")),
].filter(({ count }) => count > 0);

// Take one candidate from each list before taking the next, so that a common
// chapter or a single long tutoring session does not use the entire paper.
function balance(lists: PracticeQuestion[][], limit = 8) {
  const picked: PracticeQuestion[] = [];
  const seen = new Set<string>();
  const depth = Math.max(0, ...lists.map((list) => list.length));
  for (let index = 0; index < depth && picked.length < limit; index++) {
    for (const list of lists) {
      const candidate = list[index];
      if (!candidate) continue;
      const key = practiceTextKey(candidate.question);
      if (seen.has(key)) continue;
      seen.add(key);
      picked.push({ ...candidate, id: "q" + (picked.length + 1) });
      if (picked.length === limit) break;
    }
  }
  return picked;
}

export function matchSelectedTopics(topics: string[], limit = 8) {
  return balance([...new Set(topics)].map((topic) => bank.filter((entry) => hasTopic(entry, topic)).map((entry) => entry.question)), limit);
}

export function matchPracticeHistory(history: PracticeBasis[], limit = 8) {
  return balance(history.map((basis) => {
    const direct = matchPractice(basis, simulationPracticeBank, limit);
    const tags = [basis.questionType, ...basis.topics];
    const related = chapters.filter((chapter) => chapterMatches(chapter, tags, basis.subject));
    const group = bank.filter((entry) => entry.subject === basis.subject
      && related.some((chapter) => chapterMatches(chapter, entry.tags, entry.subject))).map((entry) => entry.question);
    return [...direct, ...group];
  }), limit);
}
