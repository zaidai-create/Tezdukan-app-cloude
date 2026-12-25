"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { usePathname, useRouter } from "@/i18n/navigation";
import { chime, chimeLate } from "@/lib/chime";
import { haptic } from "@/lib/haptics";
import { listen } from "@/lib/supabase/live";
import { inScope, notificationSchema, type NotificationScope } from "../schemas";
import { notificationText } from "../text";

/**
 * Listens for new notifications over Realtime while the app is open: refreshes the bell,
 * shows a toast (with a chime for new orders), and refreshes the screen when an order on it
 * changed. Mounted once per shell.
 */
export function NotificationsLive({ scope }: { scope: NotificationScope }) {
  const t = useTranslations("notifications");
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  // The latest values, read from the Realtime callback without resubscribing.
  const latest = useRef({ t, router, pathname, scope });
  useEffect(() => {
    latest.current = { t, router, pathname, scope };
  });

  useEffect(() => {
    return listen((supabase) =>
      supabase.channel(`notifications:${scope.userId}`).on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${scope.userId}`,
        },
        (event) => {
          const { t, router, pathname, scope } = latest.current;
          void queryClient.invalidateQueries({ queryKey: ["notifications", scope.userId] });
          const row = notificationSchema.safeParse(event.new);
          if (!row.success || !inScope(scope, row.data)) return;
          const n = row.data;

          if (n.kind === "chat") void queryClient.invalidateQueries({ queryKey: ["chat"] });
          // Already looking at it: the screen updates itself, no toast needed.
          if (n.link && pathname === n.link) {
            router.refresh();
            return;
          }
          if (n.kind === "order" || n.kind === "delivery") {
            const orderId = typeof n.data.order_id === "string" ? n.data.order_id : null;
            if (orderId && pathname.includes(orderId)) router.refresh();
            if (pathname.endsWith("/orders") || pathname === "/distributor") router.refresh();
          }
          const customerOrderId =
            typeof n.data.customer_order_id === "string" ? n.data.customer_order_id : null;
          if (
            customerOrderId &&
            (pathname.includes(customerOrderId) ||
              pathname.endsWith("/customer-orders") ||
              pathname === "/dukan" ||
              pathname === "/orders" ||
              pathname === "/")
          ) {
            router.refresh();
          }
          if (n.data.event === "order.created" || n.data.event === "customer_order.placed") chime();
          if (n.data.event === "customer_order.remind") chime(chimeLate);

          const text = notificationText(t, n);
          haptic("success");
          toast(text.title, {
            description: text.body ?? undefined,
            action: n.link
              ? {
                  label: t("view"),
                  onClick: () => {
                    if (n.link) router.push(n.link);
                  },
                }
              : undefined,
          });
        },
      ),
    );
  }, [queryClient, scope.userId]);

  return null;
}
