import { matchPractice, practiceQuestionFromBank, type PracticeBasis } from "./imported-practice";
import { practiceTextKey, type PracticeTopic } from "./practice-training";
import { simulationPracticeBank } from "./simulation-practice";

const chapters = [
  { id: "chapter:multivariable", label: "多元函数微分", tags: /多元函数|二元函数|偏导|全微分|隐函数|雅可比|方向导数|梯度|条件极值|条件最值|曲面切平面/ },
  { id: "chapter:multiple-integrals", label: "重积分", tags: /重积分|极坐标积分|柱坐标|球坐标|交换积分次序|极坐标换元/ },
  { id: "chapter:vector-integrals", label: "曲线与曲面积分", tags: /曲[线面]积分|路径无关|格林|高斯|斯托克斯|通量|旋度|散度/ },
  { id: "chapter:series", label: "无穷级数", tags: /级数|收敛半径|收敛域|收敛区间|一致收敛|傅里叶/ },
  { id: "chapter:limits", label: "极限与连续", tags: /极限|无穷[小大]|间断|连续性|数列收敛/ },
  { id: "chapter:single-variable", label: "一元函数微积分", tags: /导数|可导|中值定理|罗尔|定积分|积分换元|反常积分|分部积分|泰勒|切线方程|旋转体/ },
];

const bank = simulationPracticeBank.flatMap(({ source, paper }) => paper.questions.map((question) => ({
  subject: question.subject,
  tags: [question.questionType, ...question.topics],
  question: practiceQuestionFromBank(question, question.choices, source, question.id),
})));
type BankEntry = typeof bank[number];
type PracticeQuestion = BankEntry["question"];

function chapterMatches(chapter: typeof chapters[number], tags: string[]) {
  if (chapter.id === "chapter:single-variable" && chapters[0].tags.test(tags.join(" "))) return false;
  return tags.includes(chapter.label) || tags.some((tag) => chapter.tags.test(tag));
}

function hasTopic(entry: BankEntry, id: string) {
  const chapter = chapters.find((chapter) => chapter.id === id);
  return chapter ? chapterMatches(chapter, entry.tags) : entry.tags.some((tag) => practiceTextKey(tag) === id);
}

const chapterLabelKeys = new Set(chapters.map(({ label }) => practiceTextKey(label)));
const availableLabels = new Map(bank.flatMap(({ tags }) => tags.map((tag) => [practiceTextKey(tag), tag] as const)));
export const practiceTopicCatalog: PracticeTopic[] = [
  ...chapters.map(({ id, label }) => ({ id, label, count: bank.filter((entry) => hasTopic(entry, id)).length, chapter: true as const })),
  ...Array.from(availableLabels).filter(([id]) => !chapterLabelKeys.has(id))
    .map(([id, label]) => ({ id, label, count: bank.filter((entry) => hasTopic(entry, id)).length }))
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

export function matchSelectedTopics(topics: string[]) {
  return balance([...new Set(topics)].map((topic) => bank.filter((entry) => hasTopic(entry, topic)).map((entry) => entry.question)));
}

export function matchPracticeHistory(history: PracticeBasis[]) {
  return balance(history.map((basis) => {
    const direct = matchPractice(basis, simulationPracticeBank);
    const tags = [basis.questionType, ...basis.topics];
    const related = chapters.filter((chapter) => chapterMatches(chapter, tags));
    const group = bank.filter((entry) => entry.subject === basis.subject
      && related.some((chapter) => chapterMatches(chapter, entry.tags))).map((entry) => entry.question);
    return [...direct, ...group];
  }));
}
