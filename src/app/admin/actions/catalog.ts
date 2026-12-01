"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { InventoryReason, ProductStatus } from "@prisma/client";
import { deleteProduct, saveProduct, setProductStatus } from "@/server/admin/products";
import { adjustStock, setStock } from "@/server/inventory/service";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { slugify } from "@/lib/utils";
import { guarded, afterStockChange, type AdminResult } from "@/server/admin/guard";

// ── Products ──

export async function saveProductAction(productId: string | null, payload: unknown): Promise<AdminResult<{ id: string; slug: string }>> {
  return guarded("products.write", async (actorId) => {
    const p = await saveProduct(payload, actorId, productId ?? undefined);
    await afterStockChange();
    revalidatePath("/admin/products");
    revalidatePath(`/p/${p.slug}`);
    return { ok: true, message: productId ? "Product saved." : "Product created.", data: { id: p.id, slug: p.slug } };
  });
}

export async function deleteProductAction(productId: string): Promise<AdminResult> {
  return guarded("products.delete", async (actorId) => {
    const r = await deleteProduct(z.string().max(40).parse(productId), actorId);
    revalidatePath("/admin/products");
    return { ok: true, message: r === "archived" ? "Product has order history, so it was archived instead of deleted." : "Product deleted." };
  });
}

export async function bulkStatusAction(ids: string[], status: ProductStatus): Promise<AdminResult> {
  return guarded(status === "ARCHIVED" ? "products.delete" : "products.write", async (actorId) => {
    await setProductStatus(ids, z.nativeEnum(ProductStatus).parse(status), actorId);
    revalidatePath("/admin/products");
    return { ok: true, message: `${ids.length} product${ids.length === 1 ? "" : "s"} updated.` };
  });
}


export async function duplicateProductAction(productId: string): Promise<AdminResult<{ id: string; slug: string }>> {
  return guarded("products.write", async (actorId) => {
    const { duplicateProduct } = await import("@/server/admin/products");
    const p = await duplicateProduct(z.string().max(40).parse(productId), actorId);
    revalidatePath("/admin/products");
    return { ok: true, message: "Copy created", data: { id: p.id, slug: p.slug } };
  });
}
// ── Inventory ──

const adjustSchema = z.object({
  variantId: z.string().max(40),
  mode: z.enum(["adjust", "set"]),
  quantity: z.coerce.number().int().min(-1_000_000).max(1_000_000),
  reason: z.nativeEnum(InventoryReason).default("ADJUSTMENT"),
  note: z.string().trim().max(300).optional(),
});

export async function adjustStockAction(raw: unknown): Promise<AdminResult<{ onHand: number }>> {
  return guarded("inventory.write", async (actorId) => {
    const input = adjustSchema.parse(raw);
    const onHand =
      input.mode === "set"
        ? await setStock(input.variantId, input.quantity, actorId, input.note)
        : await adjustStock({ variantId: input.variantId, delta: input.quantity, reason: input.reason, note: input.note, actorId });
    await audit({ actorId, action: "inventory.adjust", entityType: "ProductVariant", entityId: input.variantId, data: { ...input, onHandAfter: onHand } });
    await afterStockChange();
    revalidatePath("/admin/inventory");
    return { ok: true, message: `Stock updated to ${onHand}.`, data: { onHand } };
  });
}


// ── Catalog taxonomy ──

