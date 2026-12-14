import { MessageCircleQuestion } from "lucide-react";

export function TutorNavigation({ active }: { active: boolean }) {
  return <a href="/solve" aria-current={active ? "page" : undefined}>
    <MessageCircleQuestion aria-hidden="true" /><span>智能答疑</span>
  </a>;
}
