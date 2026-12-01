// Built-in error monitoring: errors from the live site are grouped (same error = one row with a count),
// shown in Admin → Site errors, and Super Admins are emailed when a new or returning error appears.
import { createHash } from "node:crypto";
import { db } from "@/server/db";
import { rateLimit } from "@/server/security/rate-limit";

export type ErrorReport = { source: "server" | "client"; message: string; stack?: string | null; path?: string | null; digest?: string | null };

/** Removes things that look like personal data or secrets before storing. */
export function scrub(s: string) {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/(\b(?:t|token|code|key|secret|password|signature)=)[^&\s"']+/gi, "$1[redacted]")
    .replace(/\b(?:rzp|pay|order|rfnd)_[A-Za-z0-9]{6,}\b/g, "[id]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[token]");
}

function fingerprint(r: ErrorReport) {
  // Ignore numbers/ids so "Order OB2612-AB12C not found" groups with its siblings.
  const msg = scrub(r.message).replace(/\b[0-9a-f]{8,}\b/gi, "#").replace(/\d+/g, "#").slice(0, 300);
  const frame = scrub(r.stack ?? "").split("\n").find((l) => /at |@/.test(l))?.replace(/:\d+:\d+/g, "").trim() ?? "";
  return createHash("sha256").update(`${r.source}|${msg}|${frame}`).digest("hex").slice(0, 40);
}

export async function recordError(r: ErrorReport) {
  try {
    // Never let an error storm flood the database.
    if (!(await rateLimit(`errors:${r.source}`, 300, 60)).ok) return;
    const fp = fingerprint(r);
    const data = {
      message: scrub(r.message).slice(0, 1000),
      stack: r.stack ? scrub(r.stack).slice(0, 4000) : null,
      path: r.path ? scrub(r.path.split("?")[0]!).slice(0, 300) : null,
      digest: r.digest?.slice(0, 64) ?? null,
    };
    const before = await db.errorLog.findUnique({ where: { fingerprint: fp }, select: { resolvedAt: true, alertedAt: true } });
    const row = await db.errorLog.upsert({
      where: { fingerprint: fp },
      create: { fingerprint: fp, source: r.source, ...data },
      update: { ...data, count: { increment: 1 }, lastSeenAt: new Date(), resolvedAt: null },
    });
    const isNewOrBack = !before || !!before.resolvedAt;
    const quiet = before?.alertedAt && Date.now() - before.alertedAt.getTime() < 6 * 3_600_000;
    if (isNewOrBack && !quiet) {
      const claimed = await db.errorLog.updateMany({ where: { id: row.id, OR: [{ alertedAt: null }, { alertedAt: { lt: new Date(Date.now() - 6 * 3_600_000) } }] }, data: { alertedAt: new Date() } });
      if (claimed.count) await alertOwners(row.message, row.path, r.source, !before);
    }
  } catch (err) {
    console.error("[monitoring] could not record error", err);
  }
}

async function alertOwners(message: string, path: string | null, source: string, isNew: boolean) {
  // At most 10 alert emails an hour, whatever happens.
  if (!(await rateLimit("errors:alert-email", 10, 3600)).ok) return;
  const { sendEmail, emailLayout, esc, button } = await import("@/server/email");
  const { appUrl } = await import("@/lib/utils");
  const admins = await db.user.findMany({ where: { status: "ACTIVE", roles: { some: { role: { key: "super_admin" } } } }, select: { id: true, email: true }, take: 5 });
  for (const a of admins) {
    await sendEmail({
      to: a.email,
      userId: a.id,
      template: "admin.error_alert",
      subject: `${isNew ? "New" : "Returning"} error on your store`,
      text: `${source} error${path ? ` on ${path}` : ""}: ${message}\n\nDetails: ${appUrl("/admin/errors")}`,
      html: emailLayout(`${isNew ? "New" : "Returning"} error on your store`, `<p><b>${esc(source)}</b>${path ? ` on <code>${esc(path)}</code>` : ""}</p><pre style="white-space:pre-wrap;font-size:13px">${esc(message)}</pre>${button(appUrl("/admin/errors"), "Open Site errors")}`),
    }).catch(() => undefined);
  }
}
