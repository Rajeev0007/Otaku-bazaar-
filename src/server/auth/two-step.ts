// Two-step sign-in with an authenticator app. Framework-independent so it can be tested.
import { renderSVG } from "uqr";
import { db } from "@/server/db";
import { decryptSecret, encryptSecret } from "@/server/secrets";
import { hmac, verifyPassword } from "@/server/security/crypto";
import { getAuthSecret } from "@/server/secrets";
import { rateLimit, resetRateLimit, RateLimitError } from "@/server/security/rate-limit";
import { newRecoveryCodes, newTotpSecret, normalizeRecoveryCode, otpauthUri, verifyTotp } from "@/server/security/totp";

export class TwoStepError extends Error {}

const ISSUER = "The Otaku Bazaar";

/** Recovery codes are stored as HMACs keyed with the app secret, so a database leak alone can't brute-force them. */
async function codeHash(code: string) {
  return hmac(`recovery:${code}`, await getAuthSecret());
}

async function notify(userId: string, subject: string, text: string) {
  try {
    const { sendEmail, emailLayout, esc } = await import("@/server/email");
    const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    await sendEmail({ to: u.email, userId, template: "account.security", subject, text, html: emailLayout(subject, `<p>${esc(text)}</p>`) });
  } catch (err) {
    console.error("[2fa] notify", err);
  }
}

/** Failed attempts only: 8 per 15 minutes and 30 per day per account. A correct code is never slowed down by your own past successes. */
async function assertNotLockedOut(userId: string) {
  const rows = await db.rateLimit.findMany({ where: { key: { in: [`2fa-fail:${userId}`, `2fa-fail-day:${userId}`] }, resetAt: { gt: new Date() } } });
  const short = rows.find((r) => r.key.startsWith("2fa-fail:"))?.count ?? 0;
  const day = rows.find((r) => r.key.startsWith("2fa-fail-day:"))?.count ?? 0;
  if (short >= 8 || day >= 30) throw new RateLimitError("Too many wrong codes. Wait a while and try again. If this wasn't you, reset your password now.");
}
async function recordFailure(userId: string) {
  const a = await rateLimit(`2fa-fail:${userId}`, 8, 15 * 60);
  await rateLimit(`2fa-fail-day:${userId}`, 30, 86_400);
  if (!a.ok && a.remaining === 0) {
    await db.auditLog.create({ data: { actorId: userId, action: "account.2fa_failures", entityType: "User", entityId: userId } });
    await notify(userId, "Several wrong sign-in codes", "Someone entered your password correctly but failed the authenticator code several times. If this wasn't you, reset your password now.");
  }
}

/** Step 1 of turning it on: a new secret (not active until a code is confirmed). */
export async function startTwoStepSetup(userId: string) {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, totpEnabledAt: true } });
  if (u.totpEnabledAt) throw new TwoStepError("Two-step sign-in is already on.");
  const secret = newTotpSecret();
  await db.user.update({ where: { id: userId }, data: { totpSecret: await encryptSecret(secret), totpLastStep: null } });
  const uri = otpauthUri(secret, u.email, ISSUER);
  return { secret, uri, qrSvg: renderSVG(uri, { border: 2 }) };
}

/**
 * Step 2: the first code proves the app is set up. Accounts with a password must re-enter it, so someone
 * with a stolen session can't attach their own phone. All other sessions are signed out and the owner is
 * emailed. Returns recovery codes (shown once).
 */
