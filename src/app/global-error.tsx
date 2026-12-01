"use client";

import { useEffect } from "react";

// Last-resort error page (when even the root layout fails). Must render its own <html>.
export default function GlobalError({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (!error.digest) {
      void fetch("/api/errors", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: `${error.name}: ${error.message}`.slice(0, 1000), stack: error.stack?.slice(0, 4000), path: location.pathname }) }).catch(() => undefined);
    }
  }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#09090c", color: "#f3f3f6", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0, textAlign: "center" }}>
        <div>
          <h1 style={{ fontSize: 24 }}>Something went wrong</h1>
          <p style={{ color: "#9b9ba8" }}>Please try again{error.digest ? ` (reference ${error.digest})` : ""}.</p>
          <button onClick={() => location.reload()} style={{ marginTop: 24, height: 44, padding: "0 20px", borderRadius: 999, border: 0, background: "#f0506e", color: "#fff", fontWeight: 600 }}>Try again</button>
        </div>
      </body>
    </html>
  );
}
