import { db } from "@/server/db";
import { getStoreSettings } from "@/server/settings";
import { appUrl } from "@/lib/utils";

export const dynamic = "force-dynamic";

const x = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

/** RSS 2.0 feed of the latest 30 published posts. */
export async function GET() {
  const [posts, s] = await Promise.all([db.blogPost.findMany({ where: { publishedAt: { lte: new Date() } }, orderBy: { publishedAt: "desc" }, take: 30 }), getStoreSettings()]);
  const items = posts
    .map((p) => `<item><title>${x(p.title)}</title><link>${x(appUrl(`/blog/${p.slug}`))}</link><guid isPermaLink="true">${x(appUrl(`/blog/${p.slug}`))}</guid><pubDate>${p.publishedAt!.toUTCString()}</pubDate>${p.excerpt ? `<description>${x(p.excerpt)}</description>` : ""}${p.tags.map((t) => `<category>${x(t)}</category>`).join("")}</item>`)
    .join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${x(`${s.name} Blog`)}</title><link>${x(appUrl("/blog"))}</link><description>${x(s.tagline)}</description><language>en-in</language>${items}</channel></rss>`;
  return new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=600" } });
}
