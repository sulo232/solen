export const dynamic = "force-dynamic";
export const runtime = "nodejs"; // Use Node runtime for Stripe
import { NextRequest, NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe";
import { createServerSupabaseClient } from "@/lib/supabase";
import { applyRateLimit, generalLimiter, getClientIp } from "@/lib/ratelimit";
import { validateBody, voucherConfirmSchema } from "@/lib/validations";

/**
 * POST /api/vouchers/confirm
 * Reports whether a paid voucher is finalized (the Stripe webhook's
 * salon-voucher-handler sets remaining_amount and sends the email); writes nothing.
 *
 * Stays guest-accessible (no supabase.auth.getUser() gate): the voucher this route
 * finalizes is created by POST /api/vouchers, which explicitly allows an
 * unauthenticated buyer ("Allow both authenticated and guest purchases", buyerId can
 * be null). Gating this route on a session would 401 a real guest finishing that
 * flow. Rate-limited by IP instead, before the Stripe retrieve call.
 */
export async function POST(req: NextRequest) {
  const rateLimited = await applyRateLimit(generalLimiter, { ip: getClientIp(req) });
  if (rateLimited) return rateLimited;

  // Initialize Stripe
  const stripe = getStripe();
  const rawBody = await req.json().catch(() => ({}));
  const { data: validated, error: validationError } = validateBody(voucherConfirmSchema, rawBody);
  if (validationError) {
    return NextResponse.json(
      { error: "Missing payment_intent_id or voucher_id" },
      { status: 400 }
    );
  }
  const { payment_intent_id, voucher_id } = validated;

  try {
    const supabase = await createServerSupabaseClient();

    // Verify payment intent succeeded in Stripe
    const paymentIntent = await stripe.paymentIntents.retrieve(payment_intent_id);
    if (paymentIntent.status !== "succeeded") {
      return NextResponse.json(
        { error: "Payment not confirmed" },
        { status: 400 }
      );
    }

    // Get voucher details
    const { data: voucher, error: voucherError } = await supabase
      .from("vouchers")
      .select("id, code, amount, remaining_amount, stripe_payment_intent_id")
      .eq("id", voucher_id)
      .single();

    if (voucherError || !voucher) {
      return NextResponse.json({ error: "Voucher not found" }, { status: 404 });
    }

    // Verify the supplied payment_intent_id actually belongs to THIS voucher. Without this,
    // any succeeded PI (e.g. from an unrelated purchase) could be paired with any voucher_id
    // to activate it and read its code. stripe_payment_intent_id is written on the voucher row
    // at creation time (app/api/vouchers/route.ts), before any charge, so it is the authoritative
    // linkage between a voucher and the PI that is supposed to pay for it.
    if (voucher.stripe_payment_intent_id !== payment_intent_id) {
      return NextResponse.json({ error: "Payment does not match voucher" }, { status: 403 });
    }

    // Finalizing (remaining_amount = amount, recipient email) belongs to the Stripe webhook
    // (salon-voucher-handler.ts). This session-client route cannot write it: RLS
    // vouchers_update_redemption allows only admin/salon owner, so a buyer's update matched 0
    // rows with no error. Report only what is true: finalized yet, or still pending.
    if (voucher.remaining_amount == null) {
      return NextResponse.json(
        { success: false, pending: true, message: "Payment received; voucher is being finalized." },
        { status: 202 }
      );
    }

    return NextResponse.json({ success: true, voucher_code: voucher.code });
  } catch (error) {
    console.error("[VoucherConfirm] error:", error);
    return NextResponse.json(
      { error: "Fehler bei der Verarbeitung" },
      { status: 500 }
    );
  }
}
