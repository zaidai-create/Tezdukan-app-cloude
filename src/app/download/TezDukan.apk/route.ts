import { NextResponse } from "next/server";
import { getAndroidRelease } from "@/lib/platform/contact";

/** One lasting link to the newest Android app, for posters and WhatsApp. */
export async function GET(request: Request) {
  const { url } = await getAndroidRelease();
  return NextResponse.redirect(new URL(url, request.url), {
    status: 307,
    headers: { "Cache-Control": "no-store" },
  });
}
