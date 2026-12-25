import { createElement } from "react";
import { topicIcon } from "./topics";

/** The picture of a topic, by the word stored with it. */
export function TopicIcon({ icon, className }: { icon: string; className?: string }) {
  return createElement(topicIcon(icon), {
    "aria-hidden": true,
    className,
    strokeWidth: 1.75,
  });
}
