import "server-only";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { read } from "../core/rpc";
import { documentsSchema } from "../core/shapes";
import type { DocumentViews } from "./types";

const waitingSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.string().nullish(),
  phone: z.string().nullable(),
  address_line: z.string().nullable(),
  area: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  submitted_at: z.string().nullable(),
  created_at: z.string(),
  owner_name: z.string().nullable(),
  owner_phone: z.string().nullable(),
  ntn: z.string().nullable(),
  strn: z.string().nullable(),
  documents: documentsSchema.nullable(),
});
export type Waiting = z.infer<typeof waitingSchema>;

export const getApprovals = () =>
  read(
    "admin_approvals",
    {},
    z.object({
      shops: z.array(waitingSchema),
      orgs: z.array(waitingSchema),
      auto_approve: z.boolean(),
    }),
  );

const LINK_SECONDS = 120;

/** Links to private photos that stop working after two minutes: the page shows them at once. */
export async function signDocuments(paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.storage
    .from("kyc-documents")
    .createSignedUrls(paths, LINK_SECONDS);
  if (error || !data) return new Map();
  return new Map(
    data.flatMap((item) =>
      item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : [],
    ),
  );
}

export const documentPaths = (documents: z.infer<typeof documentsSchema>) => [
  documents.cnic_front_path,
  documents.cnic_back_path,
  documents.place_photo_path,
];

export function documentViews(
  item: {
    documents: z.infer<typeof documentsSchema> | null;
    ntn: string | null;
    strn: string | null;
  },
  signed: Map<string, string>,
): DocumentViews | null {
  if (!item.documents) return null;
  return {
    cnic: item.documents.cnic_number,
    ntn: item.ntn,
    strn: item.strn,
    front: signed.get(item.documents.cnic_front_path) ?? null,
    back: signed.get(item.documents.cnic_back_path) ?? null,
    place: signed.get(item.documents.place_photo_path) ?? null,
  };
}
