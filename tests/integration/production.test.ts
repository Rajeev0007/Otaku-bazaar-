// Regression tests for the second pre-launch review (bugs and security) and the live wallpaper feature.
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { addItem, buildCartView, findActiveCart, getOrCreateCart } from "@/server/cart/service";
import { saveProduct } from "@/server/admin/products";
import { addBusinessDays } from "@/server/shipping/estimate";
import { sniffBackground, sniffImage } from "@/server/storage";
import { storeSettingsSchema, updateStoreSettings, getStoreSettings } from "@/server/settings";
import { redactSecrets } from "@/server/email";
import { confirmTwoStepSetup, startTwoStepSetup, TwoStepError } from "@/server/auth/two-step";
import { createSessionRecord, getUserBySessionToken, registerUser } from "@/server/auth/service";
import { deleteAccount } from "@/server/account/privacy";
import { hotp, base32Decode, currentStep } from "@/server/security/totp";
import { normalizeQuery } from "@/lib/catalog-filters";
import { randomToken } from "@/server/security/crypto";
import { makeProduct, makeUser } from "./helpers";
import { GET as media } from "@/app/media/[id]/route";

afterAll(async () => {
  await db.setting.deleteMany({ where: { key: "store" } });
  await db.$disconnect();
});

describe("cart", () => {
  it("never promises free shipping when the threshold is 0 (it means 'no free shipping')", async () => {
    await updateStoreSettings({ freeShippingThreshold: 0, standardShipping: 4900 });
    const { variants } = await makeProduct({ stock: [5], price: 500_000 });
    const { cart, newGuestToken } = await getOrCreateCart({});
    await addItem(cart.id, variants[0]!.id, 1);
    const view = await buildCartView(await findActiveCart({ guestToken: newGuestToken }));
    expect(view.shippingEstimate).toBe(4900);
    expect(view.amountToFreeShipping).toBe(0);
    await db.setting.deleteMany({ where: { key: "store" } });
  });
});

describe("product editor", () => {
  const base = (categoryId: string, over: Record<string, unknown> = {}) => ({ name: `Hoodie ${randomToken(4)}`, categoryId, status: "ACTIVE", ...over });

  it("accepts Indian-formatted prices like 1,299 and ₹1,299.50", async () => {
    const { category } = await makeProduct();
    const admin = await makeUser();
    const p = await saveProduct(base(category.id, { variants: [{ price: "₹1,299.50", stock: 2 }] }), admin.id);
    const v = await db.productVariant.findFirstOrThrow({ where: { productId: p.id } });
    expect(v.price).toBe(129_950);
  });

  it("refuses to publish a product with every option turned off (its page would break)", async () => {
    const { category } = await makeProduct();
    const admin = await makeUser();
    await expect(saveProduct(base(category.id, { variants: [{ price: 999, isActive: false }] }), admin.id)).rejects.toThrow();
  });

  it("re-adding a removed option with the same SKU brings it back instead of failing", async () => {
    const { category } = await makeProduct();
    const admin = await makeUser();
    const sku = `RE-${randomToken(4).replace(/[^A-Za-z0-9]/g, "X").toUpperCase()}`;
    const p = await saveProduct(base(category.id, { variants: [{ sku: `${sku}-S`, size: "S", price: 999, stock: 1 }, { sku: `${sku}-M`, size: "M", price: 999, stock: 1 }] }), admin.id);
    const s = await db.productVariant.findFirstOrThrow({ where: { productId: p.id, size: "S" } });
    await saveProduct(base(category.id, { slug: p.slug, variants: [{ id: s.id, sku: `${sku}-S`, size: "S", price: 999, stock: 1 }] }), admin.id, p.id); // remove M
    await saveProduct(base(category.id, { slug: p.slug, variants: [{ id: s.id, sku: `${sku}-S`, size: "S", price: 999, stock: 1 }, { sku: `${sku}-M`, size: "M", price: 999, stock: 3 }] }), admin.id, p.id);
    const all = await db.productVariant.findMany({ where: { productId: p.id } });
    expect(all).toHaveLength(2);
    expect(all.every((v) => v.isActive)).toBe(true);
  });
});

describe("dates and search", () => {
  it("counts delivery days on the India calendar", () => {
    // Saturday 20:00 IST = 14:30 UTC. Next business day in India is Monday (Sunday skipped).
    const sat = new Date("2026-12-05T14:30:00Z");
    const d = addBusinessDays(sat, 1);
    expect(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d)).toBe("2026-12-07");
  });
  it("keeps non-Latin search words", () => {
    expect(normalizeQuery("ワンピース フィギュア!")).toBe("ワンピース フィギュア");
    expect(normalizeQuery("Naruto!! Hoodie")).toBe("naruto hoodie");
  });
});

