import type { Metadata } from "next";
import Link from "next/link";
import { listPosts, allTags } from "@/server/blog/service";
import { Breadcrumbs } from "@/components/ui/misc";
import { getStoreSettings } from "@/server/settings";

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ tag?: string; page?: string }> }): Promise<Metadata> {
  const sp = await searchParams;
  const s = await getStoreSettings();
  return {
    title: sp.tag ? `${sp.tag.replace(/-/g, " ")} · Blog` : "Blog",
    description: `Anime news, merch drops and fan guides from ${s.name}.`,
    alternates: { canonical: sp.tag ? `/blog?tag=${encodeURIComponent(sp.tag)}` : "/blog", types: { "application/rss+xml": "/blog/rss.xml" } },
    robots: Number(sp.page) > 1 ? { index: false, follow: true } : undefined,
  };
}

const date = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });

export default async function BlogIndex({ searchParams }: { searchParams: Promise<{ tag?: string; page?: string }> }) {
  const sp = await searchParams;
  const tag = sp.tag?.slice(0, 60);
  const [{ posts, page, pageCount }, tags] = await Promise.all([listPosts({ page: Number(sp.page) || 1, tag }), allTags()]);
  const href = (p: number) => `/blog?${new URLSearchParams({ ...(tag ? { tag } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;
  return (
    <div className="container-page pb-16 pt-6">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Blog", href: tag ? "/blog" : undefined }, ...(tag ? [{ label: `#${tag}` }] : [])]} />
      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-2">Stories</p>
          <h1 className="section-title text-3xl font-semibold sm:text-4xl">{tag ? `#${tag}` : "The Otaku Bazaar Blog"}</h1>
        </div>
        <a href="/blog/rss.xml" className="text-sm text-muted hover:text-fg">RSS feed</a>
      </div>
      {tags.length > 0 && (
        <div className="mt-6 flex flex-wrap gap-2">
          <Link prefetch={false} href="/blog" className={`rounded-full px-3 py-1.5 text-sm ${!tag ? "bg-fg text-bg" : "border border-line text-muted hover:text-fg"}`}>All</Link>
          {tags.map((t) => (
            <Link prefetch={false} key={t.tag} href={`/blog?tag=${encodeURIComponent(t.tag)}`} className={`rounded-full px-3 py-1.5 text-sm ${tag === t.tag ? "bg-fg text-bg" : "border border-line text-muted hover:text-fg"}`}>#{t.tag}</Link>
          ))}
        </div>
      )}
      {posts.length === 0 ? (
        <p className="mt-16 text-center text-muted">No posts yet. Check back soon!</p>
      ) : (
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {posts.map((p, i) => (
            <article key={p.id} className={`anime-card group flex flex-col ${i === 0 && page === 1 && !tag ? "sm:col-span-2 lg:col-span-2" : ""}`}>
              <Link prefetch={false} href={`/blog/${p.slug}`} className="block overflow-hidden rounded-[var(--radius-card)] bg-surface-2">
                {p.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.coverUrl} alt="" loading={i < 3 ? "eager" : "lazy"} className="aspect-[16/9] w-full object-cover transition duration-700 group-hover:scale-[1.03]" />
                ) : (
                  <div className="grid aspect-[16/9] place-items-center bg-gradient-to-br from-accent-soft to-surface-3 text-4xl font-black text-accent/40">OB</div>
                )}
              </Link>
              <div className="mt-4">
                <p className="text-xs text-muted">{p.publishedAt && date(p.publishedAt)} · {p.readMinutes} min read</p>
                <h2 className="mt-1 text-xl font-semibold leading-snug"><Link prefetch={false} href={`/blog/${p.slug}`} className="hover:underline">{p.title}</Link></h2>
                {p.excerpt && <p className="mt-2 line-clamp-3 text-sm text-muted">{p.excerpt}</p>}
              </div>
            </article>
          ))}
        </div>
      )}
      {pageCount > 1 && (
        <nav className="mt-10 flex justify-center gap-3 text-sm" aria-label="Pages">
          {page > 1 && <Link prefetch={false} href={href(page - 1)} className="rounded-full border border-line px-4 py-2 hover:bg-surface-2">← Newer</Link>}
          <span className="px-2 py-2 text-muted">Page {page} of {pageCount}</span>
          {page < pageCount && <Link prefetch={false} href={href(page + 1)} className="rounded-full border border-line px-4 py-2 hover:bg-surface-2">Older →</Link>}
        </nav>
      )}
    </div>
  );
}
