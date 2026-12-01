import { NextResponse } from "next/server";
import { findOrderForViewer } from "@/server/orders/service";
import { orderAccessCookie } from "@/server/orders/access";
import { sign } from "@/server/security/crypto";
import { getAuthSecret } from "@/server/secrets";
import { appUrl } from "@/lib/utils";

/**
 * Link from the order email: checks the secret token, saves access in a cookie, then redirects to the
 * clean order URL so the token doesn't stay in the address bar, history or analytics.
 */
export async function GET(req: Request, ctx: { params: Promise<{ number: string }> }) {
  const { number } = await ctx.params;
  const url = new URL(req.url);
  const token = url.searchParams.get("t")?.slice(0, 200) ?? "";
  const order = token ? await findOrderForViewer(number, { userId: null, isStaff: false, token }) : null;
  const keep = new URLSearchParams();
  for (const k of ["placed", "unpaid", "verify"]) if (url.searchParams.get(k)) keep.set(k, "1");
  const res = NextResponse.redirect(appUrl(order ? `/order/${number}${keep.size ? `?${keep}` : ""}` : `/track?order=${encodeURIComponent(number.slice(0, 20))}`), 303);
  if (order) {
    const c = orderAccessCookie(number);
    res.cookies.set(c.name, sign(number, await getAuthSecret()), c.options);
  }
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
