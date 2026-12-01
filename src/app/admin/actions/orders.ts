"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { guarded, afterStockChange, type AdminResult } from "@/server/admin/guard";

// ── Orders ──

export async function updateOrderStatusAction(orderId: string, data: Record<string, unknown>): Promise<AdminResult> {
  return guarded("orders.write", async (actorId) => {
    const { updateOrderStatus, OrderError } = await import("@/server/orders/service");
    const input = z
      .object({
        status: z.enum(["PROCESSING", "PACKED", "SHIPPED", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "DELAYED", "DELIVERY_FAILED", "RETURNED"]),
        message: z.string().trim().max(300).optional(),
        carrier: z.string().trim().max(60).optional(),
        trackingNumber: z.string().trim().max(80).optional(),
        trackingUrl: z.union([z.literal(""), z.string().trim().url().max(400)]).optional(),
      })
      .parse(data);
    try {
      await updateOrderStatus(z.string().max(40).parse(orderId), input.status, { actorId, ...input });
    } catch (err) {
      if (err instanceof OrderError) return { ok: false, error: err.message };
      throw err;
    }
    await audit({ actorId, action: "order.status", entityType: "Order", entityId: orderId, data: { status: input.status } });
    revalidatePath(`/admin/orders/${orderId}`);
    return { ok: true, message: "Order updated. The customer has been emailed." };
  });
}

export async function adminCancelOrderAction(orderId: string, data: Record<string, unknown>): Promise<AdminResult> {
  return guarded("orders.refund", async (actorId) => {
    const { cancelOrder, OrderError } = await import("@/server/orders/service");
    const reason = z.string().trim().min(3, "Enter a reason").max(300).parse(data.reason);
    try {
      const r = await cancelOrder(z.string().max(40).parse(orderId), { reason, actorId });
      await audit({ actorId, action: "order.cancel", entityType: "Order", entityId: orderId, data: { reason } });
    await afterStockChange();
      revalidatePath(`/admin/orders/${orderId}`);
      return { ok: true, message: r.refundId ? "Cancelled, stock returned and a full refund started." : "Cancelled and stock returned." };
    } catch (err) {
      if (err instanceof OrderError) return { ok: false, error: err.message };
      throw err;
    }
  });
}

export async function retryRefundAction(refundId: string): Promise<AdminResult> {
  return guarded("orders.refund", async (actorId) => {
    const { processRefund } = await import("@/server/orders/service");
    const r = await processRefund(z.string().max(40).parse(refundId));
    await audit({ actorId, action: "refund.retry", entityType: "Refund", entityId: refundId, data: { status: r.status } });
    revalidatePath(`/admin/orders/${r.orderId}`);
    return r.status === "SUCCEEDED" ? { ok: true, message: "Refund succeeded." } : { ok: false, error: "Refund failed again. Check the Razorpay dashboard." };
  });
}

export async function addOrderNoteAction(orderId: string, data: Record<string, unknown>): Promise<AdminResult> {
  return guarded("orders.write", async (actorId) => {
    const o = await db.order.findUniqueOrThrow({ where: { id: z.string().max(40).parse(orderId) }, select: { status: true } });
    const note = z.string().trim().min(1).max(500).parse(data.note);
    await db.orderEvent.create({ data: { orderId, status: o.status, message: note, isPublic: data.public === true, actorId } });
    revalidatePath(`/admin/orders/${orderId}`);
    return { ok: true, message: data.public === true ? "Update shared with the customer." : "Internal note added." };
  });
}

// ── Returns ──

export async function updateReturnAction(returnId: string, data: Record<string, unknown>): Promise<AdminResult> {
  const parsed = z.enum(["APPROVED", "REJECTED", "PICKUP_SCHEDULED", "RECEIVED", "REFUNDED", "EXCHANGED", "CLOSED"]).safeParse(data?.status);
  const to = parsed.success ? parsed.data : "REFUNDED"; // invalid input still goes through the strictest permission check
  return guarded(to === "REFUNDED" ? "orders.refund" : "orders.write", async (actorId) => {
    if (!parsed.success) return { ok: false, error: "Choose a valid status." };
    const { updateReturn, ReturnError } = await import("@/server/returns/service");
    const amount = data.refundAmount === undefined || data.refundAmount === "" ? undefined : Math.round(Number(data.refundAmount) * 100);
    if (amount !== undefined && !(amount > 0)) return { ok: false, error: "Enter a valid refund amount." };
    try {
      const r = await updateReturn(z.string().max(40).parse(returnId), to, {
        actorId,
        note: z.string().trim().max(500).optional().parse(data.note || undefined),
        restock: data.restock === true,
        refundAmount: amount,
        trackingNumber: z.string().trim().max(80).optional().parse(data.trackingNumber || undefined),
      });
      await audit({ actorId, action: `return.${to.toLowerCase()}`, entityType: "ReturnRequest", entityId: r.id });
    } catch (err) {
      if (err instanceof ReturnError) return { ok: false, error: err.message };
      throw err;
    }
    await afterStockChange();
    revalidatePath("/admin/returns");
    return { ok: true, message: "Return updated. The customer has been emailed." };
  });
}

// ── Shipping (Shiprocket) ──

export async function shipWithShiprocketAction(orderId: string): Promise<AdminResult> {
  return guarded("orders.write", async (actorId) => {
    const { shipWithShiprocket, ShippingError } = await import("@/server/shipping/shiprocket");
    try {
      const r = await shipWithShiprocket(z.string().max(40).parse(orderId), actorId);
      await audit({ actorId, action: "order.shiprocket", entityType: "Order", entityId: orderId, data: { awb: r.awb, courier: r.courier } });
      revalidatePath(`/admin/orders/${orderId}`);
      return { ok: true, message: `Booked with ${r.courier}. AWB ${r.awb}. Print the label from the Shipment box.` };
    } catch (err) {
      if (err instanceof ShippingError) return { ok: false, error: err.message };
      throw err;
    }
  });
}

export async function refreshTrackingAction(orderId: string): Promise<AdminResult> {
  return guarded("orders.write", async () => {
    const { refreshTracking, ShippingError } = await import("@/server/shipping/shiprocket");
    try {
      const r = await refreshTracking(z.string().max(40).parse(orderId));
      revalidatePath(`/admin/orders/${orderId}`);
      return { ok: true, message: r.applied ? `Updated to ${String((r as { status?: string }).status).toLowerCase().replace(/_/g, " ")}.` : "No new tracking updates." };
    } catch (err) {
      if (err instanceof ShippingError) return { ok: false, error: err.message };
      throw err;
    }
  });
}
