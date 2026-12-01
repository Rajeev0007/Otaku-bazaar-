import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { pendingTwoStep } from "@/server/auth/session";
import { AuthShell } from "@/components/auth/auth-shell";
import { TwoStepLoginForm } from "@/components/account/two-step";

export const metadata: Metadata = { title: "Two-step sign-in", robots: { index: false, follow: false } };

export default async function TwoStepPage() {
  if (!(await pendingTwoStep())) redirect("/login?error=two_step_expired");
  return (
    <AuthShell title="Enter your code" subtitle="Open your authenticator app and enter the 6-digit code for The Otaku Bazaar." footer={<Link prefetch={false} href="/login" className="font-semibold text-fg hover:underline">Start again</Link>}>
      <TwoStepLoginForm />
    </AuthShell>
  );
}
