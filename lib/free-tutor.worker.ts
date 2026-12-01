import { env } from "cloudflare:workers";

const bindings = env as typeof env & {
  MATHLAB_FREE_GLM_API_KEY?: string;
  MATHLAB_FREE_TUTOR_VISITOR?: RateLimit;
  MATHLAB_FREE_TUTOR_TOTAL?: RateLimit;
};

export function freeTutorKey() {
  return bindings.MATHLAB_FREE_GLM_API_KEY?.trim() ?? "";
}

export async function allowFreeTutorRequest(request: Request) {
  const visitor = bindings.MATHLAB_FREE_TUTOR_VISITOR;
  const total = bindings.MATHLAB_FREE_TUTOR_TOTAL;
  if (!visitor || !total) throw new Error("Free tutor rate limit bindings are missing");
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const { success } = await visitor.limit({ key: ip });
  if (!success) return false;
  return (await total.limit({ key: "free-tutor" })).success;
}
