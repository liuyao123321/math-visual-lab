import { ReportView } from "@/components/report-view";
import { StudyRecapView } from "@/components/study-recap-view";
import { practiceTopicCatalog } from "@/lib/simulation-matching";

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ recap?: string | string[] }> }) {
  const { recap } = await searchParams;
  if (recap === "demo" || recap === "mine") return <StudyRecapView />;
  return <ReportView topicCatalog={practiceTopicCatalog} />;
}
