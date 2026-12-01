import Link from "next/link";
import { requireStaff } from "@/server/auth/session";
import { db } from "@/server/db";
import { PageHeader, Table } from "@/components/admin/ui";

const fmt = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

export default async function BlogAdmin() {
  await requireStaff("content.write", "/admin/blog");
  const posts = await db.blogPost.findMany({ orderBy: [{ publishedAt: { sort: "desc", nulls: "first" } }, { updatedAt: "desc" }], take: 200 });
  const now = new Date();
  return (
    <>
      <PageHeader title="Blog" description="Anime news, drop announcements, guides. Posts appear at /blog, in search engines and in the RSS feed." actions={<Link prefetch={false} href="/admin/blog/new" className="inline-flex h-10 items-center rounded-full bg-accent px-4 text-sm font-semibold text-accent-fg">New post</Link>} />
      <Table head={["Post", "Status", "Tags", "Updated"]} empty={!posts.length && <p className="p-6 text-center text-sm text-muted">No posts yet. Write your first one.</p>}>
        {posts.map((p) => {
          const status = !p.publishedAt ? "Draft" : p.publishedAt > now ? `Scheduled ${fmt(p.publishedAt)}` : "Published";
          return (
            <tr key={p.id}>
              <td className="px-4 py-3"><Link prefetch={false} href={`/admin/blog/${p.id}`} className="font-medium hover:underline">{p.title}</Link><span className="block text-xs text-muted">/blog/{p.slug}</span></td>
              <td className={`px-4 py-3 text-xs ${status === "Published" ? "text-success" : status === "Draft" ? "text-muted" : "text-warning"}`}>{status}</td>
              <td className="px-4 py-3 text-xs text-muted">{p.tags.join(", ")}</td>
              <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">{fmt(p.updatedAt)}</td>
            </tr>
          );
        })}
      </Table>
    </>
  );
}
