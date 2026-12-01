"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { guarded, type AdminResult } from "@/server/admin/guard";

// ── Coupons ──

const couponSchema = z
  .object({
    id: z.string().max(40).optional(),
    code: z.string().trim().toUpperCase().min(3).max(30).regex(/^[A-Z0-9_-]+$/, "Use letters, numbers, - and _ only"),
    description: z.string().trim().max(200).optional(),
    type: z.enum(["PERCENT", "FIXED", "FREE_SHIPPING", "BOGO"]),
    value: z.coerce.number().min(0).max(1_000_000).default(0),
    minSubtotal: z.coerce.number().min(0).max(10_000_000).default(0),
    maxDiscount: z.union([z.literal(""), z.coerce.number().min(0).max(10_000_000)]).optional(),
    usageLimit: z.union([z.literal(""), z.coerce.number().int().min(1)]).optional(),
    perCustomerLimit: z.union([z.literal(""), z.coerce.number().int().min(1)]).optional(),
    firstOrderOnly: z.boolean().default(false),
    startsAt: z.union([z.literal(""), z.coerce.date()]).optional(),
    endsAt: z.union([z.literal(""), z.coerce.date()]).optional(),
    categoryIds: z.string().max(2000).optional(),
    franchiseIds: z.string().max(2000).optional(),
    isActive: z.boolean().default(true),
  })
  .superRefine((c, ctx) => {
    if (c.type === "PERCENT" && (c.value <= 0 || c.value > 90)) ctx.addIssue({ code: "custom", path: ["value"], message: "Percent must be 1–90" });
    if (c.type === "FIXED" && c.value <= 0) ctx.addIssue({ code: "custom", path: ["value"], message: "Enter the amount in ₹" });
  });

export async function saveCouponAction(raw: unknown): Promise<AdminResult> {
  return guarded("marketing.write", async (actorId) => {
    const c = couponSchema.parse(raw);
    const rupees = (v: number) => Math.round(v * 100);
    const ids = (s?: string) => (s ? s.split(",").map((x) => x.trim()).filter(Boolean) : []);
    const data = {
      code: c.code,
      description: c.description || null,
      type: c.type,
      value: c.type === "FIXED" ? rupees(c.value) : c.type === "PERCENT" ? Math.round(c.value) : 0,
      minSubtotal: rupees(c.minSubtotal),
      maxDiscount: typeof c.maxDiscount === "number" ? rupees(c.maxDiscount) : null,
      usageLimit: typeof c.usageLimit === "number" ? c.usageLimit : null,
      perCustomerLimit: typeof c.perCustomerLimit === "number" ? c.perCustomerLimit : null,
      firstOrderOnly: c.firstOrderOnly,
      startsAt: c.startsAt instanceof Date ? c.startsAt : null,
      endsAt: c.endsAt instanceof Date ? c.endsAt : null,
      categoryIds: ids(c.categoryIds),
      franchiseIds: ids(c.franchiseIds),
      isActive: c.isActive,
    };
    const clash = await db.coupon.findFirst({ where: { code: c.code, ...(c.id ? { NOT: { id: c.id } } : {}) } });
    if (clash) return { ok: false, error: `Code ${c.code} already exists.` };
    const row = c.id ? await db.coupon.update({ where: { id: c.id }, data }) : await db.coupon.create({ data });
    await audit({ actorId, action: c.id ? "coupon.update" : "coupon.create", entityType: "Coupon", entityId: row.id, data: { code: row.code } });
    revalidatePath("/admin/coupons");
    return { ok: true, message: `Coupon ${row.code} saved.` };
  });
}


// ── Gift cards & loyalty ──

export async function issueGiftCardAction(raw: unknown): Promise<AdminResult<{ code: string }>> {
  return guarded("marketing.write", async (actorId) => {
    const { issueGiftCard, RewardError } = await import("@/server/rewards/service");
    const i = z
      .object({
        amount: z.coerce.number().min(1).max(100_000),
        recipientEmail: z.union([z.literal(""), z.string().trim().email()]).optional(),
        senderName: z.string().trim().max(80).optional(),
        message: z.string().trim().max(300).optional(),
        expiresAt: z.union([z.literal(""), z.coerce.date()]).optional(),
      })
      .parse(raw);
    try {
      const { giftCard, code } = await issueGiftCard({ amount: Math.round(i.amount * 100), recipientEmail: i.recipientEmail || null, senderName: i.senderName || null, message: i.message || null, expiresAt: i.expiresAt instanceof Date ? i.expiresAt : null, actorId });
      await audit({ actorId, action: "giftcard.issue", entityType: "GiftCard", entityId: giftCard.id, data: { amount: giftCard.initialValue, last4: giftCard.last4, to: giftCard.recipientEmail } });
      revalidatePath("/admin/gift-cards");
      return { ok: true, message: giftCard.recipientEmail ? `Gift card emailed to ${giftCard.recipientEmail}.` : "Gift card created. Copy the code now; it won't be shown again.", data: { code } };
    } catch (err) {
      if (err instanceof RewardError) return { ok: false, error: err.message };
      throw err;
    }
  });
}

export async function setGiftCardActiveAction(id: string, active: boolean): Promise<AdminResult> {
  return guarded("marketing.write", async (actorId) => {
    await db.giftCard.update({ where: { id: z.string().max(40).parse(id) }, data: { isActive: active } });
    await audit({ actorId, action: active ? "giftcard.enable" : "giftcard.disable", entityType: "GiftCard", entityId: id });
    revalidatePath("/admin/gift-cards");
    return { ok: true, message: active ? "Gift card enabled." : "Gift card disabled." };
  });
}

export async function adjustPointsAction(userId: string, data: Record<string, unknown>): Promise<AdminResult> {
  return guarded("customers.write", async (actorId) => {
    const { addPoints, RewardError } = await import("@/server/rewards/service");
    const points = z.coerce.number().int().min(-100_000).max(100_000).refine((n) => n !== 0, "Enter points to add or remove").parse(data.points);
    const note = z.string().trim().min(2, "Add a reason").max(200).parse(data.note);
    try {
      await db.$transaction((tx) => addPoints(tx, z.string().max(40).parse(userId), points, "ADJUSTMENT", note));
    } catch (err) {
      if (err instanceof RewardError) return { ok: false, error: err.message };
      throw err;
    }
    await audit({ actorId, action: "loyalty.adjust", entityType: "User", entityId: userId, data: { points, note } });
    revalidatePath(`/admin/customers/${userId}`);
    return { ok: true, message: `${points > 0 ? "Added" : "Removed"} ${Math.abs(points)} points.` };
  });
}
