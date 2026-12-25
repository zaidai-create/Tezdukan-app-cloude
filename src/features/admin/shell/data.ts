import "server-only";
import { cache } from "react";
import { read } from "../core/rpc";
import { type Badges, badgesSchema } from "./schemas";

const none: Badges = { approvals: 0, orders: 0, support: 0, customers: 0, crm: 0, live: 0 };

/** The numbers beside the menu, read once per request. The menu works without them. */
export const getAdminBadges = cache(async (): Promise<Badges> => {
  try {
    return await read("admin_badges", {}, badgesSchema);
  } catch (error) {
    console.error("[admin] badges", error);
    return none;
  }
});
