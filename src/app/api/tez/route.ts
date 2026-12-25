import { NextResponse } from "next/server";
import { z } from "zod";
import { askTez } from "@/features/admin/assistant/agent";
import { askSchema, type TezError } from "@/features/admin/assistant/schemas";
import { getAiConfig } from "@/lib/ai/config";
import { GeminiError } from "@/lib/ai/gemini";
import { getShellSession } from "@/lib/auth/session";
import { getMyAccess } from "@/lib/platform/config";
import { getSupabaseServerClient } from "@/lib/supabase/server";

// Several looks at the database and several answers of the model for one question.
export const maxDuration = 60;

const refuse = (error: TezError | "invalid_request", status: number) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

const gateSchema = z.object({ named: z.array(z.object({ id: z.uuid(), name: z.string() })) });

/**
 * Tez for the team. Shut like the rest of the panel until the password and the PIN are typed;
 * the database checks that once more, and the owner's switch, before a word leaves
 * (admin_assistant).
 */
export async function POST(request: Request) {
  const [session, access] = await Promise.all([getShellSession(), getMyAccess()]);
  if (!session || !access.team) return refuse("not_allowed", 401);
  if (!access.open) return refuse("panel_locked", 401);

  const parsed = askSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse("invalid_request", 400);

  const supabase = await getSupabaseServerClient();
  const gate = await supabase.rpc("admin_assistant", { p_text: parsed.data.message });
  if (gate.error) {
    const message: string = gate.error.message;
    if (message === "assistant_off") return refuse("assistant_off", 503);
    if (message === "rate_limited") return refuse("rate_limited", 429);
    if (message === "panel_locked") return refuse("panel_locked", 401);
    console.error("[tez] gate", message);
    return refuse("not_allowed", 403);
  }
  // Names it could not check for would leave as they are: no answer is better.
  const named = gateSchema.safeParse(gate.data);
  if (!named.success) return refuse("agent_unavailable", 503);

  const ai = getAiConfig();
  if (!ai.configured) return refuse("ai_not_configured", 503);
  if (ai.AI_PROVIDER !== "gemini") return refuse("agent_unavailable", 503);

  try {
    const answer = await askTez({
      desks: access.desks,
      ask: parsed.data,
      named: named.data.named,
    });
    if (!answer.reply && answer.links.length === 0 && answer.cards.length === 0) {
      return refuse("agent_unavailable", 503);
    }
    return NextResponse.json(answer, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    // Google's free tier is often busy (503) or out of quota (429): try again in a moment.
    const busy = error instanceof GeminiError && (error.status === 429 || error.status === 503);
    console.error("[tez]", error instanceof Error ? error.message : "failed");
    return busy ? refuse("busy", 429) : refuse("agent_unavailable", 503);
  }
}