describe("settings", () => {
  it("saving one field of a section keeps the rest of that section", async () => {
    await updateStoreSettings({ loyalty: { ...storeSettingsSchema.parse({}).loyalty, pointsPer100: 7, maxRedeemPercent: 33 } });
    await updateStoreSettings({ loyalty: { enabled: false } } as never);
    const s = await getStoreSettings();
    expect(s.loyalty).toMatchObject({ enabled: false, pointsPer100: 7, maxRedeemPercent: 33 });
    await db.setting.deleteMany({ where: { key: "store" } });
  });
  it("background links must be a site path or https", () => {
    const s = storeSettingsSchema.parse({ appearance: { background: { enabled: true, url: "javascript:alert(1)", posterUrl: "https://cdn.example/p.jpg" } } });
    expect(s.appearance.background.url).toBe("");
    expect(s.appearance.background.posterUrl).toBe("https://cdn.example/p.jpg");
    expect(s.appearance.background).toMatchObject({ dim: 55, mobile: "video", themes: [] });
  });
});

describe("live wallpaper files", () => {
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from("ftypisom"), Buffer.alloc(20)]);
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(20)]);
  const gif = Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(20)]);
  const svg = Buffer.from("<svg onload=alert(1)>");
  it("accepts MP4, WebM and GIF only for backgrounds, never SVG", () => {
    expect(sniffBackground(mp4)?.type).toBe("video/mp4");
    expect(sniffBackground(webm)?.type).toBe("video/webm");
    expect(sniffBackground(gif)?.type).toBe("image/gif");
    expect(sniffBackground(svg)).toBeNull();
    expect(sniffImage(mp4)).toBeNull(); // product photos stay images only
  });
  it("serves stored videos with byte ranges (needed by Safari/iPhone)", async () => {
    const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));
    const f = await db.mediaFile.create({ data: { contentType: "video/mp4", size: bytes.length, bytes } });
    const full = await media(new Request("http://x/media/" + f.id), { params: Promise.resolve({ id: f.id }) });
    expect(full.status).toBe(200);
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    const part = await media(new Request("http://x/media/" + f.id, { headers: { range: "bytes=100-199" } }), { params: Promise.resolve({ id: f.id }) });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 100-199/1000");
    expect((await part.arrayBuffer()).byteLength).toBe(100);
    const bad = await media(new Request("http://x/media/" + f.id, { headers: { range: "bytes=5000-" } }), { params: Promise.resolve({ id: f.id }) });
    expect(bad.status).toBe(416);
  });
});

describe("security, second pass", () => {
  it("turning on two-step needs the password, signs out other sessions and verifies the current one", async () => {
    const email = `ts-${randomToken(4).toLowerCase()}@test.local`;
    const u = await registerUser({ name: "T", email, password: "secret123" });
    const other = await createSessionRecord(u.id);
    const mine = await createSessionRecord(u.id);
    const mineUser = await getUserBySessionToken(mine.token);
    const { secret } = await startTwoStepSetup(u.id);
    const code = hotp(base32Decode(secret), currentStep());
    await expect(confirmTwoStepSetup(u.id, code, { password: "wrong-pass1", keepSessionId: mineUser!.sessionId })).rejects.toBeInstanceOf(TwoStepError);
    await confirmTwoStepSetup(u.id, code, { password: "secret123", keepSessionId: mineUser!.sessionId });
    expect(await getUserBySessionToken(other.token)).toBeNull();
    expect(await getUserBySessionToken(mine.token)).toMatchObject({ twoStep: true, twoStepVerified: true });
  });

  it("a session from before two-step was turned on doesn't count as verified", async () => {
    const u = await makeUser();
    const s = await createSessionRecord(u.id);
    await db.user.update({ where: { id: u.id }, data: { totpEnabledAt: new Date() } });
    expect(await getUserBySessionToken(s.token)).toMatchObject({ twoStep: true, twoStepVerified: false });
  });

  it("stored email copies never contain working links or gift card codes", () => {
    const out = redactSecrets("Reset: https://s.test/reset-password?token=abc123 Order: https://s.test/order/OB1/open?t=zzz Card OBGC-ABCD-EFGH-JKLM");
    expect(out).not.toMatch(/abc123|zzz|ABCD-EFGH/);
  });

  it("account deletion also removes notifications, votes and two-step secrets", async () => {
    const u = await makeUser();
    await db.user.update({ where: { id: u.id }, data: { totpSecret: "enc", totpEnabledAt: new Date(), recoveryCodeHashes: ["x"] } });
    await db.notification.create({ data: { userId: u.id, channel: "EMAIL", template: "t", recipient: u.email, body: "hi" } });
    await deleteAccount(u.id);
    expect(await db.notification.count({ where: { recipient: u.email } })).toBe(0);
    expect(await db.user.findUniqueOrThrow({ where: { id: u.id } })).toMatchObject({ totpSecret: null, totpEnabledAt: null, recoveryCodeHashes: [] });
  });
});