export async function confirmTwoStepSetup(userId: string, code: string, opts: { password?: string; keepSessionId?: string } = {}) {
  await assertNotLockedOut(userId);
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { totpSecret: true, totpEnabledAt: true, passwordHash: true } });
  if (u.totpEnabledAt) throw new TwoStepError("Two-step sign-in is already on.");
  if (u.passwordHash && !(await verifyPassword(opts.password ?? "", u.passwordHash))) {
    await recordFailure(userId);
    throw new TwoStepError("Your password is incorrect.");
  }
  const secret = await decryptSecret(u.totpSecret);
  if (!secret) throw new TwoStepError("Start the setup again.");
  const step = verifyTotp(secret, code);
  if (step === null) {
    await recordFailure(userId);
    throw new TwoStepError("That code didn't match. Check the time on your phone is automatic and try the newest code.");
  }
  const codes = newRecoveryCodes();
  const hashes = await Promise.all(codes.map(codeHash));
  await db.$transaction([
    db.user.update({ where: { id: userId }, data: { totpEnabledAt: new Date(), totpLastStep: step, recoveryCodeHashes: hashes } }),
    db.session.deleteMany({ where: { userId, ...(opts.keepSessionId ? { NOT: { id: opts.keepSessionId } } : {}) } }),
    ...(opts.keepSessionId ? [db.session.update({ where: { id: opts.keepSessionId }, data: { twoStepAt: new Date() } })] : []),
    db.auditLog.create({ data: { actorId: userId, action: "account.2fa_enabled", entityType: "User", entityId: userId } }),
  ]);
  await notify(userId, "Two-step sign-in turned on", "Two-step sign-in was turned on for your account and other devices were signed out. If this wasn't you, contact the store immediately.");
  return codes;
}

/**
 * Checks a 6-digit app code or a recovery code. Codes can't be reused: each app code step is accepted
 * once (atomic update on totpLastStep) and each recovery code is removed when used.
 */
export async function checkSecondFactor(userId: string, rawCode: string): Promise<"app" | "recovery"> {
  await assertNotLockedOut(userId);
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { totpSecret: true, totpEnabledAt: true, totpLastStep: true, recoveryCodeHashes: true } });
  if (!u.totpEnabledAt) throw new TwoStepError("Two-step sign-in isn't on for this account.");
  const code = rawCode.trim();
  if (/^\d{3}\s?\d{3}$/.test(code)) {
    const secret = await decryptSecret(u.totpSecret);
    const step = secret ? verifyTotp(secret, code, { afterStep: u.totpLastStep }) : null;
    if (step !== null) {
      const ok = await db.user.updateMany({ where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] }, data: { totpLastStep: step } });
      if (ok.count === 1) {
        await resetRateLimit(`2fa-fail:${userId}`);
        return "app";
      }
    }
    await recordFailure(userId);
    throw new TwoStepError("That code didn't work. Wait for a new code and try again.");
  }
  const rc = normalizeRecoveryCode(code);
  const h = rc ? await codeHash(rc) : "";
  if (h && u.recoveryCodeHashes.includes(h)) {
    const remaining = u.recoveryCodeHashes.filter((x) => x !== h);
    const ok = await db.user.updateMany({ where: { id: userId, recoveryCodeHashes: { has: h } }, data: { recoveryCodeHashes: remaining } });
    if (ok.count === 1) {
      await db.auditLog.create({ data: { actorId: userId, action: "account.2fa_recovery_used", entityType: "User", entityId: userId, data: { remaining: remaining.length } } });
      await notify(userId, "A recovery code was used", `Someone signed in with one of your recovery codes. ${remaining.length} left. If this wasn't you, reset your password now.`);
      return "recovery";
    }
  }
  await recordFailure(userId);
  throw new TwoStepError("That code didn't work.");
}

export async function disableTwoStep(userId: string, code: string) {
  await checkSecondFactor(userId, code);
  await db.user.update({ where: { id: userId }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodeHashes: [] } });
  await db.session.deleteMany({ where: { userId } });
  await db.auditLog.create({ data: { actorId: userId, action: "account.2fa_disabled", entityType: "User", entityId: userId } });
  await notify(userId, "Two-step sign-in turned off", "Two-step sign-in was turned off for your account. If this wasn't you, reset your password and contact the store.");
}

export async function regenerateRecoveryCodes(userId: string, code: string) {
  await checkSecondFactor(userId, code);
  const codes = newRecoveryCodes();
  await db.user.update({ where: { id: userId }, data: { recoveryCodeHashes: await Promise.all(codes.map(codeHash)) } });
  return codes;
}

/** Super Admin action for a staff member who lost their phone and recovery codes. */
export async function resetTwoStepFor(userId: string, actorId: string) {
  await db.user.update({ where: { id: userId }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodeHashes: [] } });
  await db.session.deleteMany({ where: { userId } });
  await db.auditLog.create({ data: { actorId, action: "staff.2fa_reset", entityType: "User", entityId: userId } });
}
