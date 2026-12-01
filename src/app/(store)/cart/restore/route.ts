import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { cartIdFromLink, NO_REMINDERS_TAG } from "@/server/marketing/cart-reminders";
import { GUEST_CART_COOKIE, GUEST_CART_MAX_AGE, guestCartCookieValue } from "@/server/cart/cookies";
import { randomToken, sha256 } from "@/server/security/crypto";
import { appUrl } from "@/lib/utils";

/** Link from a cart reminder: brings the cart back on this device, or (with stop=1) turns reminders off. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = await cartIdFromLink(url.searchParams.get("c"));
  if (!id) return NextResponse.redirect(appUrl("/cart"), 303);
  const cart = await db.cart.findUnique({ where: { id }, select: { id: true, userId: true, status: true, email: true } });
  if (!cart) return NextResponse.redirect(appUrl("/cart"), 303);

  if (url.searchParams.get("stop") === "1") {
    await db.cart.update({ where: { id }, data: { recoveryOptOut: true, email: null } });
    // Stop for good: forget the email on any other open carts, and tag the account.
    if (cart.email) await db.cart.updateMany({ where: { email: cart.email }, data: { email: null, recoveryOptOut: true } });
    if (cart.userId) {
      const u = await db.user.findUnique({ where: { id: cart.userId }, select: { tags: true } });
      if (u && !u.tags.includes(NO_REMINDERS_TAG)) await db.user.update({ where: { id: cart.userId }, data: { tags: { push: NO_REMINDERS_TAG } } });
    }
    return NextResponse.redirect(appUrl("/cart?reminders=off"), 303);
  }
  if (cart.status !== "ACTIVE") return NextResponse.redirect(appUrl("/cart"), 303);
  // Account carts: just sign in. Guest carts: issue a fresh cookie for this browser.
  if (cart.userId) return NextResponse.redirect(appUrl(`/login?next=${encodeURIComponent("/cart")}`), 303);
  const token = randomToken();
  await db.cart.update({ where: { id }, data: { tokenHash: sha256(token), lastActivityAt: new Date() } });
  const res = NextResponse.redirect(appUrl("/cart?restored=1"), 303);
  res.cookies.set(GUEST_CART_COOKIE, await guestCartCookieValue(token), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: GUEST_CART_MAX_AGE });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
