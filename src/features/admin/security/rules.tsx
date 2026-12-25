"use client";

import {
  CalendarClock,
  FileSpreadsheet,
  LockKeyhole,
  MonitorSmartphone,
  Sparkles,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { DraftField, DraftSwitch } from "../settings/draft";
import { IconTile, Panel } from "../ui/panel";

/** When the panel locks, who may take files, and what holds back employees. */
export function SecurityRules() {
  const t = useTranslations("admin.security.rules");
  return (
    <>
      <Panel id="lock" icon={LockKeyhole} colour="green" title={t("lock")} hint={t("lockHint")}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <DraftField group="security" field="lock_minutes" />
          <DraftField group="security" field="password_hours" />
          <DraftField group="security" field="pin_minutes" />
        </div>
        <p className="mt-4 border-t border-glass-line pt-3 text-sm text-pretty text-muted">
          {t("note")}
        </p>
      </Panel>
      <Panel
        id="files"
        icon={FileSpreadsheet}
        colour="brick"
        title={t("files")}
        hint={t("filesHint")}
      >
        <DraftField group="security" field="files" />
      </Panel>
      <Panel
        id="employees"
        icon={MonitorSmartphone}
        colour="ocean"
        title={t("team")}
        hint={t("teamHint")}
        flush
      >
        <div className="border-t border-glass-line">
          <DraftSwitch
            group="security"
            field="approve_devices"
            tile={<IconTile icon={MonitorSmartphone} colour="ocean" size="sm" />}
          />
        </div>
        <div className="border-t border-glass-line">
          <DraftSwitch
            group="security"
            field="hours_on"
            tile={<IconTile icon={CalendarClock} colour="amber" size="sm" />}
          />
        </div>
        <div className="grid grid-cols-1 gap-4 border-t border-glass-line px-4 py-4 sm:grid-cols-2 lg:px-5">
          <DraftField group="security" field="hours_from" />
          <DraftField group="security" field="hours_to" />
        </div>
      </Panel>
      <Panel
        id="assistant"
        icon={Sparkles}
        colour="teal"
        title={t("assistant")}
        hint={t("assistantHint")}
        flush
      >
        <div className="border-t border-glass-line">
          <DraftSwitch
            group="security"
            field="assistant"
            tile={<IconTile icon={Sparkles} colour="teal" size="sm" />}
          />
        </div>
      </Panel>
    </>
  );
}
