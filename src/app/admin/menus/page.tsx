import type { Metadata } from "next";
import { requireStaff } from "@/server/auth/session";
import { db } from "@/server/db";
import { getStoreSettings } from "@/server/settings";
import { PageHeader } from "@/components/admin/ui";
import { MenuEditor } from "@/components/admin/menu-editor";

export const metadata: Metadata = { title: "Menus" };

export default async function MenusAdminPage() {
  await requireStaff("content.write", "/admin/menus");
  const [settings, categories, franchises, pages] = await Promise.all([
    getStoreSettings(),
    db.category.findMany({ where: { isActive: true }, orderBy: [{ parentId: "asc" }, { position: "asc" }], select: { slug: true, name: true } }),
    db.animeFranchise.findMany({ orderBy: { position: "asc" }, select: { slug: true, name: true } }),
    db.page.findMany({ where: { isPublished: true }, orderBy: { title: "asc" }, select: { slug: true, title: true } }),
  ]);
  // Suggestions for the link boxes, so the owner doesn't have to remember URLs.
  const targets = [
    { href: "/shop", label: "All products" },
    { href: "/shop?new=1&sort=newest", label: "New arrivals" },
    { href: "/shop?sort=trending", label: "Trending" },
    { href: "/shop?sort=bestselling", label: "Best sellers" },
    { href: "/shop?limited=1", label: "Limited editions" },
    { href: "/shop?sale=1&sort=discount", label: "Sale" },
    { href: "/anime", label: "All anime series" },
    { href: "/blog", label: "Blog" },
    { href: "/support", label: "Help & support" },
    { href: "/track", label: "Track your order" },
    ...categories.map((c) => ({ href: `/c/${c.slug}`, label: `Category: ${c.name}` })),
    ...franchises.map((f) => ({ href: `/anime/${f.slug}`, label: `Anime: ${f.name}` })),
    ...pages.map((p) => ({ href: `/pages/${p.slug}`, label: `Page: ${p.title}` })),
  ];
  return (
    <>
      <PageHeader title="Menus" description="Choose the links in the header and footer. Changes go live when you save." />
      <MenuEditor initial={settings.navigation} targets={targets} />
    </>
  );
}
