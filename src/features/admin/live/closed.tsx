"use client";

import { Phone, Power, StoreIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { telHref } from "@/lib/contact";
import { ActionButton } from "../ui/action-button";
import { Note } from "../ui/note";
import type { Live } from "./schemas";

/** Dukans that closed by themselves because they kept missing orders, until somebody opens them. */
export function ClosedDukans({ closed, mayOpen }: { closed: Live["closed"]; mayOpen: boolean }) {
  const t = useTranslations("admin.live");
  return closed.map((shop) => {
    const tel = telHref(shop.phone);
    return (
      <Note
        key={shop.id}
        icon={StoreIcon}
        title={
          <Link
            href={`/admin/shops/${shop.id}`}
            className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("closed.title", { name: `\u2068${shop.name}\u2069` })}
          </Link>
        }
        action={
          <span className="flex flex-wrap gap-2">
            {tel ? (
              <Button asChild size="md" variant="secondary">
                <a href={tel}>
                  <Phone aria-hidden strokeWidth={1.75} />
                  {t("callDukan")}
                </a>
              </Button>
            ) : null}
            {mayOpen ? (
              <ActionButton
                size="md"
                variant="primary"
                change={{
                  kind: "entity",
                  target: { entity: "storefront", id: shop.id },
                  patch: { is_live: true },
                }}
                done={t("closed.opened")}
              >
                <Power aria-hidden strokeWidth={1.75} />
                {t("closed.open")}
              </ActionButton>
            ) : null}
          </span>
        }
      >
        {t("closed.body", { orders: String(shop.orders) })}
      </Note>
    );
  });
}
