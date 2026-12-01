import { requireStaff } from "@/server/auth/session";
import { db } from "@/server/db";
import { Card, PageHeader } from "@/components/admin/ui";

export default async function BackupPage() {
  await requireStaff("settings.write", "/admin/backup");
  const last = await db.auditLog.findFirst({ where: { action: "backup.download" }, orderBy: { createdAt: "desc" }, include: { actor: { select: { name: true, email: true } } } });
  const days = last ? Math.floor((Date.now() - last.createdAt.getTime()) / 86_400_000) : null;
  return (
    <>
      <PageHeader title="Backup" description="Two layers: Neon keeps automatic history you can restore, and you keep your own copy." />
      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="1. Download a copy (do this monthly)" description="One JSON file with products, stock, orders, customers, coupons, gift cards, reviews, pages, blog and settings.">
          <p className={`mb-4 text-sm ${days === null || days > 30 ? "text-warning" : "text-muted"}`}>
            {last ? `Last downloaded ${last.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} by ${last.actor?.name ?? last.actor?.email ?? "staff"}${days !== null && days > 30 ? ` (${days} days ago)` : ""}.` : "No backup downloaded yet."}
          </p>
          <a href="/api/admin/backup" className="inline-flex h-11 items-center rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg">Download backup</a>
          <p className="mt-4 text-xs text-muted">Not included, on purpose: passwords, two-step secrets, sessions and saved API keys (re-enter keys in Integrations after a restore). Image files aren&apos;t in the file; keep your original photos.</p>
          <p className="mt-2 text-xs text-muted">The file contains customers&apos; personal data. Store it somewhere private (an encrypted drive or a private cloud folder), never email it, and delete old copies you no longer need.</p>
        </Card>
        <Card title="2. Neon restore (if something goes wrong)">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-muted">
            <li>Open <a href="https://console.neon.tech" className="text-accent underline" target="_blank" rel="noopener noreferrer">console.neon.tech</a> → your project → <b>Backup &amp; restore</b> (or <b>Branches</b>).</li>
            <li>Check the <b>history retention</b> window (Settings → Storage). The free plan keeps a short window; paid plans keep longer.</li>
            <li>To test a restore safely: create a <b>branch from a past time</b>, open its SQL editor and run <code>SELECT count(*) FROM &quot;Order&quot;;</code>. If it answers, your backups work.</li>
            <li>To restore production: restore the main branch to the chosen time (or point Vercel&apos;s <code>DATABASE_URL</code> at the restored branch), then redeploy.</li>
          </ol>
          <p className="mt-4 text-xs text-muted">Practise step 3 once before launch, and again every few months.</p>
        </Card>
      </div>
    </>
  );
}
