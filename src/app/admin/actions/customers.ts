"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { guarded, type AdminResult } from "@/server/admin/guard";

// ── Customers ──

export async function setCustomerStatusAction(userId: string, status: "ACTIVE" | "SUSPENDED" | "BANNED", reason: string): Promise<AdminResult> {
  return guarded("customers.write", async (actorId) => {
    const s = z.enum(["ACTIVE", "SUSPENDED", "BANNED"]).parse(status);
    const id = z.string().max(40).parse(userId);
    if (id === actorId) return { ok: false, error: "You can't change your own account status." };
    const user = await db.user.findUnique({ where: { id }, select: { isStaff: true, email: true } });
    if (!user) return { ok: false, error: "Customer not found." };
    if (user.isStaff) return { ok: false, error: "This is a staff account. Remove their staff roles first (Staff & roles)." };
    await db.$transaction([
      db.user.update({ where: { id }, data: { status: s } }),
      ...(s === "ACTIVE" ? [] : [db.session.deleteMany({ where: { userId: id } })]),
    ]);
    await audit({ actorId, action: "customer.status", entityType: "User", entityId: id, data: { email: user.email, status: s, reason: z.string().max(300).parse(reason) } });
    revalidatePath(`/admin/customers/${id}`);
    return { ok: true, message: s === "ACTIVE" ? "Account reactivated." : `Account ${s.toLowerCase()} and signed out everywhere.` };
  });
}

export async function setCustomerTagsAction(userId: string, data: Record<string, unknown>): Promise<AdminResult> {
  return guarded("customers.write", async (actorId) => {
    const tags = z
      .string()
      .max(400)
      .parse(data.tags ?? "")
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 20);
    await db.user.update({ where: { id: z.string().max(40).parse(userId) }, data: { tags: [...new Set(tags)] } });
    await audit({ actorId, action: "customer.tags", entityType: "User", entityId: userId, data: { tags } });
    revalidatePath(`/admin/customers/${userId}`);
    return { ok: true, message: "Tags saved." };
  });
}

// ── Reviews & questions ──

export async function moderateReviewAction(reviewId: string, decision: "APPROVED" | "REJECTED" | "DELETE"): Promise<AdminResult> {
  return guarded("reviews.moderate", async (actorId) => {
    const id = z.string().max(40).parse(reviewId);
    const d = z.enum(["APPROVED", "REJECTED", "DELETE"]).parse(decision);
    const review = await db.review.findUnique({ where: { id }, select: { productId: true } });
    if (!review) return { ok: false, error: "Review not found." };
    if (d === "DELETE") await db.review.delete({ where: { id } });
    else await db.review.update({ where: { id }, data: { status: d } });
    const { recomputeRating } = await import("@/server/catalog/sync");
    await recomputeRating(review.productId);
    await audit({ actorId, action: `review.${d.toLowerCase()}`, entityType: "Review", entityId: id });
    revalidatePath("/admin/reviews");
    return { ok: true, message: d === "DELETE" ? "Review deleted." : `Review ${d.toLowerCase()}.` };
  });
}

export async function answerQuestionAction(questionId: string, data: Record<string, unknown>): Promise<AdminResult> {
  return guarded("reviews.moderate", async (actorId) => {
    const id = z.string().max(40).parse(questionId);
    if (data.reject === true) {
      await db.productQuestion.update({ where: { id }, data: { status: "REJECTED" } });
      revalidatePath("/admin/reviews");
      return { ok: true, message: "Question hidden." };
    }
    const answer = z.string().trim().min(2, "Write an answer").max(2000).parse(data.answer);
    const user = await db.user.findUnique({ where: { id: actorId }, select: { name: true } });
    await db.productQuestion.update({ where: { id }, data: { answer, status: "APPROVED", answeredBy: user?.name ?? "The Otaku Bazaar", answeredAt: new Date() } });
    await audit({ actorId, action: "question.answer", entityType: "ProductQuestion", entityId: id });
    revalidatePath("/admin/reviews");
    return { ok: true, message: "Answer published on the product page." };
  });
}

// ── Newsletter ──

export async function unsubscribeAction(id: string): Promise<AdminResult> {
  return guarded("marketing.write", async (actorId) => {
    await db.newsletterSubscriber.update({ where: { id: z.string().max(40).parse(id) }, data: { unsubscribedAt: new Date() } });
    await audit({ actorId, action: "newsletter.unsubscribe", entityType: "NewsletterSubscriber", entityId: id });
    revalidatePath("/admin/newsletter");
    return { ok: true, message: "Unsubscribed." };
  });
}

// ── Support ──

export async function staffReplyAction(ticketId: string, data: Record<string, unknown>): Promise<AdminResult> {
  return guarded("support.write", async (actorId) => {
    const { addMessage } = await import("@/server/support/service");
    await addMessage(z.string().max(40).parse(ticketId), String(data.body ?? ""), { userId: actorId, isStaff: true });
    if (data.close === true) await db.supportTicket.update({ where: { id: ticketId }, data: { status: "RESOLVED" } });
    await audit({ actorId, action: "support.reply", entityType: "SupportTicket", entityId: ticketId });
    revalidatePath(`/admin/support/${ticketId}`);
    return { ok: true, message: "Reply emailed to the customer." };
  });
}

export async function updateTicketAction(ticketId: string, data: Record<string, unknown>): Promise<AdminResult> {
  return guarded("support.write", async (actorId) => {
    const p = z.object({ status: z.enum(["OPEN", "PENDING_CUSTOMER", "PENDING_STAFF", "RESOLVED", "CLOSED"]).optional(), priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional() }).parse(data);
    await db.supportTicket.update({ where: { id: z.string().max(40).parse(ticketId) }, data: p });
    await audit({ actorId, action: "support.update", entityType: "SupportTicket", entityId: ticketId, data: p });
    revalidatePath(`/admin/support/${ticketId}`);
    return { ok: true, message: "Ticket updated." };
  });
}
