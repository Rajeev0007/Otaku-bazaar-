import type { Permission } from "@/server/auth/permissions";
import type { IconName } from "@/components/ui/icon";

export type NavBadge = "toFulfil" | "openTickets" | "pendingReviews" | "openErrors" | "openReturns";
export type NavItem = { href: string; label: string; icon: IconName; permission: Permission; badge?: NavBadge };

/** Admin menu, grouped. Items are hidden from staff who lack the permission. */
export const ADMIN_NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "",
    items: [
      { href: "/admin", label: "Dashboard", icon: "home", permission: "dashboard.view" },
      { href: "/admin/analytics", label: "Analytics", icon: "chart", permission: "dashboard.view" },
    ],
  },
  {
    section: "Sales",
    items: [
      { href: "/admin/orders", label: "Orders", icon: "bag", permission: "orders.read", badge: "toFulfil" },
      { href: "/admin/returns", label: "Returns", icon: "refresh", permission: "orders.read", badge: "openReturns" },
      { href: "/admin/support", label: "Support tickets", icon: "mail", permission: "support.read", badge: "openTickets" },
    ],
  },
  {
    section: "Catalog",
    items: [
      { href: "/admin/products", label: "Products", icon: "package", permission: "products.read" },
      { href: "/admin/inventory", label: "Inventory", icon: "box", permission: "inventory.read" },
      { href: "/admin/catalog", label: "Categories & anime", icon: "layers", permission: "catalog.write" },
    ],
  },
  {
    section: "Customers",
    items: [
      { href: "/admin/customers", label: "Customers", icon: "users", permission: "customers.read" },
      { href: "/admin/reviews", label: "Reviews & Q&A", icon: "star", permission: "reviews.moderate", badge: "pendingReviews" },
      { href: "/admin/newsletter", label: "Newsletter", icon: "mail", permission: "marketing.write" },
    ],
  },
  {
    section: "Marketing",
    items: [
      { href: "/admin/coupons", label: "Coupons", icon: "tag", permission: "marketing.write" },
      { href: "/admin/gift-cards", label: "Gift cards", icon: "gift", permission: "marketing.write" },
    ],
  },
  {
    section: "Content",
    items: [
      { href: "/admin/homepage", label: "Homepage", icon: "home", permission: "content.write" },
      { href: "/admin/menus", label: "Menus", icon: "list", permission: "content.write" },
      { href: "/admin/blog", label: "Blog", icon: "edit", permission: "content.write" },
      { href: "/admin/pages", label: "Pages & policies", icon: "list", permission: "content.write" },
      { href: "/admin/faq", label: "FAQs", icon: "info", permission: "content.write" },
    ],
  },
  {
    section: "Settings",
    items: [
      { href: "/admin/settings", label: "Store settings", icon: "settings", permission: "settings.write" },
      { href: "/admin/integrations", label: "Integrations", icon: "zap", permission: "settings.write" },
      { href: "/admin/staff", label: "Staff & roles", icon: "users", permission: "staff.manage" },
      { href: "/admin/errors", label: "Site errors", icon: "alert", permission: "settings.write", badge: "openErrors" },
      { href: "/admin/audit", label: "Audit log", icon: "history", permission: "audit.read" },
      { href: "/admin/backup", label: "Backup", icon: "upload", permission: "settings.write" },
    ],
  },
];
