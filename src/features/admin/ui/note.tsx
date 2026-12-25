import { cn } from "cn";
import { type LucideIcon, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

/** A line that must not be missed: why something is paused, what is not working. */
export function Note({
  icon: Icon = TriangleAlert,
  tone = "warning",
  title,
  children,
  action,
}: {
  icon?: LucideIcon;
  tone?: "warning" | "danger";
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl px-4 py-3.5 lg:px-5",
        tone === "danger" ? "bg-danger-soft text-danger-ink" : "bg-awning-soft text-awning-ink",
      )}
    >
      <Icon aria-hidden className="size-6 shrink-0" strokeWidth={1.75} />
      <div className="min-w-0 flex-1 basis-52">
        <p className="text-base font-semibold">{title}</p>
        {children ? <p className="text-sm text-pretty">{children}</p> : null}
      </div>
      {action}
    </div>
  );
}
