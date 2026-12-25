import { type AdminAccess, hasDesk } from "../access";

/** Say sorry to a customer with a coupon (admin_give_coupon checks it again, and how much). */
export const mayGive = (access: AdminAccess): boolean =>
  hasDesk(access, "orders", "support", "people", "growth");
