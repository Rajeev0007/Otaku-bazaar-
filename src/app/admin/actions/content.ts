"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { slugify } from "@/lib/utils";
import { guarded, type AdminResult } from "@/server/admin/guard";
import { clearMemo } from "@/server/memo";
import { RAIL_SOURCES, SECTION_TYPES } from "@/lib/homepage-sections";

// ── Homepage & banners ──

export async function updateSectionAction(id: string, patch: { isActive?: boolean; title?: string; subtitle?: string; move?: "up" | "down" }): Promise<AdminResult> {
  return guarded("content.write", async (actorId) => {
    const p = z.object({ isActive: z.boolean().optional(), title: z.string().max(120).optional(), subtitle: z.string().max(240).optional(), move: z.enum(["up", "down"]).optional() }).parse(patch);
    const sections = await db.homepageSection.findMany({ orderBy: { position: "asc" } });
    const idx = sections.findIndex((s) => s.id === id);
    if (idx < 0) return { ok: false, error: "Section not found." };
    if (p.move) {
      const swap = p.move === "up" ? idx - 1 : idx + 1;
      if (swap >= 0 && swap < sections.length) {
        const order = [...sections];
        [order[idx], order[swap]] = [order[swap]!, order[idx]!];
        await db.$transaction(order.map((s, i) => db.homepageSection.update({ where: { id: s.id }, data: { position: i } })));
      }
    }
    if (p.isActive !== undefined || p.title !== undefined || p.subtitle !== undefined) {
      await db.homepageSection.update({ where: { id }, data: { isActive: p.isActive, title: p.title, subtitle: p.subtitle } });
    }
    await audit({ actorId, action: "homepage.section", entityType: "HomepageSection", entityId: id, data: p });
    clearMemo("home:");
    revalidatePath("/");
    revalidatePath("/admin/homepage");
    return { ok: true, message: "Homepage updated." };
  });
}

const bannerSchema = z.object({
  id: z.string().max(40).optional(),
  placement: z.enum(["hero", "promo"]),
  title: z.string().trim().min(2).max(120),
  subtitle: z.string().trim().max(240).optional(),
  ctaLabel: z.string().trim().max(40).optional(),
  ctaHref: z.string().trim().max(300).refine((v) => !v || (v.startsWith("/") && !v.startsWith("//")) || v.startsWith("https://"), "Link must start with / or https://").optional(),
  imageUrl: z.string().trim().min(1).max(1000),
  position: z.coerce.number().int().min(0).max(100).default(0),
  isActive: z.boolean().default(true),
  startsAt: z.union([z.literal(""), z.coerce.date()]).optional(),
  endsAt: z.union([z.literal(""), z.coerce.date()]).optional(),
});

export async function saveBannerAction(raw: unknown): Promise<AdminResult> {
  return guarded("content.write", async (actorId) => {
    const b = bannerSchema.parse(raw);
    const data = {
      placement: b.placement,
      title: b.title,
      subtitle: b.subtitle || null,
      ctaLabel: b.ctaLabel || null,
      ctaHref: b.ctaHref || null,
      imageUrl: b.imageUrl,
      position: b.position,
      isActive: b.isActive,
      startsAt: b.startsAt instanceof Date ? b.startsAt : null,
      endsAt: b.endsAt instanceof Date ? b.endsAt : null,
    };
    const row = b.id ? await db.banner.update({ where: { id: b.id }, data }) : await db.banner.create({ data });
    await audit({ actorId, action: b.id ? "banner.update" : "banner.create", entityType: "Banner", entityId: row.id, data: { title: row.title } });
    clearMemo("home:");
    revalidatePath("/");
    revalidatePath("/admin/homepage");
    return { ok: true, message: "Banner saved." };
  });
}

export async function deleteBannerAction(id: string): Promise<AdminResult> {
  return guarded("content.write", async (actorId) => {
    await db.banner.delete({ where: { id: z.string().max(40).parse(id) } });
    await audit({ actorId, action: "banner.delete", entityType: "Banner", entityId: id });
    clearMemo("home:");
    revalidatePath("/");
    revalidatePath("/admin/homepage");
    return { ok: true, message: "Banner deleted." };
  });
}

// ── Pages ──

