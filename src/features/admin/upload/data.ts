import "server-only";
import { read } from "../core/rpc";
import type { UploadKind } from "./columns";
import { pastSchema } from "./schemas";

/** The last files the team brought in, the newest first. */
export const getUploads = (kind: UploadKind) =>
  read("admin_uploads", { p_entity: kind }, pastSchema);
