import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { TwoStepSettings } from "@/components/account/two-step";
import { FormError, FormSuccess } from "@/components/ui/field";

export const metadata: Metadata = { title: "Sign-in & security", robots: { index: false, follow: false } };

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ required?: string; recovery_used?: string }> }) {
  const user = await requireUser("/account/security");
  const sp = await searchParams;
  const hasPassword = !!(await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } })).passwordHash;
  return (
    <div className="container-page max-w-3xl py-10">
      <Link prefetch={false} href="/account" className="text-sm text-muted hover:text-fg">← My account</Link>
      <h1 className="mt-3 text-3xl font-semibold">Sign-in &amp; security</h1>
      <div className="mt-6 space-y-3">
        {sp.required && !user.twoStep && <FormError message="The store owner requires two-step sign-in for staff. Turn it on below to open the admin." />}
        {sp.recovery_used && <FormSuccess message="You signed in with a recovery code. If you've lost your phone, turn two-step off and on again with your new phone." />}
      </div>
      <section className="mt-6 rounded-[var(--radius-card)] border border-line bg-surface p-6">
        <h2 className="text-lg font-semibold">Two-step sign-in</h2>
        <div className="mt-4">
          <TwoStepSettings enabled={user.twoStep} hasPassword={hasPassword} />
        </div>
      </section>
    </div>
  );
}
