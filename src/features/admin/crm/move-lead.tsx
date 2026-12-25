"use client";

import { ArrowRightLeft, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { ChoiceChips } from "@/components/ui/choice-chips";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useChanges } from "../ui/use-changes";
import { stageIcons } from "./looks";
import { handStages, type LeadStage, type LostReason, lostReasons } from "./schemas";

type Moving = { id: string; name: string };

/**
 * Moves a lead to another stage. Closing one asks why first: the reasons are what the Results
 * page counts. `stage` and `lost_reason` always go together, so Undo brings both back.
 */
export function useMoveLead(around: (work: () => Promise<boolean>, to: LeadStage) => void) {
  const t = useTranslations("admin");
  const { run } = useChanges();
  const [losing, setLosing] = useState<Moving | null>(null);

  const save = useCallback(
    (lead: Moving, stage: LeadStage, reason: LostReason | null) =>
      around(async () => {
        const answer = await run(
          [
            {
              kind: "entity",
              target: { entity: "lead", id: lead.id },
              patch: { stage, lost_reason: reason },
            },
          ],
          t("crm.moved", { name: lead.name, stage: t(`options.stage.${stage}`) }),
        );
        return answer.ok;
      }, stage),
    [around, run, t],
  );

  const move = useCallback(
    (lead: Moving, stage: LeadStage) => {
      if (stage === "lost") setLosing(lead);
      else save(lead, stage, null);
    },
    [save],
  );

  const dialog = (
    <LostDialog
      lead={losing}
      onClose={() => setLosing(null)}
      onChoose={(reason) => {
        if (losing) save(losing, "lost", reason);
        setLosing(null);
      }}
    />
  );
  return { move, dialog };
}

function LostDialog({
  lead,
  onClose,
  onChoose,
}: {
  lead: Moving | null;
  onClose: () => void;
  onChoose: (reason: LostReason) => void;
}) {
  const t = useTranslations("admin");
  const common = useTranslations("common");
  const [reason, setReason] = useState<LostReason | null>(null);
  return (
    <Dialog
      open={lead !== null}
      onOpenChange={(open) => {
        if (open) return;
        setReason(null);
        onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("crm.lostTitle", { name: lead?.name ?? "" })}</DialogTitle>
          <DialogDescription>{t("crm.lostHint")}</DialogDescription>
        </DialogHeader>
        <ChoiceChips
          label={t("crm.lostWhy")}
          options={lostReasons}
          value={reason}
          onChange={setReason}
          render={(item) => t(`options.lost_reason.${item}`)}
        />
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            {common("cancel")}
          </Button>
          <Button
            variant="danger"
            disabled={reason === null}
            onClick={() => {
              if (reason) onChoose(reason);
              setReason(null);
            }}
          >
            {t("crm.lostConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The stages a lead can be moved to by hand, from a button. Works without a mouse. */
export function StageMenu({
  stage,
  onMove,
  children,
  disabled,
}: {
  stage: LeadStage;
  onMove: (stage: LeadStage) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  const t = useTranslations("admin");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        {children}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>{t("crm.moveTo")}</DropdownMenuLabel>
        {handStages.map((item) => {
          const Icon = stageIcons[item];
          return (
            <DropdownMenuItem
              key={item}
              disabled={item === stage}
              onSelect={() => onMove(item)}
              className="min-h-11"
            >
              <Icon aria-hidden strokeWidth={1.75} />
              <span className="flex-1">{t(`options.stage.${item}`)}</span>
              {item === stage ? <Check aria-hidden strokeWidth={2} /> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "Move" on the page of one lead. */
export function MoveButton({ lead, stage }: { lead: Moving; stage: LeadStage }) {
  const t = useTranslations("admin");
  const [pending, setPending] = useState(false);
  const { move, dialog } = useMoveLead(
    useCallback((work) => {
      setPending(true);
      void work().finally(() => setPending(false));
    }, []),
  );
  return (
    <>
      <StageMenu stage={stage} onMove={(to) => move(lead, to)} disabled={pending}>
        <Button variant="secondary" loading={pending}>
          <ArrowRightLeft aria-hidden strokeWidth={1.75} />
          {t("crm.move")}
        </Button>
      </StageMenu>
      {dialog}
    </>
  );
}
