import "server-only";
import { getMyAccess } from "@/lib/platform/config";
import { FileButton } from "./file-buttons";

/**
 * The list on screen as a file for Excel or Google Sheets, with the same filters. Only for those
 * the owner lets take files (Security, Rules); the export route and the database check it again.
 */
export async function DownloadButton({ href }: { href: string }) {
  const { files } = await getMyAccess();
  return files ? <FileButton href={href} /> : null;
}
