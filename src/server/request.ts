import { headers } from "next/headers";

/**
 * Client IP for rate limits. Vercel sets `x-vercel-forwarded-for` / `x-real-ip` itself (clients can't spoof
 * them on Vercel); `x-forwarded-for` is only a fallback for local development and other hosts.
 */
export function ipFromHeaders(h: Headers): string {
  const v = h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  return v.slice(0, 64);
}

export async function clientIp(): Promise<string> {
  return ipFromHeaders(await headers());
}

export async function userAgent(): Promise<string> {
  return ((await headers()).get("user-agent") ?? "").slice(0, 300);
}

/** Rejects cross-site requests to mutating route handlers (server actions get this check from Next.js). */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) throw new Response("Forbidden", { status: 403 });
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new Response("Forbidden", { status: 403 });
  }
  if (originHost !== host) throw new Response("Forbidden", { status: 403 });
}
