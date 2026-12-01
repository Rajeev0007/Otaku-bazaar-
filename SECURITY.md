# Security

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security problems.
Email **[security contact email]** with a description, steps to reproduce, and the affected URL.
We acknowledge reports within 72 hours and aim to fix critical issues within 7 days. Please give us reasonable time to fix an issue before disclosing it publicly. We won't take legal action against good-faith research that avoids privacy violations, data destruction and service disruption.

## How the application protects data

| Area | Control | Where |
|---|---|---|
| Passwords | scrypt (N=2¹⁵, r=8, p=1) with a per-user random salt; plain-text passwords are never stored or logged | `src/server/security/crypto.ts` |
| Sessions | 256-bit random tokens in `__Host-` prefixed, `HttpOnly`, `Secure`, `SameSite=Lax` cookies; only the SHA-256 hash is stored; 30-day expiry for customers, 7 days (24 h idle) for staff; the old session is revoked on every new sign-in, password change or reset | `src/server/auth/` |
| Two-step sign-in | Optional for everyone, can be required for all staff (Store settings → Admin security). RFC 6238 authenticator codes, encrypted secret, codes can't be replayed, 10 single-use recovery codes, applies to password, Google and password-reset sign-ins. Super Admins can reset it for staff who lose their phone | `auth/two-step.ts`, `security/totp.ts` |
| Brute force | Rate limits in Postgres (work on serverless). After 5 wrong passwords an IP is paused for that account for 15 minutes; it is per account *and* IP so strangers can't lock the owner out. Setup codes, coupon/gift-card checks, account deletion and two-step codes are limited too | `security/rate-limit.ts`, `auth/service.ts` |
| Account enumeration | Login gives one message for unknown emails, Google-only accounts and wrong passwords; password reset never reveals whether an email exists | `auth/service.ts` |
| Email and reset links | Single-use, hashed, time-limited tokens (24 h verify, 1 h reset) | `auth/service.ts` |
| OAuth | Google authorization-code flow with PKCE and a signed `state` cookie; auto-linking only when Google has verified the email. Linking to an account whose email was never verified wipes its password and sessions (stops account pre-registration hijacks) | `app/api/auth/google/` |
| Authorization | Role-based access control with 20 permissions and 6 default roles; every admin page and server action checks permissions on the server; role changes sign the user out. Only a Super Admin can grant, change or remove Super Admin, the last Super Admin can't be removed, and staff accounts must have a verified email | `auth/permissions.ts`, `auth/session.ts` |
| CSRF | Next.js server actions verify the `Origin` header; the upload route checks same-origin explicitly; cookies are `SameSite=Lax` | `server/request.ts` |
| Input validation | Every server action and API validates input with zod; nothing from the client is trusted | `src/lib/validation.ts`, actions |
| Prices and totals | Always computed from the database on the server, never taken from the browser | `server/cart/service.ts` |
| SQL injection | Prisma's parameterised queries; raw SQL uses tagged templates only (parameterised) | throughout |
| XSS | React escaping; admin-edited Markdown is rendered to React elements, never raw HTML, and blocks `javascript:` links; JSON-LD is escaped | `lib/markdown.tsx`, `lib/seo.tsx` |
| Security headers | Content-Security-Policy with a fresh nonce per request and `strict-dynamic` (no `unsafe-inline` scripts), HSTS (production), X-Frame-Options DENY, nosniff, strict Referrer-Policy and Permissions-Policy, `noindex` on private areas | `src/middleware.ts`, `next.config.ts` |
| Uploads | Staff-only; type detected from file bytes (JPEG/PNG/WebP/AVIF only, SVG rejected); 4 MB limit; random filenames; rate limited | `server/storage.ts` |
| Open redirects | `?next=` only accepts same-site relative paths (control characters and backslashes rejected). Admin-entered links (logo, announcements, socials) must be a site path or `https://` | `lib/utils.ts`, `server/settings.ts` |
| Inventory integrity | Atomic stock updates that can't oversell; every change is written to a ledger | `server/inventory/service.ts` |
| Audit trail | Admin changes are logged with actor, action and data | `server/audit.ts` |
| Secrets | No secrets in the code or sent to the browser. Integration keys entered in the admin are AES-GCM encrypted; set `AUTH_SECRET` in Vercel so the encryption key isn't stored in the database | `server/secrets.ts` |
| Payments | Card data never touches our servers (Razorpay hosted checkout). Checkout and webhook signatures verified with constant-time compare; webhook amount and currency must match the order; idempotent confirmation; row locks so cancel and payment can't interleave; a payment for a cancelled order is refunded automatically instead of reviving it; refunds can't exceed what was paid; coupon limits count unpaid orders; unpaid orders per email are capped | `server/orders/service.ts`, `api/webhooks/` |
| Dependencies | Patched versions of Next.js, React, zod and all transitive packages (`npm audit`: 0 vulnerabilities at release). CI fails on high/critical advisories and runs weekly; Dependabot opens update PRs | `package.json`, `.github/` |

Automated tests cover hashing, signed cookies, RBAC, upload sniffing, XSS escaping, lockout, rate limits, single-use tokens and oversell protection (`tests/`).

## Operator checklist (do these before launch)

- [ ] Turn on **two-factor authentication** for GitHub, Vercel, Neon, Resend, Google Cloud and your domain registrar.
- [ ] Set a unique, random `AUTH_SECRET` of 32+ characters in Vercel **before** entering API keys in the admin, and never change it (it encrypts saved Razorpay/Resend/Google/Shiprocket keys; changing it means re-entering them).
- [ ] Give each staff member their own account with the **least-privileged role** they need. Never share the owner login.
- [ ] Keep the GitHub repository **private**.
- [ ] Turn on **two-step sign-in** for your own account (My account → Sign-in & security), then tick **Require two-step sign-in for all staff** in Store settings → Admin security.
- [ ] Optional: set `CRON_SECRET` in Vercel so only Vercel can trigger the daily maintenance job.
- [ ] Never set `SEED_DEMO_ACCOUNTS` on a hosted environment.
- [ ] Give previews their own database branch, or no database, so previews can't change production data.
- [ ] Turn on GitHub **Dependabot alerts** (Settings → Code security) and merge security updates promptly.
- [ ] Check backups: confirm you can restore a Neon branch, and keep monthly exports of orders for your records.
- [ ] Review **Admin → Audit log** regularly, and remove staff access as soon as someone leaves.
- [ ] If a personal data breach happens, follow your incident plan: contain it, assess it, and notify affected users and the authorities as required by the DPDP Act / CERT-In directions (CERT-In requires reporting certain incidents within 6 hours).

## Supported versions

Only the latest deployment of the `main` branch receives security fixes.
