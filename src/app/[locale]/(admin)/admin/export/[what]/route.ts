import type { NextRequest } from "next/server";
import { getAdminAccess } from "@/features/admin/access";
import { toCsv } from "@/features/admin/core/csv";
import { makeSheet } from "@/features/admin/export/files";
import { defaultLocale, isLocale } from "@/i18n/locales";
import { businessDay } from "@/lib/format";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const refused = (status: 403 | 404) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/**
 * A list of the panel as a file for Excel, with the filters of the page it was asked from. The
 * database decides who may have it, and keeps a record of who took what.
 */
export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/[locale]/admin/export/[what]">,
) {
  const { locale, what } = await params;
  await getAdminAccess("/admin");
  let sheet;
  try {
    sheet = await makeSheet(
      what,
      isLocale(locale) ? locale : defaultLocale,
      Object.fromEntries(request.nextUrl.searchParams),
    );
  } catch (error) {
    if (error instanceof Error && error.message.endsWith("not_allowed")) return refused(403);
    throw error;
  }
  if (!sheet) return refused(404);

  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_file_taken", {
    p_what: what,
    p_rows: sheet.rows.length,
    p_shop_id: sheet.shop,
  });
  if (error) return refused(403);

  const name = ["tezdukan", what, sheet.about ?? businessDay()].join("-");
  return new Response(toCsv([sheet.heads, ...sheet.rows]), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
