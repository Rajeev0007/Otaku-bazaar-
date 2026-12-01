import { NextResponse, type NextRequest } from "next/server";
import { configProblems } from "@/lib/env";

const isProd = process.env.NODE_ENV === "production";
const mediaHost = process.env.MEDIA_PUBLIC_HOST;

/**
 * Content Security Policy with a fresh nonce per request. Only scripts carrying the nonce (Next.js's own,
 * our two theme scripts, analytics after consent) and scripts they load ('strict-dynamic': Razorpay
 * checkout, gtag, Pixel) can run, so injected HTML can't execute script.
 */
function csp(nonce: string) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isProd ? "" : " 'unsafe-eval'"} https://checkout.razorpay.com https://www.googletagmanager.com https://connect.facebook.net`,
    "frame-src https://api.razorpay.com https://checkout.razorpay.com",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${mediaHost ? ` https://${mediaHost}` : ""} https://*.public.blob.vercel-storage.com https://lh3.googleusercontent.com https://*.razorpay.com https://www.google-analytics.com https://www.googletagmanager.com https://www.facebook.com`,
    `media-src 'self'${mediaHost ? ` https://${mediaHost}` : ""} https://*.public.blob.vercel-storage.com`,
    "font-src 'self' data:",
    "connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://www.facebook.com https://connect.facebook.net",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com https://api.razorpay.com",
    "object-src 'none'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    ...(isProd ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

export function middleware(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const policy = csp(nonce);
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", policy); // Next.js reads the nonce from here for its own scripts

  // If required settings are missing, show the setup page instead of crashing on every request.
  let res: NextResponse;
  if (req.nextUrl.pathname !== "/setup" && configProblems().length > 0) {
    const url = req.nextUrl.clone();
    url.pathname = "/setup";
    url.search = "";
    res = NextResponse.rewrite(url, { request: { headers } });
  } else {
    res = NextResponse.next({ request: { headers } });
  }
  res.headers.set("Content-Security-Policy", policy);
  return res;
}

export const config = {
  // Pages only: skip static assets, images, Next internals, webhooks and the health check.
  matcher: [
    {
      source: "/((?!_next/static|_next/image|api/|media/|demo-art/|favicon|apple-touch-icon|img/|uploads/|robots.txt|sitemap.xml).*)",
      missing: [{ type: "header", key: "next-router-prefetch" }],
    },
  ],
};
