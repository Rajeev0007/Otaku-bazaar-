import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/session";
import { getIntegrations } from "@/server/integrations";
import { AuthShell } from "@/components/auth/auth-shell";
import { GoogleButton, LoginForm } from "@/components/auth/auth-forms";
import { FormError } from "@/components/ui/field";
import { safeRedirectPath } from "@/lib/utils";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

const OAUTH_ERRORS: Record<string, string> = {
  oauth: "Google sign-in didn't complete. Please try again.",
  oauth_email: "Your Google email isn't verified. Verify it with Google or sign in with a password.",
  suspended: "This account is not active. Please contact support.",
  two_step_expired: "Your sign-in timed out. Please sign in again.",
  two_step_again: "For the admin, please sign in again with your authenticator code.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  const next = safeRedirectPath(sp.next, "/account");
  // Already signed in: go on, except when the admin asked this session to re-verify with two-step.
  if (sp.error !== "two_step_again" && (await getCurrentUser())) redirect(next);
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to track orders, sync your wishlist and check out faster."
      footer={
        <>
          New here?{" "}
          <Link prefetch={false} href={`/register?next=${encodeURIComponent(next)}`} className="font-semibold text-fg hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <FormError message={sp.error ? OAUTH_ERRORS[sp.error] : null} />
      <GoogleButton next={next} enabled={!!(await getIntegrations()).googleClientId} />
      <LoginForm next={next} />
    </AuthShell>
  );
}
