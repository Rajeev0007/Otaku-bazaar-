// Two-step sign-in with an authenticator app. Framework-independent so it can be tested.
import { renderSVG } from "uqr";
import { db } from "@/server/db";
import { decryptSecret, encryptSecret } from "@/server/secrets";
import { sha256 } from "@/server/security/crypto";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { newRecoveryCodes, newTotpSecret, normalizeRecoveryCode, otpauthUri, verifyTotp } from "@/server/security/totp";

export class TwoStepError extends Error {}

const ISSUER = "The Otaku Bazaar";

/** Step 1 of turning it on: a new secret (not active until a code is confirmed). */
export async function startTwoStepSetup(userId: string) {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, totpEnabledAt: true } });
  if (u.totpEnabledAt) throw new TwoStepError("Two-step sign-in is already on.");
  const secret = newTotpSecret();
  await db.user.update({ where: { id: userId }, data: { totpSecret: await encryptSecret(secret), totpLastStep: null } });
  const uri = otpauthUri(secret, u.email, ISSUER);
  return { secret, uri, qrSvg: renderSVG(uri, { border: 2 }) };
}

/** Step 2: the first code proves the app is set up. Returns recovery codes (shown once). */
export async function confirmTwoStepSetup(userId: string, code: string) {
  await enforceRateLimit(`2fa-setup:${userId}`, 10, 15 * 60);
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { totpSecret: true, totpEnabledAt: true } });
  if (u.totpEnabledAt) throw new TwoStepError("Two-step sign-in is already on.");
  const secret = await decryptSecret(u.totpSecret);
  if (!secret) throw new TwoStepError("Start the setup again.");
  const step = verifyTotp(secret, code);
  if (step === null) throw new TwoStepError("That code didn't match. Check the time on your phone is automatic and try the newest code.");
  const codes = newRecoveryCodes();
  await db.user.update({ where: { id: userId }, data: { totpEnabledAt: new Date(), totpLastStep: step, recoveryCodeHashes: codes.map((c) => sha256(c)) } });
  await db.auditLog.create({ data: { actorId: userId, action: "account.2fa_enabled", entityType: "User", entityId: userId } });
  return codes;
}

/**
 * Checks a 6-digit app code or a recovery code. Codes can't be reused: each app code step is accepted
 * once (atomic update on totpLastStep) and each recovery code is removed when used.
 */
export async function checkSecondFactor(userId: string, rawCode: string): Promise<"app" | "recovery"> {
  await enforceRateLimit(`2fa:${userId}`, 6, 15 * 60);
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { totpSecret: true, totpEnabledAt: true, totpLastStep: true, recoveryCodeHashes: true } });
  if (!u.totpEnabledAt) throw new TwoStepError("Two-step sign-in isn't on for this account.");
  const code = rawCode.trim();
  if (/^\d{3}\s?\d{3}$/.test(code)) {
    const secret = await decryptSecret(u.totpSecret);
    const step = secret ? verifyTotp(secret, code, { afterStep: u.totpLastStep }) : null;
    if (step !== null) {
      const ok = await db.user.updateMany({ where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] }, data: { totpLastStep: step } });
      if (ok.count === 1) return "app";
    }
    throw new TwoStepError("That code didn't work. Wait for a new code and try again.");
  }
  const rc = normalizeRecoveryCode(code);
  const h = rc ? sha256(rc) : "";
  if (h && u.recoveryCodeHashes.includes(h)) {
    const remaining = u.recoveryCodeHashes.filter((x) => x !== h);
    const ok = await db.user.updateMany({ where: { id: userId, recoveryCodeHashes: { has: h } }, data: { recoveryCodeHashes: remaining } });
    if (ok.count === 1) {
      await db.auditLog.create({ data: { actorId: userId, action: "account.2fa_recovery_used", entityType: "User", entityId: userId, data: { remaining: remaining.length } } });
      return "recovery";
    }
  }
  throw new TwoStepError("That code didn't work.");
}

export async function disableTwoStep(userId: string, code: string) {
  await checkSecondFactor(userId, code);
  await db.user.update({ where: { id: userId }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodeHashes: [] } });
  await db.session.deleteMany({ where: { userId } });
  await db.auditLog.create({ data: { actorId: userId, action: "account.2fa_disabled", entityType: "User", entityId: userId } });
}

export async function regenerateRecoveryCodes(userId: string, code: string) {
  await checkSecondFactor(userId, code);
  const codes = newRecoveryCodes();
  await db.user.update({ where: { id: userId }, data: { recoveryCodeHashes: codes.map((c) => sha256(c)) } });
  return codes;
}

/** Super Admin action for a staff member who lost their phone and recovery codes. */
export async function resetTwoStepFor(userId: string, actorId: string) {
  await db.user.update({ where: { id: userId }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodeHashes: [] } });
  await db.session.deleteMany({ where: { userId } });
  await db.auditLog.create({ data: { actorId, action: "staff.2fa_reset", entityType: "User", entityId: userId } });
}
