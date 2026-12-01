// Regression tests for the pre-launch security review. Each test names the attack it prevents.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { addItem, findActiveCart, getOrCreateCart } from "@/server/cart/service";
import { cancelOrder, confirmRazorpayPayment, placeOrder, releaseExpiredReservations, UnknownPaymentError, updateOrderStatus } from "@/server/orders/service";
import { checkGiftCard, issueGiftCard, pointsBalance } from "@/server/rewards/service";
import { requestReturn, returnableItems, updateReturn } from "@/server/returns/service";
import { applyTrackingUpdate, mapShiprocketStatus } from "@/server/shipping/shiprocket";
import { findOrCreateOAuthUser, createSessionRecord, registerUser } from "@/server/auth/service";
import { checkSecondFactor, confirmTwoStepSetup, startTwoStepSetup } from "@/server/auth/two-step";
import { hotp, verifyTotp, currentStep, base32Decode } from "@/server/security/totp";
import { randomToken } from "@/server/security/crypto";
import { makeProduct, makeUser } from "./helpers";
import type { CheckoutInput } from "@/lib/checkout";

let calls: { url: string; body: unknown }[] = [];

beforeAll(async () => {
  process.env.RAZORPAY_KEY_ID = "rzp_test_ABC123";
  process.env.RAZORPAY_KEY_SECRET = "rzp_test_secret_value";
  const market = await db.market.upsert({ where: { code: "IN" }, create: { code: "IN", name: "India", currency: "INR", countries: ["IN"], isActive: true, isDefault: true }, update: { isActive: true } });
  const zone = (await db.shippingZone.findFirst({ where: { marketId: market.id } })) ?? (await db.shippingZone.create({ data: { name: "All India", marketId: market.id, countries: ["IN"] } }));
  await db.shippingRate.upsert({ where: { zoneId_code: { zoneId: zone.id, code: "standard" } }, create: { zoneId: zone.id, code: "standard", name: "Standard", baseRate: 4900, minDays: 4, maxDays: 7 }, update: {} });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, body });
    const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
    if (url.endsWith("/orders")) return ok({ id: `order_${randomToken(6)}`, amount: body.amount, currency: "INR" });
    if (url.includes("/refund")) return ok({ id: `rfnd_${randomToken(6)}`, status: "processed", amount: body.amount });
    return ok({});
  });
});
afterEach(() => {
  calls = [];
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await db.$disconnect();
});

const address = { fullName: "Asha Rao", phone: "+91 98765 43210", line1: "12 MG Road", line2: "", landmark: "", city: "Bengaluru", state: "Karnataka" as const, postalCode: "560001", country: "IN" as const, instructions: "" };
const input = (over: Partial<CheckoutInput> = {}): CheckoutInput => ({ email: `sec-${randomToken(4).toLowerCase()}@test.local`, phone: "+91 98765 43210", shipping: address, billingSameAsShipping: true, shippingMethod: "standard", paymentMethod: "razorpay", giftCardCode: "", usePoints: false, couponCode: "", notes: "", saveAddress: false, marketingOptIn: false, idempotencyKey: randomToken(16), ...over });
const payId = () => `pay_${randomToken(8).replace(/[^a-zA-Z0-9]/g, "x")}`;

async function cartWith(variantId: string, qty = 1) {
  const { cart, newGuestToken } = await getOrCreateCart({});
  await addItem(cart.id, variantId, qty);
  return (await findActiveCart({ guestToken: newGuestToken }))!;
}
const stock = async (variantId: string) => db.inventoryItem.findUniqueOrThrow({ where: { variantId } });

