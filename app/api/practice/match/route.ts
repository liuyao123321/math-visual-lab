import { matchPractice, practiceBasisSchema } from "@/lib/imported-practice";
import { simulationPracticeBank } from "@/lib/simulation-practice";
import { matchPracticeHistory, matchSelectedTopics } from "@/lib/simulation-matching";
import { practiceTrainingRequestSchema } from "@/lib/practice-training";

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const training = practiceTrainingRequestSchema.safeParse(body);
  if (training.success) {
    const selection = training.data;
    const questions = selection.mode === "topics" ? matchSelectedTopics(selection.topics, selection.limit) : matchPracticeHistory(selection.history, selection.limit);
    return Response.json({ questions });
  }
  const basis = practiceBasisSchema.safeParse(body);
  if (!basis.success) return Response.json({ error: "缺少有效的学科、题型或知识点。" }, { status: 400 });
  return Response.json({ questions: matchPractice(basis.data, simulationPracticeBank) });
}
