import { practicePdfId } from "@/lib/practice-archive";
import { publicPracticePdfUrl } from "@/lib/public-practice-archives";
import { readPracticePdf } from "@practice-archive-store";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  if (!practicePdfId.test(id)) return new Response(null, { status: 400 });
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    const published = publicPracticePdfUrl(id);
    return published ? Response.redirect(new URL(published, url)) : new Response(null, { status: 404 });
  }
  try {
    const file = await readPracticePdf(id);
    if (!file) return new Response(null, { status: 404 });
    return new Response(file.bytes, { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.name).replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
