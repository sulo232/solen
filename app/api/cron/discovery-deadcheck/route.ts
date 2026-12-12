export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getServerEnv } from "@/lib/env";
import { withCronRun } from "@/lib/cron-run";
import { verifyCronSecret } from "@/lib/cron-auth";

// RING 3a: caps a per-item errors[] array so a bad batch never floods cron_runs.
function capErrors(errs: string[], max = 20): string[] {
  if (errs.length <= max) return errs;
  return [...errs.slice(0, max), `...and ${errs.length - max} more`];
}

// GET /api/cron/discovery-deadcheck
// Weekly cron: scans active discovery looks for DEAD TikToks — videos the creator deleted, made private, or turned
// embedding off. TikTok's oEmbed returns HTTP 400 for those (verified: that's exactly how the one dead look was
// found). Dead looks are hidden (is_active=false) and logged. We hide because the thumbnail is cached in Storage, so
// the card would otherwise still render but tapping play would error. Reuses the same oEmbed probe as
// /api/discovery/thumb. Conservative: only a definitive 400 hides a look; 429/5xx (transient) are skipped so a blip
// never hides a live video.
const OEMBED = "https://www.tiktok.com/oembed";
const BATCH = 50;
const BUDGET_MS = 18_000; // same stop-early budget as generate-slots; each probe can take up to 12s

export async function GET(request: NextRequest) {
  const cronSecret = getServerEnv().CRON_SECRET;
  if (!cronSecret) return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 503 });
  if (!(await verifyCronSecret(request.headers.get("authorization"), cronSecret))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return withCronRun("discovery-deadcheck", async () => {
  const startedAt = Date.now();
  const admin = createAdminSupabaseClient();
  // shortcut: no last-checked column on discovery_items, so the batch is a fixed bounded slice, not a rotation; add one (see report) to cover the rest.
  const { data: items, error } = await admin
    .from("discovery_items")
    .select("id, style_name, tiktok_url")
    .eq("is_active", true)
    .eq("status", "published")
    .not("tiktok_url", "is", null)
    .order("created_at", { ascending: true })
    .limit(BATCH);
  if (error) return { error: error.message, errors: [error.message] };

  let checked = 0;
  let hidden = 0;
  const errorMsgs: string[] = [];
  const dead: { id: string; style_name: string | null }[] = [];

  for (const it of items ?? []) {
    if (Date.now() - startedAt > BUDGET_MS) { errorMsgs.push(`time budget reached after ${checked} of ${items?.length ?? 0} looks`); break; }
    checked++;
    try {
      const res = await fetch(`${OEMBED}?url=${encodeURIComponent(it.tiktok_url as string)}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });
      if (res.status === 400) {
        const { error: upErr } = await admin.from("discovery_items").update({ is_active: false }).eq("id", it.id);
        if (upErr) {
          errorMsgs.push(`item ${it.id}: hide failed: ${upErr.message}`);
          console.error("[deadcheck] hide failed:", it.id, upErr.message);
        } else {
          hidden++;
          dead.push({ id: it.id, style_name: it.style_name });
        }
      }
    } catch (e) {
      errorMsgs.push(`item ${it.id}: oembed exception: ${e instanceof Error ? e.message : String(e)}`);
      console.error("[deadcheck] oembed exception:", it.id, String(e));
    }
  }

  console.log(`[deadcheck] checked ${checked}, hid ${hidden} dead TikToks, ${errorMsgs.length} errors`);
  return {
    message: `Dead-TikTok scan: checked ${checked}, hid ${hidden}, ${errorMsgs.length} errors`,
    checked,
    hidden,
    errors: capErrors(errorMsgs),
    dead,
    processed: checked,
  };
  });
}
