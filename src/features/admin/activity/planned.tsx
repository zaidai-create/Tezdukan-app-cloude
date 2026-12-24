import { CalendarClock } from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { getDescriber } from "../core/describe";
import { Panel, Row, Rows } from "../ui/panel";
import { CancelPlanned } from "./cancel-planned";
import { titleOf } from "./name";
import { getPlanned } from "./schedule";

/**
 * Waiting changes, shown where they were planned. Nothing at all when there are none. `kind`
 * keeps it to one sort of change (messages, on the page that sends them).
 */
export async function PlannedStrip({ kind }: { kind?: string } = {}) {
  const [planned, describe] = await Promise.all([getPlanned(), getDescriber()]);
  const waiting = planned.filter(
    (item) => item.status === "waiting" && (kind === undefined || item.kind === kind),
  );
  if (waiting.length === 0) return null;
  const { t, sentence } = describe;
  return (
    <Panel icon={CalendarClock} colour="amber" title={t("planned.title")} flush>
      <Rows>
        {waiting.slice(0, 5).map((item) => (
          <Row
            key={item.id}
            label={titleOf(t, {
              ...item.preview,
              // Rehearsed, it says "sent"; it has not been yet.
              action:
                item.kind === "broadcast" || !item.preview
                  ? `${item.kind}.saved`
                  : item.preview.action,
            })}
            hint={
              <span className="num">
                <bdi dir="ltr">{formatDateTime(item.run_at)}</bdi>
                {item.preview ? ` · ${sentence(item.preview)}` : null}
              </span>
            }
          >
            {item.can_cancel ? <CancelPlanned id={item.id} /> : null}
          </Row>
        ))}
      </Rows>
    </Panel>
  );
}
