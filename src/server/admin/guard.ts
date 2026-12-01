// Shared helpers for admin server actions: permission + two-step check, uniform errors, cache clearing.
import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { assertPermission, ForbiddenError } from "@/server/auth/session";
import { AdminError } from "@/server/admin/products";
import { InventoryError } from "@/server/inventory/service";
import { fieldErrors } from "@/lib/validation";
import type { Permission } from "@/server/auth/permissions";

export type AdminResult<T = undefined> = { ok: true; message?: string; data?: T } | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Back-in-stock emails run after the response is sent, so admin saves never wait on (or time out from) email. */
export async function afterStockChange() {
  after(async () => {
    const { sendDueStockAlerts } = await import("@/server/inventory/alerts");
    await sendDueStockAlerts(50).catch((e) => console.error("[stock alerts]", e));
  });
}

export async function guarded<T>(permission: Permission, fn: (actorId: string) => Promise<AdminResult<T>>): Promise<AdminResult<T>> {
  try {
    const user = await assertPermission(permission);
    const r = await fn(user.id);
    if (r.ok) (await import("@/server/memo")).clearMemo();
    return r;
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, error: err.message };
    if (err instanceof z.ZodError) return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: fieldErrors(err) };
    if (err instanceof AdminError || err instanceof InventoryError) return { ok: false, error: err.message };
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const field = String((err.meta?.target as string[] | string | undefined) ?? "").replace(/[\[\]"]/g, "");
      return { ok: false, error: `That ${field || "value"} is already used. Choose a different one.` };
    }
    console.error("[admin]", err);
    return { ok: false, error: "Something went wrong. Nothing was saved." };
  }
}


/** Keeps only keys present in `raw` (recursively for plain objects). Arrays and values are taken as sent. */
export function pickSent(parsed: unknown, raw: unknown): unknown {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !raw || typeof raw !== "object" || Array.isArray(raw)) return parsed;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(raw as object)) if (k in (parsed as object)) out[k] = pickSent((parsed as Record<string, unknown>)[k], (raw as Record<string, unknown>)[k]);
  return out;
}
