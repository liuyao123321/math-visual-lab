import { LearningCenter } from "@/components/learning-center";
import { practiceTopicCatalog } from "@/lib/simulation-matching";

export default function PracticePage() {
  return <LearningCenter topicCatalog={practiceTopicCatalog} />;
}
