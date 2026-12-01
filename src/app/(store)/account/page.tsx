import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { Breadcrumbs } from "@/components/ui/misc";
import { Icon, type IconName } from "@/components/ui/icon";
import { ChangePasswordForm, LogoutButton, ProfileForm, ResendVerification, SignOutOthers } from "@/components/account/account-forms";
import { FormSuccess } from "@/components/ui/field";
import { RecentlyViewed } from "@/components/store/recently-viewed";
import { DeleteAccount, GiftCardBalance, PrivacyLinks } from "@/components/account/account-extras";
import { pointsBalance } from "@/server/rewards/service";
import { getStoreSettings } from "@/server/settings";
import { formatMoney } from "@/lib/money";

export const metadata: Metadata = { title: "My account", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ welcome?: string; reset?: string }> }) {
  const user = await requireUser("/account");
  const sp = await searchParams;
  const [wishlistCount, sessions, hasPassword, recent] = await Promise.all([
    db.wishlistItem.count({ where: { wishlist: { userId: user.id } } }),
    db.session.findMany({ where: { userId: user.id, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: "desc" }, select: { id: true, userAgent: true, lastSeenAt: true, ip: true } }),
    db.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } }).then((u) => !!u?.passwordHash),
    db.recentlyViewed.count({ where: { userId: user.id } }),
  ]);
  const [points, pointHistory, settings] = await Promise.all([pointsBalance(user.id), db.loyaltyTransaction.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10 }), getStoreSettings()]);
  const orderCount = await db.order.count({ where: { userId: user.id, status: { not: "PENDING_PAYMENT" } } });

  return (
    <div className="container-page pb-16 pt-6">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "My account" }]} />
      <div className="mb-8 mt-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-2">My account</p>
          <h1 className="text-3xl font-semibold sm:text-4xl">Hi, {user.name?.split(" ")[0] ?? "there"}</h1>
          <p className="mt-1 text-sm text-muted">{user.email}</p>
        </div>
        <div className="flex gap-2">
          {user.isStaff && (
            <Link prefetch={false} href="/admin" className="flex h-10 items-center gap-2 rounded-full border border-line px-4 text-sm font-medium hover:bg-surface-2">
              <Icon name="settings" size={16} /> Admin
            </Link>
          )}
          <LogoutButton />
        </div>
      </div>

      <div className="space-y-4">
        {sp.welcome && <FormSuccess message="Welcome to The Otaku Bazaar! Your account is ready." />}
        {sp.reset && <FormSuccess message="Your password has been changed and you're signed in." />}
        {!user.emailVerifiedAt && <ResendVerification email={user.email} />}
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Tile href="/wishlist" icon="heart" title="Wishlist" body={`${wishlistCount} saved item${wishlistCount === 1 ? "" : "s"}`} />
        <Tile href="/cart" icon="bag" title="Cart" body="Review saved items" />
        <Tile href="/account/orders" icon="package" title="Orders" body={`${orderCount} order${orderCount === 1 ? "" : "s"}`} />
        <Tile href="/account/support" icon="mail" title="Help & support" body="Your messages with us" />
        <Tile href="/account/security" icon="shield" title="Sign-in & security" body={user.twoStep ? "Two-step sign-in is on" : "Turn on two-step sign-in"} />
      </div>

      <div className="mt-10 grid gap-6 lg:grid-cols-2">
        <section className="rounded-[var(--radius-card)] border border-line bg-surface p-6">
          <h2 className="text-lg font-semibold">Profile</h2>
          <p className="mb-5 mt-1 text-sm text-muted">Used for order updates and delivery.</p>
          <ProfileForm name={user.name ?? ""} phone={user.phone ?? ""} marketingOptIn={user.marketingOptIn} />
        </section>
        <section className="rounded-[var(--radius-card)] border border-line bg-surface p-6">
          <h2 className="text-lg font-semibold">{hasPassword ? "Change password" : "Set a password"}</h2>
          <p className="mb-5 mt-1 text-sm text-muted">{hasPassword ? "Changing your password signs out your other devices." : "You sign in with Google. Use “Forgot password” on the sign-in page to add a password."}</p>
          {hasPassword ? <ChangePasswordForm /> : <Link prefetch={false} href="/forgot-password" className="text-sm font-semibold text-accent hover:underline">Set a password by email</Link>}
        </section>
        {settings.loyalty.enabled && (
          <section className="rounded-[var(--radius-card)] border border-line bg-surface p-6">
            <h2 className="text-lg font-semibold">Reward points</h2>
            <p className="mt-1 text-3xl font-semibold">{points} <span className="text-sm font-normal text-muted">points · worth {formatMoney(points * settings.loyalty.pointValue, "INR")}</span></p>
            <p className="mt-1 text-xs text-muted">Earn {settings.loyalty.pointsPer100} points per ₹100 on delivered orders. Use them at checkout (from {settings.loyalty.minRedeem} points, up to {settings.loyalty.maxRedeemPercent}% of an order).</p>
            {pointHistory.length > 0 && (
              <ul className="mt-4 divide-y divide-line text-sm">
                {pointHistory.map((p) => (
                  <li key={p.id} className="flex justify-between py-2">
                    <span className="text-muted">{({ PURCHASE: "Order delivered", REDEEM: "Used on order", REDEEM_REFUND: "Returned (order cancelled)", SIGNUP_BONUS: "Welcome bonus", ADJUSTMENT: "Adjustment" } as Record<string, string>)[p.reason] ?? p.reason} · {p.createdAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</span>
                    <span className={p.points > 0 ? "font-medium text-success" : "font-medium"}>{p.points > 0 ? "+" : ""}{p.points}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        <section className="rounded-[var(--radius-card)] border border-line bg-surface p-6">
          <h2 className="text-lg font-semibold">Gift card balance</h2>
          <p className="mb-4 mt-1 text-sm text-muted">Check how much is left on a gift card. Use it at checkout.</p>
          <GiftCardBalance />
        </section>
        <section className="rounded-[var(--radius-card)] border border-line bg-surface p-6 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Active sessions</h2>
              <p className="mt-1 text-sm text-muted">Devices currently signed in to your account.</p>
            </div>
            {sessions.length > 1 && <SignOutOthers />}
          </div>
          <ul className="mt-4 divide-y divide-line text-sm">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-4 py-3">
                <span className="min-w-0 truncate">{describeAgent(s.userAgent)}</span>
                <span className="shrink-0 text-xs text-muted">
                  {s.id === user.sessionId ? <span className="font-semibold text-success">This device</span> : `Active ${s.lastSeenAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <section className="mt-6 rounded-[var(--radius-card)] border border-line bg-surface p-6">
        <h2 className="text-lg font-semibold">Your data & privacy</h2>
        <p className="mb-4 mt-1 text-sm text-muted">Download a copy of everything we hold about you, or delete your account. See our <a href="/pages/privacy-policy" className="underline">Privacy Policy</a>.</p>
        <div className="flex flex-wrap items-center gap-4">
          <PrivacyLinks />
          <DeleteAccount hasPassword={hasPassword} />
        </div>
      </section>
      <div id="recent" className="-mx-4 scroll-mt-24 sm:-mx-6 xl:-mx-10">
        <RecentlyViewed title="Recently viewed" />
      </div>
    </div>
  );
}

function describeAgent(ua: string | null) {
  if (!ua) return "Unknown device";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${browser} on ${os}`;
}

function Tile({ href, icon, title, body }: { href?: string; icon: IconName; title: string; body: string }) {
  const inner = (
    <>
      <div className="grid h-11 w-11 place-items-center rounded-2xl bg-accent-soft text-accent">
        <Icon name={icon} size={20} />
      </div>
      <div>
        <p className="font-semibold">{title}</p>
        <p className="text-xs text-muted">{body}</p>
      </div>
    </>
  );
  return href ? (
    <Link prefetch={false} href={href} className="flex items-center gap-4 rounded-[var(--radius-card)] border border-line bg-surface p-5 transition hover:border-line-strong">
      {inner}
    </Link>
  ) : (
    <div className="flex items-center gap-4 rounded-[var(--radius-card)] border border-dashed border-line p-5 opacity-80">{inner}</div>
  );
}
