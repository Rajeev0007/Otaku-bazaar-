import { cache } from "react";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { slugify, isSafeLink } from "@/lib/utils";
import { productCardSelect, visibleWhere } from "@/server/catalog/queries";

/** Published = has a publish date that has passed (future dates are scheduled posts). */
export const publishedWhere = (): Prisma.BlogPostWhereInput => ({ publishedAt: { lte: new Date() } });

export const PAGE_SIZE = 12;

export async function listPosts(opts: { page?: number; tag?: string } = {}) {
  const page = Math.max(1, Math.min(200, opts.page ?? 1));
  const where: Prisma.BlogPostWhereInput = { ...publishedWhere(), ...(opts.tag ? { tags: { has: opts.tag } } : {}) };
  const [posts, total] = await Promise.all([
    db.blogPost.findMany({ where, orderBy: { publishedAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, select: { id: true, slug: true, title: true, excerpt: true, coverUrl: true, tags: true, authorName: true, publishedAt: true, body: true } }),
    db.blogPost.count({ where }),
  ]);
  return { posts: posts.map(({ body, ...p }) => ({ ...p, readMinutes: readingMinutes(body) })), total, page, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export const getPost = cache((slug: string) => db.blogPost.findFirst({ where: { slug, ...publishedWhere() } }));

export async function allTags() {
  const rows = await db.$queryRaw<{ tag: string; n: bigint }[]>`SELECT unnest("tags") AS tag, COUNT(*)::bigint AS n FROM "BlogPost" WHERE "publishedAt" <= now() GROUP BY 1 ORDER BY n DESC LIMIT 20`;
  return rows.map((r) => ({ tag: r.tag, count: Number(r.n) }));
}

export function readingMinutes(body: string) {
  return Math.max(1, Math.round(body.split(/\s+/).filter(Boolean).length / 220));
}

/** Products to show under a post: those sharing a tag, or from an anime whose slug is a tag. */
export async function productsForPost(tags: string[], take = 8) {
  if (!tags.length) return [];
  return db.product.findMany({
    where: { AND: [visibleWhere(), { OR: [{ tags: { hasSome: tags } }, { franchise: { slug: { in: tags } } }] }] },
    orderBy: [{ salesCount: "desc" }, { createdAt: "desc" }],
    take,
    select: productCardSelect,
  });
}

const safeImage = z.string().trim().max(500).refine((v) => v === "" || isSafeLink(v), "Use an uploaded image or an https:// link");

export const postInput = z.object({
  id: z.string().max(40).optional().or(z.literal("")),
  title: z.string().trim().min(3, "Add a title").max(160),
  slug: z.string().trim().max(100).optional(),
  excerpt: z.string().trim().max(300).optional(),
  body: z.string().max(100_000),
  coverUrl: safeImage.optional(),
  tags: z.string().max(400).optional(), // comma separated in the form
  authorName: z.string().trim().max(80).optional(),
  status: z.enum(["draft", "published", "scheduled"]),
  publishAt: z.string().max(40).optional(),
  seoTitle: z.string().trim().max(70).optional(),
  seoDescription: z.string().trim().max(170).optional(),
});

export class BlogError extends Error {}

export async function savePost(raw: unknown) {
  const p = postInput.parse(raw);
  const slug = slugify(p.slug || p.title);
  if (!slug) throw new BlogError("Add a title.");
  const clash = await db.blogPost.findFirst({ where: { slug, ...(p.id ? { NOT: { id: p.id } } : {}) }, select: { id: true } });
  if (clash) throw new BlogError(`The URL /blog/${slug} is already used by another post.`);
  const existing = p.id ? await db.blogPost.findUnique({ where: { id: p.id }, select: { publishedAt: true } }) : null;
  let publishedAt: Date | null = null;
  if (p.status === "published") publishedAt = existing?.publishedAt && existing.publishedAt <= new Date() ? existing.publishedAt : new Date();
  if (p.status === "scheduled") {
    const d = p.publishAt ? new Date(p.publishAt) : null;
    if (!d || Number.isNaN(d.getTime()) || d <= new Date()) throw new BlogError("Pick a future date and time to schedule the post.");
    publishedAt = d;
  }
  const tags = [...new Set((p.tags ?? "").split(",").map((t) => slugify(t)).filter(Boolean))].slice(0, 12);
  const data = {
    title: p.title,
    slug,
    excerpt: p.excerpt || null,
    body: p.body,
    coverUrl: p.coverUrl || null,
    tags,
    authorName: p.authorName || null,
    publishedAt,
    seoTitle: p.seoTitle || null,
    seoDescription: p.seoDescription || null,
  };
  return p.id ? db.blogPost.update({ where: { id: p.id }, data }) : db.blogPost.create({ data });
}
