import Link from "next/link";
import { requireStaff } from "@/server/auth/session";
import { db } from "@/server/db";
import { PageHeader, Table } from "@/components/admin/ui";
import { ActionButton } from "@/components/admin/simple-form";
import { resolveErrorAction } from "@/app/admin/actions";

const fmt = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

export default async function ErrorsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireStaff("settings.write", "/admin/errors");
  const resolved = (await searchParams).show === "resolved";
  const [rows, open] = await Promise.all([
    db.errorLog.findMany({ where: { resolvedAt: resolved ? { not: null } : null }, orderBy: { lastSeenAt: "desc" }, take: 100 }),
    db.errorLog.count({ where: { resolvedAt: null } }),
  ]);
  return (
    <>
      <PageHeader
        title="Site errors"
        description="Errors customers hit on the live store, grouped. Super Admins get an email when a new one appears (at most every 6 hours per error). Personal data is removed before saving."
        actions={
          <div className="flex gap-2 text-sm">
            <Link prefetch={false} href="/admin/errors" className={`rounded-full px-3 py-1.5 ${!resolved ? "bg-fg text-bg" : "border border-line text-muted"}`}>Open <span className="opacity-60">{open}</span></Link>
            <Link prefetch={false} href="/admin/errors?show=resolved" className={`rounded-full px-3 py-1.5 ${resolved ? "bg-fg text-bg" : "border border-line text-muted"}`}>Resolved</Link>
          </div>
        }
      />
      <Table head={["Error", "Where", "Times", "Last seen", ""]} empty={!rows.length && <p className="p-6 text-center text-sm text-muted">{resolved ? "Nothing resolved yet." : "No open errors. 🎉"}</p>}>
        {rows.map((e) => (
          <tr key={e.id} className="align-top">
            <td className="max-w-xl px-4 py-3">
              <details>
                <summary className="cursor-pointer text-sm font-medium">{e.message.split("\n")[0]}</summary>
                {e.stack && <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-surface-2 p-3 text-[11px] text-muted">{e.stack}</pre>}
                {e.digest && <p className="mt-1 text-xs text-subtle">Reference shown to the customer: {e.digest}</p>}
              </details>
            </td>
            <td className="px-4 py-3 text-xs"><span className="rounded-full bg-surface-3 px-2 py-0.5">{e.source}</span> <span className="font-mono text-muted">{e.path ?? "—"}</span></td>
            <td className="px-4 py-3 tabular-nums">{e.count}</td>
            <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">{fmt(e.lastSeenAt)}<span className="block text-subtle">first {fmt(e.firstSeenAt)}</span></td>
            <td className="px-4 py-3 text-right">
              <ActionButton action={resolveErrorAction.bind(null, e.id, !resolved)} className="text-xs font-semibold text-accent hover:underline">{resolved ? "Reopen" : "Mark fixed"}</ActionButton>
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}