export async function savePageAction(raw: unknown): Promise<AdminResult> {
  return guarded("content.write", async (actorId) => {
    const p = z
      .object({
        id: z.string().max(40).optional(),
        title: z.string().trim().min(2).max(120),
        slug: z.string().trim().max(80).optional(),
        body: z.string().max(100_000),
        isPublished: z.boolean().default(true),
        seoTitle: z.string().trim().max(70).optional(),
        seoDescription: z.string().trim().max(170).optional(),
      })
      .parse(raw);
    const slug = slugify(p.slug || p.title);
    const clash = await db.page.findFirst({ where: { slug, ...(p.id ? { NOT: { id: p.id } } : {}) } });
    if (clash) return { ok: false, error: `The URL /pages/${slug} is already used.` };
    const data = { title: p.title, slug, body: p.body, isPublished: p.isPublished, seoTitle: p.seoTitle || null, seoDescription: p.seoDescription || null };
    const row = p.id ? await db.page.update({ where: { id: p.id }, data }) : await db.page.create({ data });
    await audit({ actorId, action: p.id ? "page.update" : "page.create", entityType: "Page", entityId: row.id, data: { slug } });
    revalidatePath(`/pages/${slug}`);
    revalidatePath("/admin/pages");
    return { ok: true, message: "Page saved." };
  });
}

// ── FAQs (shown on /support) ──

const faqSchema = z.object({
  id: z.string().max(40).optional().or(z.literal("")),
  group: z.enum(["orders", "shipping", "payment", "returns", "account", "general"]),
  question: z.string().trim().min(5, "Write the question").max(200),
  answer: z.string().trim().min(5, "Write the answer").max(2000),
  position: z.coerce.number().int().min(0).max(999).default(0),
});

export async function saveFaqAction(raw: Record<string, unknown>): Promise<AdminResult> {
  return guarded("content.write", async (actorId) => {
    const { id, ...data } = faqSchema.parse(raw);
    const faq = id ? await db.faq.update({ where: { id }, data }) : await db.faq.create({ data });
    await audit({ actorId, action: id ? "faq.update" : "faq.create", entityType: "Faq", entityId: faq.id, data: { name: faq.question } });
    revalidatePath("/support");
    revalidatePath("/admin/faq");
    return { ok: true, message: id ? "FAQ saved." : "FAQ added." };
  });
}

export async function deleteFaqAction(id: string): Promise<AdminResult> {
  return guarded("content.write", async (actorId) => {
    await db.faq.delete({ where: { id: z.string().max(40).parse(id) } });
    await audit({ actorId, action: "faq.delete", entityType: "Faq", entityId: id });
    revalidatePath("/support");
    revalidatePath("/admin/faq");
    return { ok: true, message: "FAQ deleted." };
  });
}

// ── Blog ──

export async function savePostAction(raw: Record<string, unknown>): Promise<AdminResult<{ id: string; redirect?: string }>> {
  return guarded("content.write", async (actorId) => {
    const { savePost, BlogError } = await import("@/server/blog/service");
    // datetime-local has no zone: the editor shows India time.
    const publishAt = typeof raw.publishAt === "string" && raw.publishAt ? `${raw.publishAt}:00+05:30` : undefined;
    try {
      const post = await savePost({ ...raw, publishAt });
      await audit({ actorId, action: raw.id ? "blog.update" : "blog.create", entityType: "BlogPost", entityId: post.id, data: { name: post.title } });
      revalidatePath("/blog");
      revalidatePath(`/blog/${post.slug}`);
      revalidatePath("/admin/blog");
      return { ok: true, message: post.publishedAt ? (post.publishedAt > new Date() ? "Post scheduled." : "Post published.") : "Draft saved.", data: { id: post.id, redirect: raw.id ? undefined : `/admin/blog/${post.id}` } };
    } catch (err) {
      if (err instanceof BlogError) return { ok: false, error: err.message };
      throw err;
    }
  });
}

export async function deletePostAction(id: string): Promise<AdminResult<{ redirect: string }>> {
  return guarded("content.write", async (actorId) => {
    const post = await db.blogPost.delete({ where: { id: z.string().max(40).parse(id) } });
    await audit({ actorId, action: "blog.delete", entityType: "BlogPost", entityId: id, data: { name: post.title } });
    revalidatePath("/blog");
    return { ok: true, message: "Post deleted.", data: { redirect: "/admin/blog" } };
  });
}

