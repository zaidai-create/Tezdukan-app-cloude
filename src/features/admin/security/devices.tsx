"use client";

import { Laptop, type LucideIcon, Smartphone } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import type { DoneResult } from "../core/types";
import type { PanelDevice } from "../lock/data";
import { Ago } from "../ui/ago";
import { type Ask, AskDialog } from "../ui/ask-dialog";
import { Rows } from "../ui/panel";
import { useChanges } from "../ui/use-changes";
import { clearPin, type DeviceStep, setDevice } from "./actions";
import { readAgent } from "./agent";

const failed: DoneResult = { ok: false, error: "generic", field: null };

/** Runs one of the two actions here, asks for the PIN when it is wanted, and says what happened. */
function useStep() {
  const { explain, withPin } = useChanges();
  const [pending, setPending] = useState(false);
  const go = async (run: () => Promise<DoneResult>, done: string): Promise<boolean> => {
    setPending(true);
    const answer = await withPin(() => run().catch(() => failed));
    setPending(false);
    if (answer.ok) toast.success(done);
    else toast.error(explain(answer.error));
    return answer.ok;
  };
  return { go, pending };
}

const tones: Record<PanelDevice["state"], StatusTone> = {
  open: "success",
  locked: "neutral",
  out: "neutral",
  waiting: "warning",
  refused: "danger",
};

/** The browsers and phones one person opened the panel with. */
export function Devices({
  devices,
  owner,
  mine = false,
}: {
  devices: PanelDevice[];
  /** Owners may also shut a device out or let a new one in. */
  owner: boolean;
  mine?: boolean;
}) {
  return (
    <Rows>
      {devices.map((device) => (
        <Device key={device.id} device={device} owner={owner} mine={mine} />
      ))}
    </Rows>
  );
}

function Device({ device, owner, mine }: { device: PanelDevice; owner: boolean; mine: boolean }) {
  const t = useTranslations("admin.security");
  const { go, pending } = useStep();
  const [asking, setAsking] = useState<"end" | "refuse" | null>(null);
  const { browser, system, phone } = readAgent(device.agent);
  const Icon: LucideIcon = phone ? Smartphone : Laptop;
  const name = browser && system ? t("deviceOn", { browser, system }) : (system ?? t("unknown"));

  const step = (what: DeviceStep) =>
    go(
      () => setDevice(device.id, what),
      t(what === "approve" ? "approved" : what === "end" ? "ended" : "refused"),
    );
  const asks: Record<"end" | "refuse", Ask> = {
    end: { title: t("endTitle"), body: t("endBody"), confirm: t("end"), danger: true },
    refuse: { title: t("refuseTitle"), body: t("refuseBody"), confirm: t("refuse"), danger: true },
  };
  const signedIn = device.state === "open" || device.state === "locked";

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 lg:px-5">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-glass-well text-ink">
        <Icon aria-hidden className="size-5" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-base font-semibold text-ink">{name}</span>
          {device.here ? (
            <StatusBadge tone="success">{t("here")}</StatusBadge>
          ) : (
            <StatusBadge tone={tones[device.state]}>
              {t(
                device.state === "waiting" && mine ? "state.waitingMine" : `state.${device.state}`,
              )}
            </StatusBadge>
          )}
        </p>
        <p className="mt-0.5 text-sm text-muted">
          {t("lastSeen")} <Ago value={device.last_at} />
          {device.ip ? (
            <>
              {" · "}
              <bdi dir="ltr" className="num">
                {device.ip}
              </bdi>
            </>
          ) : null}
        </p>
      </div>
      <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:*:grow">
        {owner && (device.state === "waiting" || device.state === "refused") ? (
          <Button
            variant={device.state === "waiting" ? "primary" : "secondary"}
            size="sm"
            loading={pending}
            onClick={() => void step("approve")}
          >
            {t("approve")}
          </Button>
        ) : null}
        {signedIn && !device.here ? (
          <Button variant="secondary" size="sm" onClick={() => setAsking("end")}>
            {t("end")}
          </Button>
        ) : null}
        {owner && !device.here && device.state !== "refused" ? (
          <Button variant="danger-soft" size="sm" onClick={() => setAsking("refuse")}>
            {t("refuse")}
          </Button>
        ) : null}
      </div>
      <AskDialog
        open={asking !== null}
        onOpenChange={(open) => (open ? null : setAsking(null))}
        ask={asks[asking ?? "end"]}
        pending={pending}
        onGo={() => step(asking ?? "end")}
      />
    </div>
  );
}

/** Takes a colleague's PIN away after asking, so they can choose a new one. */
export function ClearPin({ id, name }: { id: string; name: string }) {
  const t = useTranslations("admin.security");
  const { go, pending } = useStep();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        {t("clearPin")}
      </Button>
      <AskDialog
        open={open}
        onOpenChange={setOpen}
        ask={{ title: t("clearTitle", { name }), body: t("clearBody"), confirm: t("clearPin") }}
        pending={pending}
        onGo={() => go(() => clearPin(id), t("cleared"))}
      />
    </>
  );
}
