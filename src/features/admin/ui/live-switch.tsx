"use client";

import { useState } from "react";
import { Switch } from "@/components/ui/switch";
import type { Change } from "../core/types";
import { useChanges } from "./use-changes";

/**
 * A switch that takes effect the moment it is moved. It moves at once and goes back if the
 * database says no.
 */
export function LiveSwitch({
  id,
  label,
  checked,
  kind,
  target,
  field,
  inverted = false,
  done,
  disabled,
}: {
  id?: string;
  label: string;
  checked: boolean;
  kind: Change["kind"];
  target: Change["target"];
  field: string;
  /** The database keeps the opposite ("paused"), the switch says "open". */
  inverted?: boolean;
  done?: string;
  disabled?: boolean;
}) {
  const { run, pending } = useChanges();
  const [moved, setMoved] = useState<{ from: boolean; to: boolean } | null>(null);
  // Once the page has read the new value, the moved position is no longer needed.
  const shown = moved && moved.from === checked ? moved.to : checked;
  return (
    <Switch
      id={id}
      aria-label={label}
      checked={shown}
      disabled={disabled || pending}
      onCheckedChange={async (next) => {
        setMoved({ from: checked, to: next });
        const answer = await run(
          [{ kind, target, patch: { [field]: inverted ? !next : next } }],
          done,
        );
        if (!answer.ok) setMoved(null);
      }}
    />
  );
}
