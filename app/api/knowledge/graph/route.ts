import { NextRequest, NextResponse } from "next/server";
import { readTextbookGraph, searchTextbookGraph, textbookGraphFocusSchema, textbookGraphSearchSchema } from "@/lib/textbook-graph";

const unavailable = () => NextResponse.json({ message: "暂时无法读取教材知识图谱。" }, { status: 503 });
const invalidQuery = () => NextResponse.json({ message: "请提供有效的关键词或知识卡编号。" }, { status: 400 });
const options = { headers: { "Cache-Control": "no-store" } };

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  try {
    if (params.has("focus")) {
      if (params.has("q")) return invalidQuery();
      const parsed = textbookGraphFocusSchema.safeParse({ focus: params.get("focus"), depth: params.get("depth") ?? undefined });
      if (!parsed.success) return invalidQuery();
      const result = await readTextbookGraph(parsed.data);
      if (result.status === "unavailable") return unavailable();
      if (result.status === "not_found") return NextResponse.json({ message: "没有找到这张教材知识卡。" }, { status: 404 });
      return NextResponse.json({ data: result.data }, options);
    }
    const parsed = textbookGraphSearchSchema.safeParse({ query: params.get("q"),
      textbookId: params.get("textbookId") ?? undefined, limit: params.get("limit") ?? undefined });
    if (!parsed.success) return invalidQuery();
    const data = await searchTextbookGraph(parsed.data);
    return data ? NextResponse.json({ data }, options) : unavailable();
  } catch (error) {
    console.error("Textbook graph query failed", error);
    return unavailable();
  }
}
