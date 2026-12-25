import type { StatusTone } from "@/components/ui/status-badge";
import type { JobStatus } from "./schemas";

/** What a person must do something about is amber; red is kept for a problem at the door. */
export const jobTone: Record<JobStatus, StatusTone> = {
  wanted: "warning",
  given: "warning",
  going: "neutral",
  picked: "neutral",
  delivered: "success",
  cancelled: "danger",
};
