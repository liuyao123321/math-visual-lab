import { ReportView } from "@/components/report-view";
import { StudyRecapView } from "@/components/study-recap-view";

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ recap?: string | string[] }> }) {
  const { recap } = await searchParams;
  if (recap === "demo" || recap === "mine") return <StudyRecapView demo={recap === "demo"} />;
  return <ReportView />;
}
