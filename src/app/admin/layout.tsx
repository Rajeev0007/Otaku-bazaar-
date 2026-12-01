import type { Metadata } from "next";
import { requireStaff } from "@/server/auth/session";
import { hasPermission } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { AdminNav } from "@/components/admin/admin-nav";
import { ADMIN_NAV, type NavBadge } from "@/lib/admin-nav";
import { getSetupState } from "@/server/setup";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin · The Otaku Bazaar" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** "Needs attention" counts for the menu, in one query. */
async function badgeCounts(): Promise<Record<NavBadge, number>> {
  const [r] = await db.$queryRaw<Record<NavBadge, bigint>[]>`
    SELECT
      (SELECT COUNT(*) FROM "Order" WHERE "status" IN ('PLACED','PAYMENT_CONFIRMED','PROCESSING','PACKED')) AS "toFulfil",
      (SELECT COUNT(*) FROM "ReturnRequest" WHERE "status" IN ('REQUESTED','APPROVED','PICKUP_SCHEDULED','RECEIVED')) AS "openReturns",
      (SELECT COUNT(*) FROM "SupportTicket" WHERE "status" IN ('OPEN','PENDING_STAFF')) AS "openTickets",
      ((SELECT COUNT(*) FROM "Review" WHERE "status" = 'PENDING') + (SELECT COUNT(*) FROM "ProductQuestion" WHERE "status" = 'PENDING')) AS "pendingReviews",
      (SELECT COUNT(*) FROM "ErrorLog" WHERE "resolvedAt" IS NULL) AS "openErrors"`;
  return Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [k, Number(v)])) as Record<NavBadge, number>;
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Same guard as the store: an unfinished or out-of-date database shows /setup instead of crashing.
  const setup = await getSetupState();
  if (setup.database !== "ok" || !setup.roles || !setup.owner) redirect("/setup");
  const user = await requireStaff(undefined, "/admin");
  const counts = await badgeCounts().catch(() => null);
  const sections = ADMIN_NAV.map((s) => ({
    section: s.section,
    items: s.items.filter((i) => hasPermission(user.permissions, i.permission)).map(({ href, label, icon, badge }) => ({ href, label, icon, count: badge && counts ? counts[badge] : 0 })),
  })).filter((s) => s.items.length);
  return (
    <div className="min-h-dvh bg-bg lg:grid lg:grid-cols-[248px_1fr]">
      <AdminNav sections={sections} user={{ name: user.name, email: user.email }} />
      <main className="min-w-0 px-3 py-5 sm:px-6 sm:py-8 lg:px-8">{children}</main>
    </div>
  );
}
