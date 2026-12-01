import { cookies } from "next/headers";
import { unsign } from "@/server/security/crypto";
import { getAuthSecret } from "@/server/secrets";
import { findOrderForViewer } from "@/server/orders/service";
import type { SessionUser } from "@/server/auth/service";
import { hasPermission } from "@/server/auth/permissions";

export function orderAccessCookie(number: string) {
  return {
    name: `ob_order_${number}`,
    options: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: 60 * 60 * 24 * 30 },
  };
}

/** True if this browser holds the signed access cookie for this exact order (after checkout, lookup or the email link). */
export async function hasOrderCookie(number: string) {
  const signed = (await cookies()).get(orderAccessCookie(number).name)?.value;
  return signed ? unsign(signed, await getAuthSecret()) === number : false;
}

/**
 * Order visible to: its signed-in owner, staff who may read orders (and passed two-step if they use it),
 * a valid ?t= token, or this browser after checkout/lookup.
 */
export async function canViewOrder(number: string, user: SessionUser | null, token?: string | null) {
  const viaCookie = await hasOrderCookie(number);
  const staff = !!user?.isStaff && hasPermission(user.permissions, "orders.read") && (!user.twoStep || user.twoStepVerified);
  return findOrderForViewer(number, { userId: user?.id ?? null, isStaff: staff || viaCookie, token, verifiedEmail: user?.emailVerifiedAt ? user.email : null });
}
