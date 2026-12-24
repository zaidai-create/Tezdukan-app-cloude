import { adminErrorKey, type AdminFailure } from "./types";

/** A refusal of the database as the panel understands it: the reason, and the box it is about. */
export const failure = (error: { message: string; details: string | null }): AdminFailure => ({
  ok: false,
  error: adminErrorKey(error.message),
  field: error.details && /^[a-z][a-z0-9_]*$/.test(error.details) ? error.details : null,
});
