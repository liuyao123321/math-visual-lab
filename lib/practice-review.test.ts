import { describe, expect, it } from "vitest";
import { matchSelectedTopics, practiceTopicCatalog } from "./simulation-matching";
import { availableQuestions, resolvePracticeTopics, practiceTrainingRequestSchema } from "./practice-training";
import { paperSessionSchema } from "./learning-schema";
import { practiceScore, newPracticeMistakes } from "./practice-review";

describe("practice review", () => {
  const topics = resolvePracticeTopics(practiceTopicCatalog, ["多元函数微分", "全微分"]);
  const ids = topics.map(t => t.id);
  const questions = matchSelectedTopics(ids, 15);
  const session = paperSessionSchema.parse({
    id: "test-only", createdAt: "2026-12-13", origin: "imported", submittedAt: "2026-12-13",
    paper: { title: "测试卷", rationale: "测试", questions }, feedback: {},
    answers: { q1: questions[0].choices!.correct, q2: questions[1].choices!.correct === "A" ? "B" : "A" },
  });
  it("matches the unique count and keeps old limits compatible", () => {
    expect(ids).toContain("chapter:multivariable");
    expect(availableQuestions(topics)).toBe(matchSelectedTopics(ids, 10000).length);
    expect(matchSelectedTopics(ids)).toHaveLength(8);
    for (const n of [5,10,15]) expect(matchSelectedTopics(ids,n)).toHaveLength(n);
    expect(practiceTrainingRequestSchema.safeParse({ mode: "topics", topics: ids, limit: 16 }).success).toBe(false);
  });
  it("counts each question per topic and excludes unanswered questions from saved mistakes", () => {
    const score = practiceScore(session)!;
    expect(score).toMatchObject({ percent: 7, correct: 1, skipped: 13 });
    expect(score.topics.get(questions[0].topics[0])?.correct).toBe(1);
    expect(newPracticeMistakes({ ...session, submittedAt: null }, [])).toEqual([]);
    const records = newPracticeMistakes(session, []);
    expect(records).toHaveLength(1);
    expect(records[0].question).toContain(questions[1].question);
    records[0].note = "测试笔记";
    expect(newPracticeMistakes(session, records)).toEqual([]);
    expect(records[0].note).toBe("测试笔记");
  });
});
