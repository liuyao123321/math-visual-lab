import { practiceTopicCatalog } from "@/lib/simulation-matching";
import { MistakesView } from "@/components/mistakes-view";

export default function MistakesPage() {
  return <MistakesView topicCatalog={practiceTopicCatalog} />;
}
