import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { releaseExpiredReservations } from "@/server/orders/service";
import { rateLimit } from "@/server/security/rate-limit";
import { safeEqual } from "@/server/security/crypto";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily housekeeping, run by Vercel Cron (see vercel.json). Everything here is safe to run at any time,
 * so without a CRON_SECRET it only needs a global rate limit; with CRON_SECRET set (Vercel sends it as a
 * Bearer token automatically) other callers are refused.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization") ?? "";
    if (!safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  } else if (!(await rateLimit("cron:maintenance", 1, 10 * 60)).ok) {
    return NextResponse.json({ ok: true, skipped: "ran recently" });
  }
  const now = new Date();
  const result: Record<string, number> = {};
  try {
    let released = 0;
    for (let i = 0; i < 10; i++) {
      const n = await releaseExpiredReservations(now);
      released += n;
      if (n < 50) break;
    }
    result.releasedOrders = released;
    result.rateLimits = (await db.rateLimit.deleteMany({ where: { resetAt: { lt: now } } })).count;
    result.sessions = (await db.session.deleteMany({ where: { expiresAt: { lt: now } } })).count;
    result.tokens = (await db.verificationToken.deleteMany({ where: { OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null, lt: new Date(now.getTime() - 7 * 86_400_000) } }] } })).count;
    const { sendDueStockAlerts } = await import("@/server/inventory/alerts");
    result.stockAlerts = await sendDueStockAlerts();
    const { sendCartReminders } = await import("@/server/marketing/cart-reminders");
    result.cartReminders = await sendCartReminders(now, 200);
    return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[cron maintenance]", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