describe("payments", () => {
  it("cancel-then-pay: a late payment is refunded and never revives the order or double-spends the gift card", async () => {
    const { variants } = await makeProduct({ stock: [3], price: 100_000 });
    const { code } = await issueGiftCard({ amount: 90_000 });
    const r = await placeOrder(input({ giftCardCode: code }), await cartWith(variants[0]!.id), { userId: null });
    expect(r.next.type).toBe("razorpay");
    const rzp = r.next.type === "razorpay" ? r.next.razorpayOrderId : "";

    await cancelOrder(r.orderId, { reason: "Changed my mind", actorId: null, byCustomer: true });
    const gcAfterCancel = await checkGiftCard(code);
    expect(gcAfterCancel.ok && gcAfterCancel.balance).toBe(90_000);

    const res = await confirmRazorpayPayment({ razorpayOrderId: rzp, razorpayPaymentId: payId() });
    expect(res.changed).toBe(false);
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId }, include: { refunds: true } });
    expect(o.status).toBe("CANCELLED");
    expect(o.refunds).toHaveLength(1);
    expect(o.refunds[0]).toMatchObject({ status: "SUCCEEDED", amount: o.grandTotal });
    expect(calls.some((c) => c.url.includes("/refund"))).toBe(true);
    expect((await stock(variants[0]!.id)).onHand).toBe(3);
    const gc = await checkGiftCard(code);
    expect(gc.ok && gc.balance).toBe(90_000); // restored once, not spent again
  });

  it("payment after the hold expired: confirmed if stock is there, otherwise cancelled and refunded", async () => {
    const { variants } = await makeProduct({ stock: [1], price: 50_000 });
    const r = await placeOrder(input(), await cartWith(variants[0]!.id), { userId: null });
    await db.inventoryReservation.updateMany({ where: { orderId: r.orderId }, data: { releasedAt: new Date() } });
    await db.inventoryItem.update({ where: { variantId: variants[0]!.id }, data: { reserved: 0, onHand: 0 } }); // sold elsewhere meanwhile
    await confirmRazorpayPayment({ razorpayOrderId: r.next.type === "razorpay" ? r.next.razorpayOrderId : "", razorpayPaymentId: payId() });
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId }, include: { refunds: true } });
    expect(o.status).toBe("CANCELLED");
    expect(o.refunds[0]?.status).toBe("SUCCEEDED");
    expect((await stock(variants[0]!.id)).onHand).toBe(0); // no negative stock
  });

  it("rejects a webhook whose amount doesn't match the order, and ignores unknown payments", async () => {
    const { variants } = await makeProduct({ stock: [2], price: 70_000 });
    const r = await placeOrder(input(), await cartWith(variants[0]!.id), { userId: null });
    const rzp = r.next.type === "razorpay" ? r.next.razorpayOrderId : "";
    await expect(confirmRazorpayPayment({ razorpayOrderId: rzp, razorpayPaymentId: payId(), amount: 100, currency: "INR" })).rejects.toThrow(/doesn't match/);
    expect((await db.order.findUniqueOrThrow({ where: { id: r.orderId } })).status).toBe("PENDING_PAYMENT");
    await expect(confirmRazorpayPayment({ razorpayOrderId: "order_notours", razorpayPaymentId: payId() })).rejects.toBeInstanceOf(UnknownPaymentError);
  });

  it("concurrent cancel and payment end consistent: one refund at most, stock correct", async () => {
    const { variants } = await makeProduct({ stock: [4], price: 40_000 });
    for (let i = 0; i < 3; i++) {
      const r = await placeOrder(input(), await cartWith(variants[0]!.id), { userId: null });
      const rzp = r.next.type === "razorpay" ? r.next.razorpayOrderId : "";
      await Promise.allSettled([cancelOrder(r.orderId, { reason: "race", actorId: null }), confirmRazorpayPayment({ razorpayOrderId: rzp, razorpayPaymentId: payId() })]);
      const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId }, include: { refunds: true } });
      expect(["CANCELLED", "PAYMENT_CONFIRMED"]).toContain(o.status);
      expect(o.refunds.length).toBe(o.status === "CANCELLED" ? 1 : 0);
    }
    const inv = await stock(variants[0]!.id);
    const live = await db.order.count({ where: { status: "PAYMENT_CONFIRMED", items: { some: { variantId: variants[0]!.id } } } });
    expect([inv.onHand, inv.reserved]).toEqual([4 - live, 0]);
  });

  it("an idempotency key from another cart can't be used to grab someone's order", async () => {
    const { variants } = await makeProduct({ stock: [5] });
    const key = randomToken(16);
    await placeOrder(input({ idempotencyKey: key, paymentMethod: "cod" }), await cartWith(variants[0]!.id), { userId: null });
    await expect(placeOrder(input({ idempotencyKey: key, paymentMethod: "cod" }), await cartWith(variants[0]!.id), { userId: null })).rejects.toThrow(/refresh/);
  });

  it("caps unpaid online orders per email so stock can't be locked up", async () => {
    const { variants } = await makeProduct({ stock: [20] });
    const email = `hold-${randomToken(4).toLowerCase()}@test.local`;
    for (let i = 0; i < 3; i++) await placeOrder(input({ email }), await cartWith(variants[0]!.id), { userId: null });
    await expect(placeOrder(input({ email }), await cartWith(variants[0]!.id), { userId: null })).rejects.toThrow(/unpaid orders/);
    expect(await releaseExpiredReservations(new Date(Date.now() + 31 * 60_000))).toBeGreaterThanOrEqual(3);
  });
});

