import { assertPermission, ForbiddenError } from "@/server/auth/session";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import type { Prisma } from "@prisma/client";

// CSV exports for the admin. Values starting with = + - @ are prefixed to block spreadsheet formula injection.
function cell(v: unknown) {
  // Dates in India time (what the owner and GST filings use), e.g. "2026-12-01 09:30".
  let s = v === null || v === undefined ? "" : v instanceof Date ? ist.format(v).replace(",", "") : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
const ist = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
// The byte-order mark makes Excel read names in any language correctly.
const csv = (rows: unknown[][]) => "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export async function GET(_req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const { kind } = await ctx.params;
  try {
    let body: string;
    let actorId: string;
    if (kind === "newsletter") {
      actorId = (await assertPermission("marketing.write")).id;
      const [subs, users] = await Promise.all([
        db.newsletterSubscriber.findMany({ where: { unsubscribedAt: null }, orderBy: { createdAt: "asc" } }),
        db.user.findMany({ where: { marketingOptIn: true, status: "ACTIVE" }, select: { email: true, name: true, createdAt: true } }),
      ]);
      const seen = new Set<string>();
      const rows: unknown[][] = [["email", "name", "source", "joined"]];
      for (const s of subs) if (!seen.has(s.email)) (seen.add(s.email), rows.push([s.email, "", s.source ?? "newsletter", s.createdAt]));
      for (const u of users) if (!seen.has(u.email)) (seen.add(u.email), rows.push([u.email, u.name ?? "", "account", u.createdAt]));
      body = csv(rows);
    } else if (kind === "customers") {
      actorId = (await assertPermission("customers.read")).id;
      const users = await db.user.findMany({ where: { isStaff: false, status: { not: "DELETED" } }, orderBy: { createdAt: "asc" }, include: { _count: { select: { orders: true } } } });
      body = csv([["email", "name", "phone", "status", "verified", "marketing_opt_in", "orders", "tags", "joined"], ...users.map((u) => [u.email, u.name, u.phone, u.status, !!u.emailVerifiedAt, u.marketingOptIn, u._count.orders, u.tags.join(" "), u.createdAt])]);
    } else if (kind === "orders") {
      actorId = (await assertPermission("orders.read")).id;
      // Read in pages so large stores don't load every order (and item) in one query.
      const orders: Prisma.OrderGetPayload<{ include: { items: true } }>[] = [];
      for (let cursor: string | undefined; ; ) {
        const page = await db.order.findMany({ orderBy: { id: "asc" }, include: { items: true }, take: 1000, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}) });
        orders.push(...page);
        if (page.length < 1000) break;
        cursor = page.at(-1)!.id;
      }
      orders.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      body = csv([
        ["number", "date", "status", "payment_method", "payment_status", "email", "phone", "name", "city", "state", "pin", "items", "subtotal", "discount", "coupon", "shipping", "cod_fee", "gift_wrap", "tax", "total"],
        ...orders.map((o) => {
          const a = o.shippingAddress as Record<string, string>;
          const r = (n: number) => (n / 100).toFixed(2);
          return [o.number, o.createdAt, o.status, o.paymentMethod, o.paymentStatus, o.email, o.phone, a.fullName, a.city, a.state, a.postalCode, o.items.map((i) => `${i.quantity}x ${i.sku}`).join(" | "), r(o.subtotal), r(o.discountTotal), o.couponCode, r(o.shippingTotal), r(o.codFeeTotal), r(o.giftWrapTotal), r(o.taxTotal), r(o.grandTotal)];
        }),
      ]);
    } else {
      return new Response("Not found", { status: 404 });
    }
    await audit({ actorId, action: `export.${kind}`, entityType: "Export" });
    return new Response(body, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="otaku-bazaar-${kind}-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof ForbiddenError) return new Response("Forbidden", { status: 403 });
    throw err;
  }
}
