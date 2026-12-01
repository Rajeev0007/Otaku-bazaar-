import { clsx, type ClassValue } from "clsx";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** Public site URL. APP_URL wins; on Vercel it falls back to the production domain, then the deployment URL. */
export function siteOrigin(): string {
  const explicit = process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  const vercel = process.env.VERCEL_ENV === "production" ? process.env.VERCEL_PROJECT_PRODUCTION_URL : process.env.VERCEL_URL;
  if (vercel) return `https://${vercel}`;
  return "http://localhost:3000";
}

export function appUrl(path = "/"): string {
  const base = siteOrigin();
  return base + (path.startsWith("/") ? path : `/${path}`);
}

/**
 * Only allow same-site relative redirects ("/account"), never "//evil.com" or absolute URLs.
 * Browsers strip tabs/newlines and treat "\" like "/", so "/\t/evil.com" would become "//evil.com":
 * reject control characters and backslashes outright, then confirm the parsed URL stays on our origin.
 */
export function safeRedirectPath(next: string | null | undefined, fallback = "/account"): string {
  if (!next || next.length > 512 || !next.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  if (next.startsWith("//")) return fallback;
  try {
    const base = "https://internal.invalid";
    const u = new URL(next, base);
    if (u.origin !== base) return fallback;
    return u.pathname + u.search + u.hash;
  } catch {
    return fallback;
  }
}

/** Accepts a same-site path ("/shop") or an https:// URL. Used for admin-entered links (logo, banners, socials). */
export function isSafeLink(v: string): boolean {
  if (v.startsWith("/")) return safeRedirectPath(v, "") !== "";
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !!u.hostname;
  } catch {
    return false;
  }
}

export function pluralize(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
}

export function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
}