// ── Menus (header + footer) ──

export async function saveNavigationAction(raw: unknown): Promise<AdminResult> {
  return guarded("content.write", async (actorId) => {
    const { storeSettingsSchema, updateStoreSettings } = await import("@/server/settings");
    const parsed = storeSettingsSchema.shape.navigation.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue?.path.filter((p) => typeof p === "number").map((n) => Number(n) + 1).join(" → ");
      return { ok: false, error: `${issue?.message ?? "Check the links."}${where ? ` (row ${where})` : ""}. Labels can't be empty; links start with / or https://.` };
    }
    await updateStoreSettings({ navigation: parsed.data });
    await audit({ actorId, action: "navigation.update", entityType: "Setting", entityId: "store", data: parsed.data });
    revalidatePath("/", "layout");
    return { ok: true, message: "Menus saved." };
  });
}

// ── Homepage sections: add, configure, delete ──

const sectionLink = z
  .string()
  .trim()
  .max(300)
  .refine((v) => !v || (v.startsWith("/") && !v.startsWith("//")) || v.startsWith("https://"), "Link must start with / or https://")
  .optional();

export async function addSectionAction(raw: Record<string, unknown>): Promise<AdminResult> {
  return guarded("content.write", async (actorId) => {
    const p = z
      .object({
        type: z.enum(SECTION_TYPES),
        title: z.string().trim().max(120).optional(),
        subtitle: z.string().trim().max(240).optional(),
        source: z.enum(RAIL_SOURCES).optional(),
        href: sectionLink,
      })
      .parse(raw);
    if (p.type === "PRODUCT_RAIL" && !p.title) return { ok: false, error: "Give the product rail a title, e.g. “New this week”." };
    const last = await db.homepageSection.findFirst({ orderBy: { position: "desc" }, select: { position: true } });
    const config = p.type === "PRODUCT_RAIL" ? { source: p.source ?? "trending", ...(p.href ? { href: p.href } : {}) } : {};
    const s = await db.homepageSection.create({ data: { type: p.type, title: p.title || null, subtitle: p.subtitle || null, config, position: (last?.position ?? -1) + 1 } });
    await audit({ actorId, action: "homepage.section_add", entityType: "HomepageSection", entityId: s.id, data: p });
    clearMemo("home:");
    revalidatePath("/");
    revalidatePath("/admin/homepage");
    return { ok: true, message: "Section added at the bottom. Use the arrows to move it." };
  });
}

/** Product rails: which products and where "View all" goes. */
export async function updateRailAction(id: string, raw: Record<string, unknown>): Promise<AdminResult> {
  return guarded("content.write", async (actorId) => {
    const p = z.object({ title: z.string().trim().min(1).max(120), subtitle: z.string().trim().max(240).optional(), source: z.enum(RAIL_SOURCES), href: sectionLink }).parse(raw);
    const s = await db.homepageSection.findUnique({ where: { id } });
    if (!s || s.type !== "PRODUCT_RAIL") return { ok: false, error: "Section not found." };
    const config = { ...((s.config ?? {}) as object), source: p.source, href: p.href || undefined };
    await db.homepageSection.update({ where: { id }, data: { title: p.title, subtitle: p.subtitle || null, config } });
    await audit({ actorId, action: "homepage.section", entityType: "HomepageSection", entityId: id, data: p });
    clearMemo("home:");
    revalidatePath("/");
    revalidatePath("/admin/homepage");
    return { ok: true, message: "Rail updated." };
  });
}

export async function deleteSectionAction(id: string): Promise<AdminResult> {
  return guarded("content.write", async (actorId) => {
    const s = await db.homepageSection.findUnique({ where: { id } });
    if (!s) return { ok: false, error: "Section not found." };
    await db.homepageSection.delete({ where: { id } });
    await audit({ actorId, action: "homepage.section_delete", entityType: "HomepageSection", entityId: id, data: { type: s.type, title: s.title } });
    clearMemo("home:");
    revalidatePath("/");
    revalidatePath("/admin/homepage");
    return { ok: true, message: "Section removed." };
  });
}
