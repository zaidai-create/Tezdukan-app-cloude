import "server-only";
import { z } from "zod";
import { isSandboxSms } from "@/features/auth/sms-sandbox";
import { getAiConfig } from "@/lib/ai/config";
import { publicEnv } from "@/lib/env";
import { geocodingProvider } from "@/lib/integrations/geocoding";
import { pushMode } from "@/lib/integrations/push";
import { sttProvider } from "@/lib/integrations/stt";
import { hasAdminClient } from "@/lib/supabase/admin";
import { read } from "../core/rpc";

/** The database's own small jobs, by the names pg_cron knows them, and how often each runs. */
const everyMinutes = {
  "tezdukan-schedule": 1,
  "tezdukan-push-flush": 1,
  "tezdukan-followups": 5,
  "tezdukan-orders": 1,
  "tezdukan-care": 1,
} as const;
export type JobName = keyof typeof everyMinutes;
export const jobNames = Object.keys(everyMinutes) as JobName[];

const healthSchema = z.object({
  database_time: z.string(),
  jobs: z.array(
    z.object({ name: z.string(), last_at: z.string().nullable(), ok: z.boolean().nullable() }),
  ),
  /** People whose phone can get a notification. */
  phones_reachable: z.number(),
  /** Planned changes that did not work, in the last seven days. */
  schedule_failed: z.number(),
});

/** This many turns without a sound means a job has stopped. */
const LATE_TURNS = 4;

export async function getHealth() {
  const started = performance.now();
  const health = await read("admin_health", {}, healthSchema);
  const answered = Math.round(performance.now() - started);
  const now = Date.parse(health.database_time);
  return {
    ...health,
    /** How long the database took to answer, in milliseconds. */
    answered,
    jobs: jobNames.map((name) => {
      const job = health.jobs.find((item) => item.name === name);
      const last = job?.last_at ?? null;
      const state =
        last === null || now - Date.parse(last) > LATE_TURNS * everyMinutes[name] * 60_000
          ? ("stopped" as const)
          : job?.ok === false
            ? ("failed" as const)
            : ("running" as const);
      return { name, last, state };
    }),
  };
}

export const serviceIds = [
  "sms",
  "push",
  "assistant",
  "voice",
  "maps",
  "google",
  "accounts",
] as const;
export type Service = {
  id: (typeof serviceIds)[number];
  /** on: the real thing · sandbox: a stand-in that says so · off: not there. */
  state: "on" | "sandbox" | "off";
  /** The settings on the server that switch it on. None: a setting alone does not. */
  needs: string[];
};

/** What the server's own settings switch on. Names only: a key never leaves the server. */
export function getServices(): Service[] {
  const state = (real: boolean, otherwise: "sandbox" | "off" = "sandbox") =>
    real ? ("on" as const) : otherwise;
  return [
    // No SMS company is connected in the code yet, whatever the setting says.
    { id: "sms", state: isSandboxSms() ? "sandbox" : "off", needs: [] },
    {
      id: "push",
      state: state(pushMode() === "web_push"),
      needs: ["NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"],
    },
    { id: "assistant", state: state(getAiConfig().configured, "off"), needs: ["GEMINI_API_KEY"] },
    { id: "voice", state: state(sttProvider() !== "browser"), needs: ["GEMINI_API_KEY"] },
    {
      id: "maps",
      state: state(geocodingProvider() !== "sandbox"),
      needs: ["GEOCODING_PROVIDER"],
    },
    {
      id: "google",
      state: state(publicEnv.NEXT_PUBLIC_GOOGLE_SIGN_IN === "on", "off"),
      needs: ["NEXT_PUBLIC_GOOGLE_SIGN_IN"],
    },
    { id: "accounts", state: state(hasAdminClient(), "off"), needs: ["SUPABASE_SECRET_KEY"] },
  ];
}
