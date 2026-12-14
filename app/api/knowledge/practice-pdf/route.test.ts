import { describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { readPracticePdf } from "@practice-archive-store";
import { publicPracticeArchives } from "@/lib/public-practice-archives";

vi.mock("@practice-archive-store", () => ({ readPracticePdf: vi.fn() }));
const fileId = "a".repeat(64);

describe("practice PDF file route", () => {
  it("returns a PDF for a valid local archive request", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.7").buffer;
    vi.mocked(readPracticePdf).mockResolvedValueOnce({ bytes, name: "期末卷.pdf" });
    const response = await GET(new Request(`http://localhost/api/knowledge/practice-pdf?id=${fileId}`));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).toBe("%PDF-1.7");
  });

  it("redirects a published PDF to its public asset without reading the local archive", async () => {
    vi.mocked(readPracticePdf).mockClear();
    const [{ id }] = publicPracticeArchives[0].files;
    const response = await GET(new Request(`https://example.com/api/knowledge/practice-pdf?id=${id}`));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`https://example.com/practice-archive/${id}.pdf`);
    expect(readPracticePdf).not.toHaveBeenCalled();
  });

  it("returns 404 for an unpublished PDF and rejects invalid IDs", async () => {
    vi.mocked(readPracticePdf).mockClear();
    expect((await GET(new Request(`https://example.com/api/knowledge/practice-pdf?id=${fileId}`))).status).toBe(404);
    expect((await GET(new Request("http://127.0.0.1/api/knowledge/practice-pdf?id=../other"))).status).toBe(400);
    expect(readPracticePdf).not.toHaveBeenCalled();
  });
});
