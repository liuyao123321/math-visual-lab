import { NextRequest, NextResponse } from "next/server";
import { serverTextbookId } from "@/lib/rag/schema";
import { readServerCards } from "@server-textbook-store";

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!serverTextbookId.test(id)) return NextResponse.json({ message: "教材编号无效。" }, { status: 400 });
  try {
    const cards = await readServerCards([id]);
    if (!cards.length) return NextResponse.json({ message: "这份教材尚未收录。" }, { status: 404 });
    return NextResponse.json({ data: cards }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "暂时无法读取教材，请稍后重试。" }, { status: 503 });
  }
}
