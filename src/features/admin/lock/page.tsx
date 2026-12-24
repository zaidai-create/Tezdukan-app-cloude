import { ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { roleHome } from "@/lib/auth/roles";
import { requireSession } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/safe-next";
import { formatPkMobile } from "@/lib/phone";
import { getMyAccess } from "@/lib/platform/config";
import type { SearchParams } from "../core/params";
import { getLock } from "./data";
import { LockScreen } from "./lock-screen";
import { insidePanel } from "./state";

/** The screen before the control panel. It has nothing of the panel in it, not even the menu. */
export async function LockPage({ searchParams }: { searchParams: SearchParams }) {
  const t = await getTranslations("admin.lock");
  return (
    <div
      data-admin
      className="relative isolate flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10 text-ink"
    >
      <div aria-hidden className="awning-light" />
      <div className="flex items-center gap-3">
        <Logo markClassName="size-9" />
        <span className="border-s border-glass-line ps-3 text-sm font-semibold text-muted">
          {t("title")}
        </span>
      </div>
      <Suspense
        fallback={
          <div
            aria-hidden
            className="glass-panel h-[540px] w-full max-w-md animate-pulse rounded-2xl"
          />
        }
      >
        <Door searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Door({ searchParams }: { searchParams: SearchParams }) {
  const [session, access, params, t] = await Promise.all([
    requireSession(),
    getMyAccess(),
    searchParams,
    getTranslations("admin.lock"),
  ]);
  // Not on the team: to their own part of the app.
  if (!access.team) redirect(roleHome[session.activeRole]);
  const next = insidePanel(safeNextPath(params.next, "/admin"));
  const state = await getLock();
  // Already open: the screen itself goes on. A redirect here would also answer the action that
  // has just opened the panel, before the paper code was read.
  return (
    <>
      <LockScreen
        state={state}
        person={{
          name: session.fullName || formatPkMobile(session.phone ?? ""),
          avatarUrl: session.avatarUrl,
        }}
        next={next}
      />
      <p className="flex items-center gap-2 text-sm text-muted">
        <ShieldCheck aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
        {t("safe", { minutes: state.lock_minutes })}
      </p>
    </>
  );
}
