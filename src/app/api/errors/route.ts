import { NextResponse } from "next/server";
import { z } from "zod";
import { recordError } from "@/server/monitoring/errors";
import { rateLimit } from "@/server/security/rate-limit";
import { ipFromHeaders } from "@/server/request";

const body = z.object({ message: z.string().max(1000), stack: z.string().max(4000).optional(), path: z.string().max(300).optional(), digest: z.string().max(64).optional() });

/** Browser error reports from the error pages. Same-origin, rate-limited, size-capped. Always 204. */
export async function POST(req: Request) {
  const none = new NextResponse(null, { status: 204 });
  try {
    const origin = req.headers.get("origin");
    if (!origin || new URL(origin).host !== new URL(req.url).host) return none;
    if (Number(req.headers.get("content-length") ?? 0) > 8192) return none;
    if (!(await rateLimit(`client-errors:${ipFromHeaders(req.headers)}`, 20, 600)).ok) return none;
    const p = body.safeParse(await req.json());
    if (p.success) await recordError({ source: "client", ...p.data });
  } catch {
    // ignore
  }
  return none;
}
