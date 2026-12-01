"use client";

import { useEffect } from "react";

// A tab opened before a new deploy has old code: its forms (sign-in, add to cart) point at server actions that
// no longer exist, and its old page chunks are gone. A full reload loads the new version and fixes it.
const STALE_BUILD = /Failed to find Server Action|was not found on the server|UnrecognizedActionError|ChunkLoadError|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module|Importing a module script failed/i;
const RELOAD_KEY = "ob-error-reload";

export default function ErrorPage({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
    // Stale tab after a deploy: reload once automatically (the guard stops a reload loop).
    if (STALE_BUILD.test(`${error.name} ${error.message}`)) {
      try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
        if (Date.now() - last > 30_000) {
          sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
          location.reload();
          return;
        }
      } catch {
        // storage blocked: fall through to the manual button
      }
    }
    // Server errors are already recorded on the server (they only reach here with a digest).
    if (!error.digest) {
      void fetch("/api/errors", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: `${error.name}: ${error.message}`.slice(0, 1000), stack: error.stack?.slice(0, 4000), path: location.pathname }) }).catch(() => undefined);
    }
  }, [error]);
  return (
    <main className="grid min-h-[70dvh] place-items-center px-6 text-center">
      <div>
        <h1 className="text-2xl font-semibold">Something went wrong</h1>
        <p className="mt-2 text-muted">Please try again. If it keeps happening, contact support{error.digest ? ` with reference ${error.digest}` : ""}.</p>
        {/* A full reload asks the server again. React's reset() only re-renders in the browser, so after a
            server error it showed this page again even once the problem was fixed. */}
        <button onClick={() => location.reload()} className="mt-8 inline-flex h-11 items-center rounded-[var(--radius-btn)] bg-accent px-5 text-sm font-semibold text-accent-fg">
          Try again
        </button>
      </div>
    </main>
  );
}