const taxonomySchema = z.object({
  kind: z.enum(["category", "franchise"]),
  id: z.string().max(40).optional(),
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().max(80).optional(),
  description: z.string().trim().max(1000).optional(),
  imageUrl: z.string().trim().max(1000).optional(),
  parentId: z.string().max(40).optional(),
  accentColor: z.union([z.literal(""), z.string().regex(/^#[0-9a-fA-F]{6}$/)]).optional(),
  isTrending: z.boolean().optional(),
  isActive: z.boolean().optional(),
  showInMenu: z.boolean().optional(),
  position: z.coerce.number().int().min(0).max(1000).default(0),
  returnWindowDays: z.union([z.literal(""), z.coerce.number().int().min(0).max(365)]).optional(),
  seoTitle: z.string().trim().max(70).optional(),
  seoDescription: z.string().trim().max(170).optional(),
});

export async function saveTaxonomyAction(raw: unknown): Promise<AdminResult> {
  return guarded("catalog.write", async (actorId) => {
    const t = taxonomySchema.parse(raw);
    const slug = slugify(t.slug || t.name);
    if (!slug) return { ok: false, error: "Enter a valid name or slug." };
    const common = { name: t.name, slug, description: t.description || null, imageUrl: t.imageUrl || null, position: t.position, seoTitle: t.seoTitle || null, seoDescription: t.seoDescription || null };
    if (t.kind === "category") {
      if (t.parentId && t.parentId === t.id) return { ok: false, error: "A category can't be its own parent." };
      const data = { ...common, parentId: t.parentId || null, isActive: t.isActive ?? true, showInMenu: t.showInMenu ?? true, returnWindowDays: typeof t.returnWindowDays === "number" ? t.returnWindowDays : null };
      const clash = await db.category.findFirst({ where: { slug, ...(t.id ? { NOT: { id: t.id } } : {}) } });
      if (clash) return { ok: false, error: `The URL /c/${slug} is already used.` };
      const row = t.id ? await db.category.update({ where: { id: t.id }, data }) : await db.category.create({ data });
      await audit({ actorId, action: t.id ? "category.update" : "category.create", entityType: "Category", entityId: row.id, data: { name: row.name } });
    } else {
      const data = { ...common, accentColor: t.accentColor || null, isTrending: t.isTrending ?? false };
      const clash = await db.animeFranchise.findFirst({ where: { slug, ...(t.id ? { NOT: { id: t.id } } : {}) } });
      if (clash) return { ok: false, error: `The URL /anime/${slug} is already used.` };
      const row = t.id ? await db.animeFranchise.update({ where: { id: t.id }, data }) : await db.animeFranchise.create({ data });
      await audit({ actorId, action: t.id ? "franchise.update" : "franchise.create", entityType: "AnimeFranchise", entityId: row.id, data: { name: row.name } });
    }
    // Names feed product search text; re-sync affected products.
    if (t.id) {
      const { syncProductAggregates } = await import("@/server/catalog/sync");
      const products = await db.product.findMany({ where: t.kind === "category" ? { categoryId: t.id } : { franchiseId: t.id }, select: { id: true } });
      for (const p of products) await syncProductAggregates(p.id);
    }
    revalidatePath("/admin/catalog");
    revalidatePath("/", "layout");
    return { ok: true, message: "Saved." };
  });
}

export async function deleteTaxonomyAction(kind: "category" | "franchise", id: string): Promise<AdminResult> {
  return guarded("catalog.write", async (actorId) => {
    if (kind === "category") {
      const count = await db.product.count({ where: { categoryId: id } });
      if (count) return { ok: false, error: `Move or delete the ${count} product(s) in this category first.` };
      await db.category.updateMany({ where: { parentId: id }, data: { parentId: null } });
      await db.category.delete({ where: { id } });
    } else {
      await db.animeFranchise.delete({ where: { id } });
    }
    await audit({ actorId, action: `${kind}.delete`, entityType: kind === "category" ? "Category" : "AnimeFranchise", entityId: id });
    revalidatePath("/admin/catalog");
    revalidatePath("/", "layout");
    return { ok: true, message: "Deleted." };
  });
}

// ── Demo catalog ──

export async function loadDemoCatalogAction(): Promise<AdminResult> {
  return guarded("products.write", async (actorId) => {
    const { loadDemoCatalog } = await import("@/server/admin/demo");
    const n = await loadDemoCatalog();
    await audit({ actorId, action: "demo.load", entityType: "Product", data: { count: n } });
    revalidatePath("/", "layout");
    return { ok: true, message: `${n} demo products are in the store. Remove them before launch.` };
  });
}

export async function removeDemoCatalogAction(): Promise<AdminResult> {
  return guarded("products.delete", async (actorId) => {
    const { removeDemoCatalog } = await import("@/server/admin/demo");
    const r = await removeDemoCatalog(actorId);
    revalidatePath("/", "layout");
    return { ok: true, message: `Removed demo catalog: ${r.deleted} deleted, ${r.archived} archived.` };
  });
}
