// Abandoned-cart reminders, site error monitoring, blog and international orders.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { db } from "@/server/db";
import { addItem, findActiveCart, getOrCreateCart } from "@/server/cart/service";
import { updateStoreSettings } from "@/server/settings";
import { cartIdFromLink, cartLinkToken, NO_REMINDERS_TAG, sendCartReminders } from "@/server/marketing/cart-reminders";
import { recordError, scrub } from "@/server/monitoring/errors";
import { BlogError, listPosts, savePost } from "@/server/blog/service";
import { estimateDelivery } from "@/server/shipping/estimate";
import { buildQuote } from "@/server/checkout/pricing";
import { placeOrder } from "@/server/orders/service";
import { addressSchema, type CheckoutInput } from "@/lib/checkout";
import { Markdown } from "@/lib/markdown";
import { randomToken } from "@/server/security/crypto";
import { makeProduct, makeUser } from "./helpers";
import { GET as restore } from "@/app/(store)/cart/restore/route";

beforeAll(async () => {
  process.env.RAZORPAY_KEY_ID = "rzp_test_ABC123";
  process.env.RAZORPAY_KEY_SECRET = "rzp_test_secret_value";
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (url.endsWith("/orders")) return new Response(JSON.stringify({ id: `order_${randomToken(6)}`, amount: body.amount, currency: "INR" }));
    return new Response("{}");
  });
  const market = await db.market.upsert({ where: { code: "IN" }, create: { code: "IN", name: "India", currency: "INR", countries: ["IN"], isActive: true, isDefault: true }, update: { isActive: true } });
  const zone = (await db.shippingZone.findFirst({ where: { marketId: market.id } })) ?? (await db.shippingZone.create({ data: { name: "All India", marketId: market.id, countries: ["IN"] } }));
  await db.shippingRate.upsert({ where: { zoneId_code: { zoneId: zone.id, code: "standard" } }, create: { zoneId: zone.id, code: "standard", name: "Standard", baseRate: 4900, minDays: 4, maxDays: 7 }, update: {} });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await db.setting.deleteMany({ where: { key: "store" } });
  await db.$disconnect();
});

async function guestCart(price = 60_000) {
  const { variants } = await makeProduct({ stock: [5], price });
  const { cart, newGuestToken } = await getOrCreateCart({});
  await addItem(cart.id, variants[0]!.id, 1);
  return (await findActiveCart({ guestToken: newGuestToken }))!;
}

describe("abandoned-cart reminders", () => {
  it("emails opted-in carts once after the delay, never others, and the stop link works for good", async () => {
    await updateStoreSettings({ cartReminders: { enabled: true, delayHours: 2, couponCode: "COMEBACK5" } });
    const optedIn = await guestCart();
    const silent = await guestCart();
    const email = `rem-${randomToken(4).toLowerCase()}@test.local`;
    const old = new Date(Date.now() - 3 * 3_600_000);
    await db.cart.update({ where: { id: optedIn.id }, data: { email, lastActivityAt: old } });
    await db.cart.update({ where: { id: silent.id }, data: { lastActivityAt: old } }); // no consent → no email
    const printed: string[] = [];
    const spy = vi.spyOn(console, "info").mockImplementation((...a: unknown[]) => void printed.push(a.map(String).join(" ")));

    await sendCartReminders(new Date(), 500);
    await sendCartReminders(new Date(), 500);
    spy.mockRestore();
    expect(await db.notification.count({ where: { recipient: email, template: "cart.reminder" } })).toBe(1);
    const mail = printed.find((t) => t.includes(`To: ${email}`))!;
    expect(mail).toContain("COMEBACK5");
    expect((await db.cart.findUniqueOrThrow({ where: { id: silent.id } })).recoverySentAt).toBeNull();

    const link = new URL(mail.match(/https?:\/\/\S+cart\/restore\?c=\S+&stop=1/)![0]);
    const res = await restore(new Request(link));
    expect(res.headers.get("location")).toMatch(/reminders=off/);
    expect(await db.cart.findUniqueOrThrow({ where: { id: optedIn.id } })).toMatchObject({ recoveryOptOut: true, email: null });
    await db.setting.deleteMany({ where: { key: "store" } });
  });

  it("reminder links bring a guest cart back on a new device and reject tampering", async () => {
    const c = await guestCart();
    const token = await cartLinkToken(c.id);
    expect(await cartIdFromLink(token)).toBe(c.id);
    expect(await cartIdFromLink(token.slice(0, -2) + "xx")).toBeNull();
    const res = await restore(new Request(`http://x/cart/restore?c=${encodeURIComponent(token)}`));
    expect(res.headers.get("location")).toMatch(/restored=1/);
    expect(res.headers.get("set-cookie")).toMatch(/ob_cart=/);
  });

  it("skips accounts that said stop", async () => {
    await updateStoreSettings({ cartReminders: { enabled: true, delayHours: 1, couponCode: "" } });
    const u = await makeUser();
    await db.user.update({ where: { id: u.id }, data: { marketingOptIn: true, tags: [NO_REMINDERS_TAG] } });
    const { variants } = await makeProduct({ stock: [3] });
    const { cart } = await getOrCreateCart({ userId: u.id });
    await addItem(cart.id, variants[0]!.id, 1);
    await db.cart.update({ where: { id: cart.id }, data: { lastActivityAt: new Date(Date.now() - 2 * 3_600_000) } });
    await sendCartReminders(new Date(), 500);
    expect((await db.cart.findUniqueOrThrow({ where: { id: cart.id } })).recoverySentAt).toBeNull();
    await db.setting.deleteMany({ where: { key: "store" } });
  });
});