describe("coupons", () => {
  it("usage limits count unpaid orders, so a single-use coupon can't be used many times", async () => {
    const code = `ONE${randomToken(4).replace(/[^A-Za-z0-9]/g, "X").toUpperCase()}`;
    await db.coupon.create({ data: { code, type: "PERCENT", value: 10, usageLimit: 1 } });
    const { variants } = await makeProduct({ stock: [10], price: 80_000 });
    await placeOrder(input({ couponCode: code }), await cartWith(variants[0]!.id), { userId: null });
    await expect(placeOrder(input({ couponCode: code }), await cartWith(variants[0]!.id), { userId: null })).rejects.toThrow(/usage limit/);
  });
});

describe("returns", () => {
  async function delivered(userId: string | null, price = 60_000) {
    const { variants } = await makeProduct({ stock: [5], price });
    const owner = userId ? { userId } : {};
    const { cart, newGuestToken } = await getOrCreateCart(owner);
    await addItem(cart.id, variants[0]!.id, 1);
    const c = (await findActiveCart(userId ? { userId } : { guestToken: newGuestToken }))!;
    const r = await placeOrder(input({ paymentMethod: "cod" }), c, { userId });
    const admin = await makeUser();
    await updateOrderStatus(r.orderId, "SHIPPED", { actorId: admin.id, carrier: "Test", trackingNumber: `T${randomToken(6)}` });
    await updateOrderStatus(r.orderId, "DELIVERED", { actorId: admin.id });
    const { items } = await returnableItems(r.orderId);
    const rr = await requestReturn(r.orderId, { kind: "RETURN", reason: "Damaged or defective", items: [{ orderItemId: items[0]!.orderItemId, quantity: 1 }] }, null);
    await updateReturn(rr.id, "APPROVED", { actorId: admin.id });
    await updateReturn(rr.id, "RECEIVED", { actorId: admin.id, restock: true });
    return { orderId: r.orderId, returnId: rr.id, admin };
  }

  it("never refunds more than the order total, and a double 'received' can't restock twice", async () => {
    const { orderId, returnId, admin } = await delivered(null);
    const o = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    await expect(updateReturn(returnId, "RECEIVED", { actorId: admin.id, restock: true })).rejects.toThrow();
    await expect(updateReturn(returnId, "REFUNDED", { actorId: admin.id, refundAmount: o.grandTotal + 1 })).rejects.toThrow(/more than is left/);
    await updateReturn(returnId, "REFUNDED", { actorId: admin.id, refundAmount: o.grandTotal });
    expect((await db.refund.aggregate({ where: { orderId }, _sum: { amount: true } }))._sum.amount).toBe(o.grandTotal);
  });

  it("takes back reward points earned on a refunded order", async () => {
    const user = await makeUser();
    const { orderId, returnId, admin } = await delivered(user.id, 100_000);
    const earned = await pointsBalance(user.id);
    expect(earned).toBeGreaterThan(0);
    const o = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    await updateReturn(returnId, "REFUNDED", { actorId: admin.id, refundAmount: o.grandTotal });
    expect(await pointsBalance(user.id)).toBe(0);
  });
});

