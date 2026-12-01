"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/server/auth/session";
import { confirmTwoStepSetup, disableTwoStep, regenerateRecoveryCodes, startTwoStepSetup, TwoStepError } from "@/server/auth/two-step";
import { RateLimitError } from "@/server/security/rate-limit";

export type TwoStepState = { error?: string; setup?: { secret: string; uri: string; qrSvg: string }; codes?: string[]; message?: string } | null;

function fail(err: unknown): TwoStepState {
  if (err instanceof TwoStepError || err instanceof RateLimitError) return { error: err.message };
  throw err;
}

export async function startTwoStepAction(): Promise<TwoStepState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please sign in." };
  try {
    return { setup: await startTwoStepSetup(user.id) };
  } catch (err) {
    return fail(err);
  }
}

export async function confirmTwoStepAction(_: TwoStepState, form: FormData): Promise<TwoStepState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please sign in." };
  try {
    const codes = await confirmTwoStepSetup(user.id, String(form.get("code") ?? "").slice(0, 12), { password: String(form.get("password") ?? "").slice(0, 200), keepSessionId: user.sessionId });
    revalidatePath("/account/security");
    return { codes, message: "Two-step sign-in is on." };
  } catch (err) {
    return fail(err);
  }
}

export async function disableTwoStepAction(_: TwoStepState, form: FormData): Promise<TwoStepState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please sign in." };
  try {
    await disableTwoStep(user.id, String(form.get("code") ?? "").slice(0, 20));
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/account/security");
  return { message: "Two-step sign-in is off. You've been signed out everywhere; sign in again." };
}

export async function newRecoveryCodesAction(_: TwoStepState, form: FormData): Promise<TwoStepState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please sign in." };
  try {
    return { codes: await regenerateRecoveryCodes(user.id, String(form.get("code") ?? "").slice(0, 20)), message: "New recovery codes. The old ones no longer work." };
  } catch (err) {
    return fail(err);
  }
}
