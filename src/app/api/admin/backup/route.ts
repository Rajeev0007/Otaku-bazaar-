import { assertPermission, ForbiddenError } from "@/server/auth/session";
import { db } from "@/server/db";
import { audit } from "@/server/audit";

export const maxDuration = 60;

/**
 * Full business-data backup as one JSON file: catalog, stock, orders, customers, content and settings.
 * Never included: passwords, two-step secrets, sessions, sign-in tokens, saved API keys, image bytes.
 */
export async function GET() {
  let actorId: string;
  try {
    actorId = (await assertPermission("settings.write")).id;
  } catch (err) {
    if (err instanceof ForbiddenError) return new Response("Forbidden", { status: 403 });
    throw err;
  }
  const userSelect = { id: true, email: true, name: true, phone: true, status: true, isStaff: true, marketingOptIn: true, emailVerifiedAt: true, tags: true, createdAt: true } as const;
  const [store, categories, franchises, brands, collections, collectionProducts, products, variants, images, inventory, inventoryLog, users, addresses, orders, orderItems, orderEvents, payments, refunds, shipments, returns, returnItems, coupons, couponRedemptions, giftCards, loyalty, reviews, questions, tickets, ticketMessages, pages, blog, faqs, homepage, banners, newsletter, roles, userRoles, markets, zones, rates] = await Promise.all([
    db.setting.findUnique({ where: { key: "store" } }),
    db.category.findMany(), db.animeFranchise.findMany(), db.brand.findMany(), db.collection.findMany(), db.collectionProduct.findMany(),
    db.product.findMany(), db.productVariant.findMany(), db.productImage.findMany(), db.inventoryItem.findMany(), db.inventoryTransaction.findMany({ orderBy: { createdAt: "asc" } }),
    db.user.findMany({ select: userSelect }), db.address.findMany(),
    db.order.findMany({ omit: { accessTokenHash: true } }), db.orderItem.findMany(), db.orderEvent.findMany(), db.payment.findMany(), db.refund.findMany(), db.shipment.findMany(),
    db.returnRequest.findMany(), db.returnItem.findMany(),
    db.coupon.findMany(), db.couponRedemption.findMany(), db.giftCard.findMany({ omit: { codeHash: true } }), db.loyaltyTransaction.findMany(),
    db.review.findMany(), db.productQuestion.findMany(), db.supportTicket.findMany(), db.ticketMessage.findMany(),
    db.page.findMany(), db.blogPost.findMany(), db.faq.findMany(), db.homepageSection.findMany(), db.banner.findMany(), db.newsletterSubscriber.findMany(),
    db.role.findMany({ include: { permissions: { include: { permission: { select: { key: true } } } } } }), db.userRole.findMany(),
    db.market.findMany(), db.shippingZone.findMany(), db.shippingRate.findMany(),
  ]);
  const data = { format: "otaku-bazaar-backup", version: 1, createdAt: new Date().toISOString(), note: "Amounts are in paise (₹1 = 100). Image files are not included: keep originals, or connect Vercel Blob.", storeSettings: store?.value ?? null, categories, franchises, brands, collections, collectionProducts, products, variants, images, inventory, inventoryLog, users, addresses, orders, orderItems, orderEvents, payments, refunds, shipments, returns, returnItems, coupons, couponRedemptions, giftCards, loyalty, reviews, questions, tickets, ticketMessages, pages, blog, faqs, homepage, banners, newsletter, roles, userRoles, markets, zones, rates };
  await audit({ actorId, action: "backup.download", entityType: "Backup", data: { orders: orders.length, products: products.length } });
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  return new Response(JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v)), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="otaku-bazaar-backup-${day}.json"`, "Cache-Control": "no-store" },
  });
}
