"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { storeSettingsSchema, updateStoreSettings } from "@/server/settings";
import { guarded, pickSent, type AdminResult } from "@/server/admin/guard";

// ── Settings ──

export async function saveSettingsAction(raw: unknown): Promise<AdminResult> {
  return guarded("settings.write", async (actorId) => {
    const parsed = storeSettingsSchema.partial().parse(raw);
    // Only keys that were actually sent, at every level: zod fills in defaults for missing keys, which would
    // otherwise reset settings the admin didn't touch. updateStoreSettings deep-merges the rest.
    const patch = pickSent(parsed, raw) as typeof parsed;
    // Links that the schema dropped as unsafe (javascript:, data:, //host, http://): tell the admin instead of saving blanks.
    const r = (raw ?? {}) as { logoUrl?: unknown; announcements?: { href?: unknown }[]; social?: Record<string, unknown> };
    const bad: string[] = [];
    if (typeof r.logoUrl === "string" && r.logoUrl.trim() && patch.logoUrl !== r.logoUrl.trim()) bad.push("Logo URL");
    r.announcements?.forEach((a, i) => typeof a?.href === "string" && a.href.trim() && patch.announcements?.[i]?.href !== a.href.trim() && bad.push(`Announcement ${i + 1} link`));
    for (const [k, v] of Object.entries(r.social ?? {})) if (typeof v === "string" && v.trim() && (patch.social as Record<string, string> | undefined)?.[k] !== v.trim()) bad.push(`${k} link`);
    const bg = (r as { appearance?: { background?: { url?: unknown; posterUrl?: unknown } } }).appearance?.background;
    for (const [k, label] of [["url", "Background file link"], ["posterUrl", "Background still image link"]] as const) {
      const v = bg?.[k];
      if (typeof v === "string" && v.trim() && patch.appearance?.background?.[k] !== v.trim()) bad.push(label);
    }
    if (bad.length) return { ok: false, error: `Use a page path like /shop or a full https:// link for: ${bad.join(", ")}.` };
    if (patch.security?.requireStaffTwoStep) {
      const me = await db.user.findUniqueOrThrow({ where: { id: actorId }, select: { totpEnabledAt: true } });
      if (!me.totpEnabledAt) return { ok: false, error: "Turn on two-step sign-in for your own account first (My account → Sign-in & security), so you don't lock yourself out." };
    }
    await updateStoreSettings(patch);
    await audit({ actorId, action: "settings.update", entityType: "Setting", entityId: "store", data: patch as object });
    revalidatePath("/", "layout");
    return { ok: true, message: "Settings saved." };
  });
}

// ── Integrations (email, Google) ──

export async function saveIntegrationsAction(raw: unknown): Promise<AdminResult> {
  return guarded("settings.write", async (actorId) => {
    const { saveIntegrations } = await import("@/server/integrations");
    try {
      await saveIntegrations(raw);
    } catch (err) {
      if (err instanceof Error && !(err instanceof z.ZodError)) return { ok: false, error: err.message };
      throw err;
    }
    // Never log secret values.
    await audit({ actorId, action: "settings.integrations", entityType: "Setting", entityId: "integrations" });
    revalidatePath("/admin/integrations");
    return { ok: true, message: "Integrations saved." };
  });
}

export async function sendTestEmailAction(): Promise<AdminResult> {
  return guarded("settings.write", async () => {
    const { getCurrentUser } = await import("@/server/auth/session");
    const { sendEmail, emailLayout } = await import("@/server/email");
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: "Please sign in." };
    const ok = await sendEmail({
      to: user.email,
      userId: user.id,
      template: "admin.test",
      subject: "Test email from The Otaku Bazaar",
      text: "Email sending works.",
      html: emailLayout("Email works 🎉", "<p>Your store can send emails.</p>"),
    });
    return ok ? { ok: true, message: `Test email sent to ${user.email}.` } : { ok: false, error: "Sending failed. Check the API key and that your domain is verified in Resend (see Admin → Integrations)." };
  });
}

// ── Site errors ──

export async function resolveErrorAction(id: string, resolve: boolean): Promise<AdminResult> {
  return guarded("settings.write", async () => {
    await db.errorLog.update({ where: { id: z.string().max(40).parse(id) }, data: { resolvedAt: resolve ? new Date() : null, alertedAt: resolve ? null : undefined } });
    revalidatePath("/admin/errors");
    return { ok: true, message: resolve ? "Marked as fixed. You'll be emailed if it happens again." : "Reopened." };
  });
}
