"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { claimOwner, issueSetupCode, SetupError } from "@/server/setup";
import { beginSignIn } from "@/server/auth/session";
import { enforceRateLimit, RateLimitError } from "@/server/security/rate-limit";
import { clientIp } from "@/server/request";
import { fieldErrors } from "@/lib/validation";

export type SetupFormState = { error?: string; fieldErrors?: Record<string, string>; message?: string; values?: Record<string, string> } | null;

export async function claimOwnerAction(_: SetupFormState, form: FormData): Promise<SetupFormState> {
  const values = { name: String(form.get("name") ?? ""), email: String(form.get("email") ?? "") };
  let next = "/admin?welcome=owner";
  try {
    await enforceRateLimit(`setup:${await clientIp()}`, 10, 15 * 60);
    // Global ceiling too, so guessing from many IPs is still capped (~2^40 possible codes).
    await enforceRateLimit("setup:all", 100, 60 * 60);
    const user = await claimOwner({ code: form.get("code"), name: form.get("name"), email: form.get("email"), password: form.get("password") });
    next = await beginSignIn(user.id, next);
  } catch (err) {
    if (err instanceof z.ZodError) return { error: "Please fix the highlighted fields.", fieldErrors: fieldErrors(err), values };
    if (err instanceof SetupError || err instanceof RateLimitError) return { error: err.message, values };
    console.error("[setup]", err);
    return { error: "Something went wrong. Please try again.", values };
  }
  redirect(next);
}

export async function newSetupCodeAction(): Promise<SetupFormState> {
  try {
    await enforceRateLimit(`setup-code:${await clientIp()}`, 5, 60 * 60);
    await enforceRateLimit("setup-code:all", 20, 60 * 60);
  } catch (err) {
    if (err instanceof RateLimitError) return { error: err.message };
    throw err;
  }
  const issued = await issueSetupCode("runtime");
  return issued
    ? { message: "A new code was printed in Vercel → your project → Logs (search for “OWNER SETUP CODE”). Earlier codes still work until they expire." }
    : { error: "This store already has an owner." };
}
