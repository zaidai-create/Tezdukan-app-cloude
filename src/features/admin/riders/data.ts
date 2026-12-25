import "server-only";
import { cache } from "react";
import { read } from "../core/rpc";
import { oneRiderSchema, ridersSchema } from "./schemas";

/** Every rider and every order that has one, or needs one. */
export const getRiders = cache(async () => ({
  ...(await read("admin_riders", {}, ridersSchema)),
  now: Date.now(),
}));

/** One rider with the last deliveries and the account; null when there is no such rider. */
export const getRider = (id: string) =>
  read("admin_rider", { p_id: id }, oneRiderSchema).catch((error: unknown) => {
    if (error instanceof Error && error.message.endsWith("not_found")) return null;
    throw error;
  });
