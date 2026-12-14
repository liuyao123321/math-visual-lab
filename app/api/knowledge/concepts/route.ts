import { NextRequest, NextResponse } from "next/server";
import { readTextbookConcept, searchTextbookConcepts, textbookConceptIdSchema, textbookConceptQuerySchema } from "@/lib/textbook-concepts";

const invalid = () => NextResponse.json({ message: "请提供有效的概念编号或名称。" }, { status: 400 });
const unavailable = () => NextResponse.json({ message: "暂时无法读取教材概念库。" }, { status: 503 });
const options = { headers: { "Cache-Control": "no-store" } };

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  try {
    if (params.has("id")) {
      const id = textbookConceptIdSchema.safeParse(params.get("id"));
      if (!id.success || params.has("q")) return invalid();
      const result = await readTextbookConcept(id.data);
      if (result.status === "unavailable") return unavailable();
      if (result.status === "not_found") return NextResponse.json({ message: "没有找到这个教材概念。" }, { status: 404 });
      return NextResponse.json({ data: result.data }, options);
    }
    const query = textbookConceptQuerySchema.optional().safeParse(params.get("q") ?? undefined);
    if (!query.success) return invalid();
    const data = await searchTextbookConcepts(query.data);
    return data ? NextResponse.json({ data }, options) : unavailable();
  } catch (error) {
    console.error("Textbook concept query failed", error);
    return unavailable();
  }
}
