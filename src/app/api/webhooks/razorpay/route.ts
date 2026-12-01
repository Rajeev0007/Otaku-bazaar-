import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { getIntegrations } from "@/server/integrations";
import { verifyWebhookSignature } from "@/server/payments/razorpay";
import { confirmRazorpayPayment, markRazorpayPaymentFailed, UnknownPaymentError } from "@/server/orders/service";

// Razorpay → Admin → Integrations shows this URL. Events: payment.captured, payment.failed, order.paid.
export async function POST(req: Request) {
  const raw = await req.text();
  const signature = req.headers.get("x-razorpay-signature") ?? "";
  const secret = (await getIntegrations()).razorpay?.webhookSecret;
  if (!secret) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  if (!signature || !verifyWebhookSignature(raw, signature, secret)) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });

  let event: { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string; method?: string; amount?: number; currency?: string; status?: string; error_description?: string } } } };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad payload" }, { status: 400 });
  }
  const eventId = req.headers.get("x-razorpay-event-id") ?? `${event.event}:${event.payload?.payment?.entity?.id}`;
  // Redelivered events are recorded once and processed once.
  try {
    // Keep only what's needed for reconciliation; Razorpay bodies also carry the customer's email/phone.
    const e = event.payload?.payment?.entity;
    const payload = { event: event.event ?? null, payment: e ? { id: e.id ?? null, order_id: e.order_id ?? null, amount: e.amount ?? null, currency: e.currency ?? null, status: e.status ?? null, method: e.method ?? null } : null };
    await db.paymentEvent.create({ data: { provider: "razorpay", providerEventId: eventId, type: event.event ?? "unknown", payload } });
  } catch {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  const pay = event.payload?.payment?.entity;
  try {
    if ((event.event === "payment.captured" || event.event === "order.paid") && pay?.id && pay.order_id && pay.status === "captured") {
      await confirmRazorpayPayment({ razorpayOrderId: pay.order_id, razorpayPaymentId: pay.id, method: pay.method, amount: pay.amount, currency: pay.currency });
    } else if (event.event === "payment.failed" && pay?.order_id) {
      await markRazorpayPaymentFailed(pay.order_id, pay.error_description ?? "Payment failed");
    }
    await db.paymentEvent.update({ where: { provider_providerEventId: { provider: "razorpay", providerEventId: eventId } }, data: { processedAt: new Date() } });
  } catch (err) {
    // Valid events for payments this store didn't create (payment links, other apps): acknowledge, don't retry.
    if (err instanceof UnknownPaymentError) {
      await db.paymentEvent.update({ where: { provider_providerEventId: { provider: "razorpay", providerEventId: eventId } }, data: { processedAt: new Date() } }).catch(() => undefined);
      return NextResponse.json({ ok: true, ignored: true });
    }
    console.error("[webhook razorpay]", err);
    // Let Razorpay retry: remove the record so the redelivery is processed.
    await db.paymentEvent.delete({ where: { provider_providerEventId: { provider: "razorpay", providerEventId: eventId } } }).catch(() => undefined);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
