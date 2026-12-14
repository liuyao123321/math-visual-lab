import { recentRecapRange, type RecapRecords, type RecapMistake } from "@/lib/study-recap";

const demoTopics = ["二重积分", "导数与极值", "矩阵的秩", "条件概率"];
export const recapDemoDate = "2026-11-30";
export const recapDemo: RecapRecords = {
  activityDays: Array.from({ length: 39 }, (_, index) => recentRecapRange(recapDemoDate, 1 + index * 2).start),
  sessions: ["09-14", "10-22", "11-12", "11-18", "11-27"].map((date) => ({ submittedAt: `2026-${date}` })),
  mistakes: Array.from({ length: 24 }, (_, index): RecapMistake => ({
    id: `demo-${index}`, subject: index < 18 ? "高等数学" : index < 22 ? "线性代数" : "概率统计",
    question: index === 0 ? "用极坐标计算在第一象限单位圆域上的二重积分 $\\iint_D (x^2+y^2)\\,dx\\,dy$。" : "示例错题",
    createdAt: index < 3 ? "2026-11-12" : recentRecapRange(recapDemoDate, 2 + index * 3).start,
    lastPracticedAt: index === 0 ? "2026-11-22" : index === 14 ? "2026-11-24" : null,
    topics: [demoTopics[index % demoTopics.length]],
    mastery: index < 16 ? "mastered" : "reviewing", errorReason: index === 0 ? "换成极坐标后，我漏掉了面积元里的 r。" : "",
  })),
};
