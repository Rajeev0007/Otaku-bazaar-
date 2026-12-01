// Next.js calls onRequestError for every uncaught server error (pages, server actions, route handlers).
export async function register() {}

export async function onRequestError(err: unknown, request: { path: string; method: string }, context: { routePath?: string; routeType?: string }) {
  // Written as `if (=== "nodejs") { import }` so the edge build drops the Node-only code.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const e = err as Error & { digest?: string };
    // Redirects/notFound are control flow, not errors.
    if (typeof e?.digest === "string" && /^NEXT_(REDIRECT|NOT_FOUND|HTTP_ERROR_FALLBACK)/.test(e.digest)) return;
    const { recordError } = await import("@/server/monitoring/errors");
    await recordError({ source: "server", message: `${e?.name ?? "Error"}: ${e?.message ?? String(err)}`, stack: e?.stack, path: context.routePath ?? request.path, digest: e?.digest });
  }
}
