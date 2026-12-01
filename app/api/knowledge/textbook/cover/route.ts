import { NextRequest } from "next/server";
import { serverTextbookId } from "@/lib/rag/schema";
import { availableTextbooks } from "@/lib/textbooks";
import { readServerBookCover } from "@server-textbook-store";

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!serverTextbookId.test(id) && !availableTextbooks.some((book) => book.id === id)) {
    return new Response(null, { status: 400 });
  }
  try {
    const cover = await readServerBookCover(id);
    if (!cover) return new Response(null, { status: 404 });
    return new Response(cover, {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