describe("shipping webhooks", () => {
  it("can't move hand-entered shipments, and RTO statuses never count as delivered", async () => {
    expect(mapShiprocketStatus("RTO OUT FOR DELIVERY")).toBe("DELIVERY_FAILED");
    expect(mapShiprocketStatus("RTO DELIVERED")).toBe("RETURNED");
    const { variants } = await makeProduct({ stock: [3] });
    const r = await placeOrder(input({ paymentMethod: "cod" }), await cartWith(variants[0]!.id), { userId: null });
    const admin = await makeUser();
    const awb = `MAN${randomToken(6)}`;
    await updateOrderStatus(r.orderId, "SHIPPED", { actorId: admin.id, carrier: "India Post", trackingNumber: awb });
    expect((await applyTrackingUpdate(awb, "DELIVERED")).applied).toBe(false);
    expect((await db.order.findUniqueOrThrow({ where: { id: r.orderId } })).status).toBe("SHIPPED");
  });
});

describe("accounts", () => {
  it("Google sign-in to a pre-registered, unverified account wipes the squatter's password and sessions", async () => {
    const email = `victim-${randomToken(4).toLowerCase()}@test.local`;
    const squatter = await registerUser({ name: "Attacker", email, password: "attacker123" });
    await createSessionRecord(squatter.id);
    const u = await findOrCreateOAuthUser({ provider: "google", providerAccountId: `g-${randomToken(6)}`, email, emailVerified: true, name: "Victim" });
    expect(u.id).toBe(squatter.id);
    const after = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(after.passwordHash).toBeNull();
    expect(after.emailVerifiedAt).not.toBeNull();
    expect(await db.session.count({ where: { userId: u.id } })).toBe(0);
  });
});

describe("two-step sign-in", () => {
  it("matches the RFC 6238 test vector", () => {
    const secret = Buffer.from("12345678901234567890");
    expect(hotp(secret, Math.floor(59 / 30), 8)).toBe("94287082");
    expect(hotp(secret, Math.floor(1111111109 / 30), 8)).toBe("07081804");
  });

  it("sets up with a confirmed code, rejects reused codes, and recovery codes work once", async () => {
    const user = await makeUser();
    const { secret, uri, qrSvg } = await startTwoStepSetup(user.id);
    expect(uri).toMatch(/^otpauth:\/\/totp\//);
    expect(qrSvg).toMatch(/^<svg/);
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).totpSecret).not.toContain(secret); // encrypted at rest
    const now = Date.now();
    const code = hotp(base32Decode(secret), currentStep(now));
    const recovery = await confirmTwoStepSetup(user.id, code);
    expect(recovery).toHaveLength(10);
    // Same code again (replay) is refused; the next step's code works.
    await expect(checkSecondFactor(user.id, code)).rejects.toThrow();
    const next = hotp(base32Decode(secret), currentStep(now) + 1);
    expect(verifyTotp(secret, next, { now: now + 30_000 })).not.toBeNull();
    await expect(checkSecondFactor(user.id, next)).resolves.toBe("app");
    await expect(checkSecondFactor(user.id, recovery[0]!.toLowerCase())).resolves.toBe("recovery");
    await expect(checkSecondFactor(user.id, recovery[0]!)).rejects.toThrow();
  });
});
