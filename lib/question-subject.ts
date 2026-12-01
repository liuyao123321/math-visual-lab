import type { MistakeRecord, SolveResult } from "./math-schema";

type RecognizedSubject = Exclude<SolveResult["subject"], "其他">;

export const questionSubjectInstruction = "科目依据题目实际考查的任务选择，不受用户主修科目、学习偏好或 JSON 示例值影响。行列式、二次型、特征值和正交变换通常属于线性代数；极限、导数、积分通常属于高等数学；随机变量、概率分布和统计推断属于概率统计。交叉题按主要任务判断，不确定时使用其他。";

const signals: ReadonlyArray<readonly [RecognizedSubject, RegExp]> = [
  ["线性代数", /行列式|二次型|正交(?:变换|矩阵|对角化|基)|特征值|特征向量|线性(?:方程组|无关|相关|组合|变换|空间)|矩阵(?:乘法|的秩|可逆|对角化)|逆矩阵|向量空间|determinant\b|quadratic form\b|eigen(?:value|vector)s?\b|row echelon\b|\\det\b|\\begin\s*\{[vV]matrix\}/i],
  ["概率统计", /随机(?:变量|事件|向量|过程|样本)|概率(?:分布|密度|函数|为)|条件概率|求(?:其|该事件的|出现的)?概率|贝叶斯|正态分布|二项分布|泊松分布|取值概率|分布函数|方差|置信区间|假设检验|random variable\b|probability\b|normal distribution\b|confidence interval\b/i],
  ["高等数学", /极限|导数|求导|可导|偏导|梯度|微分|积分|幂级数|数项级数|泰勒|雅可比|海森矩阵|derivative\b|integral\b|differentiat(?:e|ion)\b|taylor series\b/i],
];

export function inferQuestionSubject(question: string): RecognizedSubject | undefined {
  // A named Jacobian determinant is a change-of-variables cue, not a standalone determinant exercise.
  const text = question.normalize("NFKC").replace(/(?:雅可比|Jacobian)\s*(?:矩阵的?)?\s*(?:行列式|determinant)/gi, "雅可比");
  const matches = signals.filter(([, expression]) => expression.test(text));
  if (matches.length === 1) return matches[0][0];
  if (matches.length > 1) return undefined;
}

export function correctSolveSubject(solution: SolveResult, question = solution.normalizedQuestion): SolveResult {
  const subject = inferQuestionSubject(question);
  return subject && subject !== solution.subject ? { ...solution, subject } : solution;
}

export function correctMistakeSubject(record: MistakeRecord): MistakeRecord {
  const subject = inferQuestionSubject(record.question);
  if (!subject || (record.subject === subject && record.solution.subject === subject)) return record;
  return { ...record, subject, solution: { ...record.solution, subject } };
}
