// The local dev server limits shared-key traffic across the single Node process.
let minute = -1;
let used = 0;

export function freeTutorKey() {
  return process.env.MATHLAB_FREE_GLM_API_KEY?.trim() ?? "";
}

export async function allowFreeTutorRequest(_request: Request) {
  void _request;
  const now = Math.floor(Date.now() / 60_000);
  if (minute !== now) {
    minute = now;
    used = 0;
  }
  if (used >= 6) return false;
  used += 1;
  return true;
}
