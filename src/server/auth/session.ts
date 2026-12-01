import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSessionRecord, getUserBySessionToken, revokeSessionToken, type SessionUser } from "@/server/auth/service";
import { hasPermission, type Permission } from "@/server/auth/permissions";
import { clientIp, userAgent } from "@/server/request";
import { mergeGuestCartIntoUser } from "@/server/cart/service";
import { GUEST_CART_COOKIE, guestCartTokenFromCookie } from "@/server/cart/cookies";
import { db } from "@/server/db";
import { getAuthSecret } from "@/server/secrets";
import { sign, unsign } from "@/server/security/crypto";

const secure = process.env.NODE_ENV === "production";
// __Host- prefix forces Secure, Path=/ and no Domain, so subdomains cannot set or read it.
export const SESSION_COOKIE = secure ? "__Host-ob_session" : "ob_session";

/** Current user for this request (deduplicated per render). */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return getUserBySessionToken(token);
});

export async function startSession(userId: string, opts: { twoStep?: boolean } = {}) {
  const jar = await cookies();
  // Signing in again replaces the old session instead of leaving it valid.
  const previous = jar.get(SESSION_COOKIE)?.value;
  if (previous) await revokeSessionToken(previous);
  const { token, expiresAt } = await createSessionRecord(userId, { ip: await clientIp(), userAgent: await userAgent(), twoStep: opts.twoStep });
  jar.set(SESSION_COOKIE, token, { httpOnly: true, secure, sameSite: "lax", path: "/", expires: expiresAt });

  // Guest cart follows the shopper into their account.
  const guestToken = await guestCartTokenFromCookie(jar.get(GUEST_CART_COOKIE)?.value);
  if (guestToken) {
    await mergeGuestCartIntoUser(guestToken, userId);
    jar.delete(GUEST_CART_COOKIE);
  }
}

// ── Two-step sign-in ──
// After the password (or Google, or a reset link) succeeds for an account with two-step on, no session is
// created yet: a signed 10-minute cookie remembers who is half-way through, and /login/two-step asks for the code.
export const TWO_STEP_COOKIE = secure ? "__Host-ob_2step" : "ob_2step";
const TWO_STEP_MINUTES = 10;

/** Starts a session, or the two-step check if the account has it on. Returns where to go next. */
export async function beginSignIn(userId: string, next: string): Promise<string> {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { totpEnabledAt: true } });
  if (!u.totpEnabledAt) {
    await startSession(userId);
    return next;
  }
  const payload = JSON.stringify({ u: userId, e: Date.now() + TWO_STEP_MINUTES * 60_000, n: next });
  (await cookies()).set(TWO_STEP_COOKIE, sign(payload, await getAuthSecret()), { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: TWO_STEP_MINUTES * 60 });
  return "/login/two-step";
}

/** Who is waiting for the second step (or null if the cookie is missing, tampered with or expired). */
export async function pendingTwoStep(): Promise<{ userId: string; next: string } | null> {
  const raw = unsign((await cookies()).get(TWO_STEP_COOKIE)?.value, await getAuthSecret());
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as { u: string; e: number; n: string };
    if (typeof p.u !== "string" || typeof p.e !== "number" || p.e < Date.now()) return null;
    return { userId: p.u, next: typeof p.n === "string" ? p.n : "/account" };
  } catch {
    return null;
  }
}

export async function clearPendingTwoStep() {
  (await cookies()).delete(TWO_STEP_COOKIE);
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await revokeSessionToken(token);
  jar.delete(SESSION_COOKIE);
}

export async function requireUser(next = "/account"): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}

export class ForbiddenError extends Error {
  constructor() {
    super("You don't have permission to do that.");
    this.name = "ForbiddenError";
  }
}

/** For admin pages: redirect anonymous users to login, show 403 to customers or under-privileged staff. */
export async function requireStaff(permission?: Permission, next = "/admin"): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (!user.isStaff || (permission && !hasPermission(user.permissions, permission))) redirect("/forbidden");
  if (!(await staffTwoStepOk(user))) redirect(user.twoStep ? "/login?error=two_step_again&next=%2Fadmin" : "/account/security?required=1");
  return user;
}

/** For server actions: throws instead of redirecting so the caller can return an error result. */
export async function assertPermission(permission: Permission): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user || !user.isStaff || !hasPermission(user.permissions, permission)) throw new ForbiddenError();
  if (!(await staffTwoStepOk(user))) throw new ForbiddenError();
  return user;
}

export function can(user: SessionUser | null, permission: Permission) {
  return !!user?.isStaff && hasPermission(user.permissions, permission);
}

/**
 * Admin access: if the account has two-step on, this session must have passed it (sessions from before it
 * was enabled don't count). If the owner requires two-step for staff, accounts without it are refused.
 */
async function staffTwoStepOk(user: SessionUser) {
  if (user.twoStep) return user.twoStepVerified;
  const { getStoreSettings } = await import("@/server/settings");
  return !(await getStoreSettings()).security.requireStaffTwoStep;
}
