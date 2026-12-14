import { z } from "zod";
import { ragSnapshotSchema } from "./schema";
import { solutionStepSchema, solveResultSchema } from "../math-schema";

export const tutorProgressType = "application/x-ndjson";
export const solveProgressHeader = "X-MathLab-Solve-Progress";

const progressSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("searching"), query: z.string().max(2000) }),
  z.object({ type: z.literal("retrieved"), snapshot: ragSnapshotSchema }),
]);
export type RagProgress = z.infer<typeof progressSchema>;
const solveProgressSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("step"), step: solutionStepSchema }),
  z.object({ type: z.literal("retry") }),
  z.object({ type: z.literal("answer"), solution: solveResultSchema }),
  z.object({ type: z.literal("timing"), stage: z.enum(["assessment", "retrieval", "generation", "graph"]), ms: z.number().nonnegative() }),
]);
export type SolveProgress = z.infer<typeof solveProgressSchema>;

const resultSchema = z.object({
  type: z.literal("result"),
  status: z.number().int().min(100).max(599),
  payload: z.object({ data: z.unknown().optional(), message: z.string().optional(), code: z.string().optional() }),
});
const tutorEventSchema = z.union([progressSchema, resultSchema, solveProgressSchema]);
export type TutorEvent = z.infer<typeof tutorEventSchema>;

export async function readTutorProgress(body: ReadableStream<Uint8Array>, onProgress?: (progress: RagProgress) => void, onSolve?: (event: SolveProgress) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      if (done && buffer.trim()) lines.push(buffer);
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = tutorEventSchema.parse(JSON.parse(line));
        if (event.type === "result") return event;
        if (event.type === "searching" || event.type === "retrieved") onProgress?.(event);
        else onSolve?.(event);
      }
      if (done) return null;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
