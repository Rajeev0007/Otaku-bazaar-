import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/auth/session";
import { db } from "@/server/db";
import { Card, PageHeader } from "@/components/admin/ui";
import { ConfirmButton, SimpleForm } from "@/components/admin/simple-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { ImageField, InsertImage } from "@/components/admin/image-field";
import { deletePostAction, savePostAction } from "@/app/admin/actions";

const local = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 16); // datetime-local in IST

export default async function EditPost({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff("content.write", "/admin/blog");
  const { id } = await params;
  const post = id === "new" ? null : await db.blogPost.findUnique({ where: { id } });
  if (id !== "new" && !post) notFound();
  const status = !post?.publishedAt ? "draft" : post.publishedAt > new Date() ? "scheduled" : "published";
  return (
    <>
      <PageHeader title={post ? "Edit post" : "New post"} back={{ href: "/admin/blog", label: "Blog" }} actions={post?.publishedAt && post.publishedAt <= new Date() ? <Link prefetch={false} href={`/blog/${post.slug}`} target="_blank" className="text-sm text-muted hover:text-fg">View ↗</Link> : undefined} />
      <SimpleForm action={savePostAction} extra={{ id: post?.id ?? "" }} submitLabel="Save post" className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Card>
            <div className="space-y-4">
              <Field label="Title" htmlFor="title"><Input id="title" name="title" defaultValue={post?.title} required maxLength={160} /></Field>
              <Field label="Short summary" htmlFor="excerpt" hint="Shown on the blog list and in search results"><Textarea id="excerpt" name="excerpt" rows={2} maxLength={300} defaultValue={post?.excerpt ?? ""} /></Field>
              <Field label="Post (Markdown)" htmlFor="body" hint="## Heading · **bold** · _italic_ · - list · [link](/shop) · ![caption](image link) on its own line">
                <Textarea id="body" name="body" rows={24} defaultValue={post?.body ?? ""} className="font-mono text-sm" />
              </Field>
              <InsertImage />
            </div>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Publishing">
            <div className="space-y-3">
              <Field label="Status" htmlFor="status">
                <Select id="status" name="status" defaultValue={status}>
                  <option value="draft">Draft (hidden)</option>
                  <option value="published">Published</option>
                  <option value="scheduled">Scheduled</option>
                </Select>
              </Field>
              <Field label="Publish at (India time, for scheduled posts)" htmlFor="publishAt"><Input id="publishAt" name="publishAt" type="datetime-local" defaultValue={post?.publishedAt ? local(post.publishedAt) : ""} suppressHydrationWarning /></Field>
              <Field label="URL" htmlFor="slug" hint={`/blog/${post?.slug ?? "made-from-the-title"}`}><Input id="slug" name="slug" defaultValue={post?.slug} /></Field>
              <Field label="Author" htmlFor="authorName"><Input id="authorName" name="authorName" defaultValue={post?.authorName ?? me.name ?? ""} /></Field>
              <Field label="Tags (comma separated)" htmlFor="tags" hint="Use anime slugs like naruto or jujutsu-kaisen to show matching products under the post"><Input id="tags" name="tags" defaultValue={post?.tags.join(", ")} /></Field>
            </div>
          </Card>
          <Card title="Cover image"><ImageField name="coverUrl" defaultValue={post?.coverUrl} /></Card>
          <Card title="Search engines">
            <div className="space-y-3">
              <Field label="Meta title" htmlFor="seoTitle"><Input id="seoTitle" name="seoTitle" maxLength={70} defaultValue={post?.seoTitle ?? ""} /></Field>
              <Field label="Meta description" htmlFor="seoDescription"><Textarea id="seoDescription" name="seoDescription" rows={3} maxLength={170} defaultValue={post?.seoDescription ?? ""} /></Field>
            </div>
          </Card>
          {post && <ConfirmButton action={deletePostAction.bind(null, post.id)} label="Delete post" confirmText="Delete this post permanently?" />}
        </div>
      </SimpleForm>
    </>
  );
}