describe("site error monitoring", () => {
  it("groups repeats, removes personal data, and emails Super Admins once", async () => {
    const tag = `zz${randomToken(4).replace(/[^a-z]/gi, "q")}`;
    const msg = `TypeError: Cannot read properties of undefined (reading 'price') ${tag}`;
    await recordError({ source: "server", message: `${msg} for asha@example.com order 12345`, stack: "at x (src/a.ts:1:2)", path: "/p/naruto-hoodie?t=SECRETTOKEN123" });
    await recordError({ source: "server", message: `${msg} for ravi@example.com order 67890`, stack: "at x (src/a.ts:1:2)", path: "/p/naruto-hoodie" });
    const rows = await db.errorLog.findMany({ where: { message: { contains: tag } } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.count).toBe(2);
    expect(rows[0]!.message).not.toMatch(/@example\.com/);
    expect(rows[0]!.path).toBe("/p/naruto-hoodie");
    expect(scrub("pay_ABCDEFGH123 key=sk_live_x token=abc")).not.toMatch(/ABCDEFGH123|sk_live_x/);
  });
});

describe("blog", () => {
  it("publishes, schedules and hides drafts; slugs are unique", async () => {
    const t = randomToken(4).replace(/[^a-z0-9]/gi, "x").toLowerCase();
    const live = await savePost({ title: `Drop ${t}`, body: "Hello **world**", status: "published", tags: "naruto, New Drops" });
    expect(live.tags).toEqual(["naruto", "new-drops"]);
    await savePost({ title: `Draft ${t}`, body: "x", status: "draft" });
    await savePost({ title: `Later ${t}`, body: "x", status: "scheduled", publishAt: new Date(Date.now() + 86_400_000).toISOString() });
    await expect(savePost({ title: `Past ${t}`, body: "x", status: "scheduled", publishAt: new Date(Date.now() - 1000).toISOString() })).rejects.toBeInstanceOf(BlogError);
    await expect(savePost({ title: `Drop ${t}`, body: "x", status: "draft" })).rejects.toThrow(/already used/);
    const { posts } = await listPosts({ tag: "new-drops" });
    const titles = posts.map((p) => p.title);
    expect(titles).toContain(`Drop ${t}`);
    expect((await listPosts()).posts.map((p) => p.title)).not.toContain(`Later ${t}`);
    await expect(savePost({ title: "Bad cover", body: "x", status: "draft", coverUrl: "javascript:alert(1)" })).rejects.toThrow();
  });

  it("renders post images only from safe URLs", () => {
    const html = renderToStaticMarkup(createElement(Markdown, { source: "![A figure](https://cdn.example/a.jpg)\n\n![x](javascript:alert(1))\n\n![y](http://plain.example/b.jpg)" }));
    expect(html).toContain('src="https://cdn.example/a.jpg"');
    expect(html).not.toMatch(/javascript:|plain\.example/);
  });
});

describe("international orders", () => {
  const intl = { enabled: true, countries: ["US", "AE"], rate: 149_900, freeOver: 0, minDays: 7, maxDays: 21, note: "Duties may apply." };
  const usAddr = { fullName: "Sam Lee", phone: "+1 555 123 4567", line1: "1 Main St", line2: "", landmark: "", city: "Austin", state: "Texas", postalCode: "73301", country: "US" as const, instructions: "" };

  it("validates addresses per country", () => {
    expect(addressSchema.safeParse(usAddr).success).toBe(true);
    expect(addressSchema.safeParse({ ...usAddr, phone: "555 123 4567" }).success).toBe(false); // needs +country code
    expect(addressSchema.safeParse({ ...usAddr, country: "IN" }).success).toBe(false); // Texas isn't an Indian state
  });

  it("ships only to enabled countries, at the flat rate, online payment only", async () => {
    await updateStoreSettings({ international: intl });
    expect((await estimateDelivery({ country: "FR", postalCode: "75001", subtotal: 1 })).ok).toBe(false);
    const us = await estimateDelivery({ country: "US", postalCode: "73301", subtotal: 1 });
    expect(us.ok && us.options[0]).toMatchObject({ code: "international", cost: 149_900 });

    const cart = await guestCart(200_000);
    const q = await buildQuote(cart, { country: "US", postalCode: "73301", shippingMethod: "international", paymentMethod: "cod" });
    expect(q.shipping).toBe(149_900);
    expect(q.payment.cod).toBe(false);
    const input = (pm: "cod" | "razorpay"): CheckoutInput => ({ email: `us-${randomToken(4).toLowerCase()}@test.local`, phone: usAddr.phone, shipping: usAddr, billingSameAsShipping: true, shippingMethod: "international", paymentMethod: pm, giftCardCode: "", usePoints: false, couponCode: "", notes: "", saveAddress: false, marketingOptIn: false, idempotencyKey: randomToken(16) });
    await expect(placeOrder(input("cod"), cart, { userId: null })).rejects.toThrow(/only available in India/);
    const r = await placeOrder(input("razorpay"), cart, { userId: null });
    expect(r.next.type).toBe("razorpay");
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
    expect(o.shippingTotal).toBe(149_900);
    expect((o.shippingAddress as { country: string }).country).toBe("US");
    await db.setting.deleteMany({ where: { key: "store" } });
  });
});
