import "server-only";
import { read } from "../core/rpc";
import { liveSchema } from "./schemas";

/** Everything on its way, in all areas or one. `now` is the server's, so late is late everywhere. */
export async function getLive(area: string | null) {
  const live = await read("admin_live", { p_area: area }, liveSchema);
  return { ...live, now: Date.now() };
}
