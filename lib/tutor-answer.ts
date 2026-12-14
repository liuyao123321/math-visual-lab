import { normalizeLatex } from "./formula";

type Answer = { finalAnswerLatex?: string; finalAnswerText?: string };

export const completeAnswerInstruction = "完成题目要求的每一项计算或证明。答案字段必须给出明确的值、解集、化简后的表达式或结论。涉及参数时先解出所有可能值，再实际核对原条件。不得只列待解方程、筛选条件、候选值占位符或留给学生计算。";

export function asksToFinishCalculation(reason: string) {
  const text = reason.normalize("NFKC").replace(/\s+/g, "");
  if (/(?:只|仅)(?:要|给|想看)?(?:一点)?提示|(?:先别|不要|别)(?:直接)?(?:给(?:出)?答案|告诉我答案|算出结果)/.test(text)) return false;
  if (/(?:给(?:我|出)?|告诉我|我要|我想看)(?:这道题的|本题的|具体的)?(?:最终|最后|完整|具体|正确|数值)?(?:答案|结果)|(?:算|解|求)到底/.test(text)) return true;
  return !/怎么|如何|为什么|为何|能否用/.test(text)
    && /[求解算](?:出|得)?[^。！？?]{0,18}(?:的值|是多少|(?:等于|为)多少|具体取值)|直接(?:求|解|算)|[求解算]出(?:来|结果)|(?:给我|帮我|请)(?:计算|算一下|解一下)|(?:等于|是)多少|(?:值|答案|结果)(?:呢|是什么|[?？]$)/.test(text);
}

function answerText(value: string) {
  return normalizeLatex(value).normalize("NFKC")
    .replace(/\\(?:text|textrm|mathrm|operatorname|boxed)\{([^{}]*)\}/g, "$1")
    .replace(/\\(?:left|right|quad|qquad)\b|\\[,;!]/g, " ")
    .trim();
}

const unfinishedAnswer = /待(?:求|计算|验证|代入|定)|尚未(?:求出|算出|验证)|未(?:能|完成)(?:求解|计算)|留给(?:读者|学生|你)|请(?:自行|代入|继续)|(?:取值|等于|为|=)\s*(?:候选值|待定|未定|多少|何值|\?)|^(?:候选值|未给出|省略|不详|略|N\/A|TBD|[-—.…?]+)[。！.]?$/i;
const directionsOnly = /^(?:(?:先|再|然后|只需|需要|应当|必须)\s*)*(?:令|设|将.{0,50}代(?:入|回)|解(?:出|方程)|(?:求|算)出|计算|检查|验证|展开|用.{1,15}(?:求解|计算))/;
const statesConclusion = /(?:计算结果|可得|得到|得出|解得|算得|算出为|因此|所以|故|从而|则|最终)/;
const noOrAnyValue = /无(?:实数|复数|有效)?解|无满足|不存在.{0,25}(?:值|满足|使得)|没有.{0,25}(?:解|值|满足)|(?:任意|所有).{0,20}(?:均|都|皆|成立|可以|满足)|\\(?:var)?nothing/;

export function finalAnswerIssue(answer: Answer, question: string, feedback = "") {
  const targetText = (text: string) => text.normalize("NFKC").replace(/\\[()[\]]|\$/g, "");
  const variable = targetText(feedback).match(/([A-Za-z])\s*的(?:具体)?(?:值|取值)|([A-Za-z])\s*(?:等于|为)?\s*多少/)?.slice(1).find(Boolean)
    ?? targetText(question).match(/(?:求|解出|计算)\s*(?:参数\s*)?([A-Za-z])\s*的(?:值|取值)|(?:当|问|参数)\s*([A-Za-z])\s*(?:等于|为|取)\s*(?:几|多少|何值|什么值)/)?.slice(1).find(Boolean);
  const variableResult = variable && new RegExp(/(?:^|[(,.:;{，。；：\n]|例如|因此|所以|故|得|当|即|只有|为)\s*VAR\s*&?\s*(?:=|为|等于|取值为|\\in(?![A-Za-z]))\s*(?![?=])\S/.source.replace("VAR", variable));
  const answers = [answer.finalAnswerLatex ?? "", answer.finalAnswerText ?? ""].map(answerText);
  const hasResult = answers.some((text) => {
    if (!text || unfinishedAnswer.test(text)) return false;
    if (noOrAnyValue.test(text)) return true;
    if (directionsOnly.test(text) && !statesConclusion.test(text)) return false;
    if (!variableResult) return true;
    if (variableResult.test(text)) return true;
    // Accept a bare exact value or a numerical conclusion for a named scalar.
    return /^(?:[+\-−]?(?:\d+(?:\.\d+)?(?:\/\d+)?|\\(?:[dt]?frac|sqrt)\s*\{|\\pi\b)|(?:答案|结果|取值)(?:为|是|[:：])\s*[+\-−]?\d)/.test(text)
      && !text.includes("=");
  });
  return hasResult ? null : {
    code: "incomplete_answer" as const,
    message: variable
      ? "请真正算出并核对 " + variable + " 的取值，在答案字段明确写出 " + variable + " 的值、解集或无解结论。"
      : "答案字段缺少计算或证明的结论。请完成题目要求并填入实际结果。",
  };
}
