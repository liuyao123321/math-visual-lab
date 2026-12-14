import { solutionStepSchema, type SolutionStep } from "./math-schema";

// Only preview closed objects in the root steps array. Braces inside TeX
// strings do not terminate a step. The caller still validates the full JSON.
function stepReader(emit: (step: SolutionStep) => void) {
  let depth = 0, quoted = false, escaped = false, offset = 0, seen = 0;
  return (text: string) => {
    for (; offset < text.length; offset++) {
      const ch = text[offset];
      if (quoted) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') quoted = false;
      } else if (ch === '"') quoted = true;
      else if (ch === "{" || ch === "[") depth++;
      else if (ch === "}" || ch === "]") {
        depth--;
        if (depth !== 2 || ch !== "}" || seen >= 12) continue;
        let partial;
        try { partial = JSON.parse(text.slice(0, offset + 1) + "]}"); }
        catch { continue; }
        if (partial?.status !== "solved" || !Array.isArray(partial.steps) || partial.steps.length !== seen + 1) continue;
        const step = solutionStepSchema.safeParse(partial.steps[seen]);
        if (step.success) { seen++; emit(step.data); }
      }
    }
  };
}

export async function readDeepSeekStream(body: ReadableStream<Uint8Array>, emit: (step: SolutionStep) => void) {
  const preview = stepReader(emit);
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "", content = "", finish: string | undefined;
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = done ? "" : lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === "[DONE]") return { content, finish };
        const event = JSON.parse(data);
        if (event.error) throw new Error("DeepSeek stream failed");
        const choice = event.choices?.[0];
        if (typeof choice?.delta?.content === "string") {
          content += choice.delta.content;
          preview(content);
        }
        if (choice?.finish_reason) finish = choice.finish_reason;
      }
      if (done) {
        if (!finish) throw new Error("Incomplete DeepSeek stream");
        return { content, finish };
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
