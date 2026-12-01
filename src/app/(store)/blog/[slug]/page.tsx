import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPost, productsForPost, readingMinutes } from "@/server/blog/service";
import { getStoreSettings } from "@/server/settings";
import { Breadcrumbs } from "@/components/ui/misc";
import { Markdown } from "@/lib/markdown";
import { JsonLd } from "@/lib/seo";
import { ProductRail } from "@/components/store/product-rail";
import { appUrl } from "@/lib/utils";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = await getPost((await params).slug);
  if (!p) return {};
  const description = p.seoDescription ?? p.excerpt ?? p.body.replace(/[#*_>`[\]()!-]/g, "").slice(0, 160);
  return {
    title: p.seoTitle ?? p.title,
    description,
    alternates: { canonical: `/blog/${p.slug}` },
    openGraph: { type: "article", title: p.title, description, publishedTime: p.publishedAt?.toISOString(), modifiedTime: p.updatedAt.toISOString(), images: p.coverUrl ? [p.coverUrl] : undefined, tags: p.tags },
  };
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const post = await getPost((await params).slug);
  if (!post) notFound();
  const [products, s] = await Promise.all([productsForPost(post.tags), getStoreSettings()]);
  return (
    <>
      <div className="container-page pb-10 pt-6">
        <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Blog", href: "/blog" }, { label: post.title }]} />
        <article className="mx-auto mt-8 max-w-3xl">
          <p className="text-sm text-muted">
            {post.publishedAt?.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" })} · {readingMinutes(post.body)} min read{post.authorName ? ` · ${post.authorName}` : ""}
          </p>
          <h1 className="mt-2 text-3xl font-semibold leading-tight sm:text-5xl">{post.title}</h1>
          {post.excerpt && <p className="mt-4 text-lg text-muted">{post.excerpt}</p>}
          {post.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={post.coverUrl} alt="" className="mt-8 aspect-[16/9] w-full rounded-[var(--radius-card)] object-cover" />
          )}
          <Markdown source={post.body} className="prose-store mt-8 text-base" />
          {post.tags.length > 0 && (
            <div className="mt-10 flex flex-wrap gap-2">
              {post.tags.map((t) => <Link prefetch={false} key={t} href={`/blog?tag=${encodeURIComponent(t)}`} className="rounded-full border border-line px-3 py-1.5 text-sm text-muted hover:text-fg">#{t}</Link>)}
            </div>
          )}
        </article>
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "BlogPosting",
            headline: post.title,
            description: post.excerpt ?? undefined,
            image: post.coverUrl ? [post.coverUrl.startsWith("/") ? appUrl(post.coverUrl) : post.coverUrl] : undefined,
            datePublished: post.publishedAt?.toISOString(),
            dateModified: post.updatedAt.toISOString(),
            author: { "@type": post.authorName ? "Person" : "Organization", name: post.authorName ?? s.name },
            publisher: { "@type": "Organization", name: s.name, logo: { "@type": "ImageObject", url: appUrl(s.logoUrl.startsWith("/") ? s.logoUrl : "/img/logo.png") } },
            mainEntityOfPage: appUrl(`/blog/${post.slug}`),
          }}
        />
      </div>
      {products.length > 0 && <ProductRail title="Shop the story" products={products} href={`/shop`} />}
    </>
  );
}
