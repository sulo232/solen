export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase";
import { applyRateLimit, generalLimiter } from "@/lib/ratelimit";
import { validateBody, profileNotificationsMarkReadSchema } from "@/lib/validations";

/**
 * CUSTOMER notifications (audit gap #4) — the READ side of the long-existing write path
 * (lib/notifications.ts sendNotification() inserts rows for 22 event types).
 * Lives under /api/profile/* because /api/notifications is the OWNER dashboard's
 * synthetic feed (dashboard NotificationCenter) — different audience, don't mix.
 * RLS on public.notifications already scopes select/update to auth.uid() = user_id.
 *
 *   GET   → { items: latest 50, unread }
 *   PATCH → { all: true } or { ids: [...] } → read = true
 */
// Rows the crons write only as sent-once guards (birthday-messages, rebooking-nudge, welcome-series,
// salon-onboarding). They carry internal English text, so they never reach the customer's feed or badge.
function hideSendMarkers<Q extends { not: (c: string, op: string, v: string) => Q }>(q: Q): Q {
  return q
    .not("type", "in", "(birthday_message,rebooking_nudge)")
    .not("type", "like", "welcome_series_day%")
    .not("type", "like", "salon_onboarding_day%");
}

export async function GET() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ message: "Unauthorized", code: "UNAUTHORIZED" }, { status: 401 });

  const [listRes, unreadRes] = await Promise.all([
    hideSendMarkers(
      supabase
        .from("notifications")
        .select("id, type, title, body, data, read, created_at")
        .eq("user_id", user.id),
    )
      .order("created_at", { ascending: false })
      .limit(50),
    hideSendMarkers(
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("read", false),
    ),
  ]);

  if (listRes.error) {
    console.error("[profile/notifications] list failed:", listRes.error.message);
    return NextResponse.json({ message: listRes.error.message, code: "DB_ERROR" }, { status: 500 });
  }

  return NextResponse.json({ items: listRes.data ?? [], unread: unreadRes.count ?? 0 });
}

export async function PATCH(request: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ message: "Unauthorized", code: "UNAUTHORIZED" }, { status: 401 });

  const rateLimited = await applyRateLimit(generalLimiter, { userId: user.id });
  if (rateLimited) return rateLimited;

  const rawBody = await request.json().catch(() => ({}));
  const { data: body, error: validationError } = validateBody(profileNotificationsMarkReadSchema, rawBody);
  if (validationError) {
    return NextResponse.json({ message: "Provide ids[] or all:true", code: "BAD_REQUEST" }, { status: 400 });
  }
  let query = supabase.from("notifications").update({ read: true }).eq("user_id", user.id);
  if (body.all === true) {
    query = query.eq("read", false);
  } else if (body.ids && body.ids.length > 0) {
    query = query.in("id", body.ids);
  } else {
    return NextResponse.json({ message: "Provide ids[] or all:true", code: "BAD_REQUEST" }, { status: 400 });
  }

  const { error } = await query;
  if (error) {
    console.error("[profile/notifications] mark-read failed:", error.message);
    return NextResponse.json({ message: error.message, code: "DB_ERROR" }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}
