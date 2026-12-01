// Abandoned-cart reminders: one email per cart, only to shoppers who agreed to marketing emails
// (ticked "email me about drops and offers" at checkout, or opted in on their account), with a one-click stop link.
import { db } from "@/server/db";
import { getStoreSettings } from "@/server/settings";
import { getAuthSecret } from "@/server/secrets";
import { sign, unsign } from "@/server/security/crypto";
import { formatMoney } from "@/lib/money";

const LINK_DAYS = 14;
export const NO_REMINDERS_TAG = "no-cart-reminders";

export async function cartLinkToken(cartId: string) {
  return sign(`${cartId}.${Date.now() + LINK_DAYS * 86_400_000}`, await getAuthSecret());
}

/** Cart id from a reminder link, or null if tampered with or expired. */
export async function cartIdFromLink(token: string | null | undefined) {
  const raw = unsign(token ?? undefined, await getAuthSecret());
  if (!raw) return null;
  const [id, exp] = raw.split(".");
  return id && Number(exp) > Date.now() ? id : null;
}

/** Sends due reminders. Safe to run often: every cart is claimed before its email goes out. */
export async function sendCartReminders(now = new Date(), limit = 50) {
  const s = (await getStoreSettings()).cartReminders;
  if (!s.enabled) return 0;
  const due = await db.cart.findMany({
    where: {
      status: "ACTIVE",
      recoverySentAt: null,
      recoveryOptOut: false,
      lastActivityAt: { lt: new Date(now.getTime() - s.delayHours * 3_600_000), gt: new Date(now.getTime() - 7 * 86_400_000) },
      items: { some: { savedForLater: false } },
      OR: [{ email: { not: null } }, { user: { marketingOptIn: true, status: "ACTIVE" } }],
      NOT: { user: { tags: { has: NO_REMINDERS_TAG } } },
    },
    include: {
      user: { select: { email: true, name: true, marketingOptIn: true } },
      items: { where: { savedForLater: false }, include: { variant: { include: { product: { select: { name: true, status: true, images: { take: 1, orderBy: { position: "asc" }, select: { url: true } } } }, inventory: true } } } },
    },
    orderBy: { lastActivityAt: "asc" },
    take: limit,
  });
  if (!due.length) return 0;
  const { sendEmail, emailLayout, esc, button } = await import("@/server/email");
  const { appUrl } = await import("@/lib/utils");
  let sent = 0;
  for (const c of due) {
    const to = c.email ?? (c.user?.marketingOptIn ? c.user.email : null);
    const items = c.items.filter((i) => i.variant.isActive && i.variant.product.status === "ACTIVE");
    // Claim first so two runs can't both email this cart.
    const claimed = await db.cart.updateMany({ where: { id: c.id, recoverySentAt: null }, data: { recoverySentAt: new Date() } });
    if (!claimed.count || !to || !items.length) continue;
    // Already ordered since (e.g. from another device)? Don't nag.
    const ordered = await db.order.count({ where: { email: to, createdAt: { gt: c.lastActivityAt }, status: { not: "CANCELLED" } } });
    if (ordered) continue;
    const token = encodeURIComponent(await cartLinkToken(c.id));
    const back = appUrl(`/cart/restore?c=${token}`);
    const stop = appUrl(`/cart/restore?c=${token}&stop=1`);
    const total = items.reduce((n, i) => n + i.variant.price * i.quantity, 0);
    const rows = items
      .slice(0, 6)
      .map((i) => `<tr><td style="padding:4px 0">${esc(i.variant.product.name)}${i.variant.title !== "Default" ? ` <span style="color:#888">(${esc(i.variant.title)})</span>` : ""} × ${i.quantity}</td><td align="right">${formatMoney(i.variant.price * i.quantity, c.currency)}</td></tr>`)
      .join("");
    const low = items.some((i) => i.variant.inventory && i.variant.inventory.onHand - i.variant.inventory.reserved <= 3);
    await sendEmail({
      to,
      userId: c.userId,
      template: "cart.reminder",
      subject: `You left ${items.length === 1 ? items[0]!.variant.product.name : `${items.length} items`} in your cart`,
      text: `Your cart is saved (${formatMoney(total, c.currency)}).${s.couponCode ? ` Use code ${s.couponCode} at checkout.` : ""} Finish your order: ${back}\n\nDon't want these reminders? ${stop}`,
      html: emailLayout(
        "Still thinking it over?",
        `<p>${c.user?.name ? `Hi ${esc(c.user.name.split(" ")[0]!)}, y` : "Y"}our cart is saved.${low ? " Some items are running low." : ""}</p><table width="100%" style="font-size:14px">${rows}</table>${s.couponCode ? `<p>Use code <b>${esc(s.couponCode)}</b> at checkout.</p>` : ""}${button(back, "Return to my cart")}<p style="font-size:12px;color:#888">You're getting this because you asked for emails from us. <a href="${esc(stop)}" style="color:#888">Stop cart reminders</a>.</p>`,
      ),
    }).catch((e) => console.error("[cart reminders]", e));
    sent++;
  }
  return sent;
}

let lastRun = 0;
/** Runs reminders at most every 15 minutes, triggered by normal store traffic (plus the daily cron). */
export async function maybeSendCartReminders() {
  if (Date.now() - lastRun < 15 * 60_000) return;
  lastRun = Date.now();
  const { rateLimit } = await import("@/server/security/rate-limit");
  if (!(await rateLimit("cart-reminders:run", 1, 15 * 60)).ok) return;
  await sendCartReminders().catch((e) => console.error("[cart reminders]", e));
}
