"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, FormError, Input, Select } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { saveNavigationAction } from "@/app/admin/actions";
import { cn } from "@/lib/utils";

type Link = { label: string; href: string; highlight?: boolean };
type Column = { title: string; auto: "none" | "categories" | "anime"; links: Link[] };
export type NavigationState = { shopMenu: boolean; animeMenu: boolean; header: Link[]; footer: Column[] };

const box = "space-y-4 rounded-2xl border border-line bg-surface p-5";

function move<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

/** Rows of label + link with move/remove controls. */
function LinkRows({ links, onChange, highlight, max, idPrefix }: { links: Link[]; onChange: (l: Link[]) => void; highlight?: boolean; max: number; idPrefix: string }) {
  const update = (i: number, patch: Partial<Link>) => onChange(links.map((l, n) => (n === i ? { ...l, ...patch } : l)));
  return (
    <div className="space-y-2">
      {links.map((l, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-2 sm:flex-nowrap">
          <div className="flex shrink-0 flex-col">
            <button type="button" onClick={() => onChange(move(links, i, -1))} disabled={i === 0} className="text-muted hover:text-fg disabled:opacity-30" aria-label={`Move ${l.label || "link"} up`}>
              <Icon name="chevron-up" size={16} />
            </button>
            <button type="button" onClick={() => onChange(move(links, i, 1))} disabled={i === links.length - 1} className="text-muted hover:text-fg disabled:opacity-30" aria-label={`Move ${l.label || "link"} down`}>
              <Icon name="chevron-down" size={16} />
            </button>
          </div>
          <Input value={l.label} onChange={(e) => update(i, { label: e.target.value })} placeholder="Label" aria-label="Label" className="min-w-0 flex-1 basis-32" maxLength={40} />
          <Input value={l.href} onChange={(e) => update(i, { href: e.target.value })} placeholder="/c/clothing or https://…" aria-label="Link" list="menu-targets" className="min-w-0 flex-[2] basis-48" />
          {highlight && <Checkbox label="Accent" checked={!!l.highlight} onChange={(e) => update(i, { highlight: e.target.checked })} className="shrink-0" />}
          <button type="button" onClick={() => onChange(links.filter((_, n) => n !== i))} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger" aria-label={`Remove ${l.label || "link"}`}>
            <Icon name="x" size={16} />
          </button>
        </div>
      ))}
      {links.length < max && (
        <button type="button" id={`${idPrefix}-add`} onClick={() => onChange([...links, { label: "", href: "", ...(highlight ? { highlight: false } : {}) }])} className="text-sm font-medium text-accent hover:underline">
          + Add link
        </button>
      )}
    </div>
  );
}

export function MenuEditor({ initial, targets }: { initial: NavigationState; targets: { href: string; label: string }[] }) {
  const [nav, setNav] = useState<NavigationState>(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();

  const setColumn = (i: number, patch: Partial<Column>) => setNav((n) => ({ ...n, footer: n.footer.map((c, k) => (k === i ? { ...c, ...patch } : c)) }));

  function save() {
    setError(null);
    // Drop completely empty rows so a stray "+ Add link" doesn't block saving.
    const clean = (l: Link[]) => l.filter((x) => x.label.trim() || x.href.trim()).map((x) => ({ ...x, label: x.label.trim(), href: x.href.trim() }));
    const payload = { ...nav, header: clean(nav.header), footer: nav.footer.filter((c) => c.title.trim()).map((c) => ({ ...c, title: c.title.trim(), links: clean(c.links).map(({ label, href }) => ({ label, href })) })) };
    start(async () => {
      const r = await saveNavigationAction(payload);
      if (!r.ok) return setError(r.error);
      setNav(payload);
      toast({ title: "Menus saved" });
      router.refresh();
    });
  }

  return (
    <div className="grid max-w-5xl gap-6">
      <datalist id="menu-targets">
        {targets.map((t) => (
          <option key={t.href} value={t.href}>{t.label}</option>
        ))}
      </datalist>
      <FormError message={error} />

      <section className={box}>
        <div>
          <h2 className="font-semibold">Header menu</h2>
          <p className="mt-1 text-xs text-muted">Shown across the top on computers and at the top of the phone menu. Start typing in a link box to pick a category, anime, page or blog.</p>
        </div>
        <div className="flex flex-wrap gap-x-8 gap-y-2">
          <Checkbox label="“Shop” dropdown (your categories)" checked={nav.shopMenu} onChange={(e) => setNav((n) => ({ ...n, shopMenu: e.target.checked }))} />
          <Checkbox label="“Anime” dropdown (your anime series)" checked={nav.animeMenu} onChange={(e) => setNav((n) => ({ ...n, animeMenu: e.target.checked }))} />
        </div>
        <LinkRows links={nav.header} onChange={(header) => setNav((n) => ({ ...n, header }))} highlight max={12} idPrefix="header" />
      </section>

      <section className={box}>
        <div>
          <h2 className="font-semibold">Footer columns</h2>
          <p className="mt-1 text-xs text-muted">Up to 5 columns. A column can list your categories or anime series automatically, then your own links.</p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {nav.footer.map((c, i) => (
            <div key={i} className="space-y-3 rounded-xl border border-line p-3">
              <div className="flex items-center gap-2">
                <Input value={c.title} onChange={(e) => setColumn(i, { title: e.target.value })} placeholder="Column title" aria-label="Column title" className="font-semibold" maxLength={40} />
                <button type="button" onClick={() => setNav((n) => ({ ...n, footer: move(n.footer, i, -1) }))} disabled={i === 0} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="Move column left">
                  <Icon name="chevron-left" size={16} />
                </button>
                <button type="button" onClick={() => setNav((n) => ({ ...n, footer: move(n.footer, i, 1) }))} disabled={i === nav.footer.length - 1} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="Move column right">
                  <Icon name="chevron-right" size={16} />
                </button>
                <button type="button" onClick={() => setNav((n) => ({ ...n, footer: n.footer.filter((_, k) => k !== i) }))} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger" aria-label={`Remove column ${c.title}`}>
                  <Icon name="x" size={16} />
                </button>
              </div>
              <Select value={c.auto} onChange={(e) => setColumn(i, { auto: e.target.value as Column["auto"] })} aria-label="Automatic links">
                <option value="none">Only my links</option>
                <option value="categories">List my categories first</option>
                <option value="anime">List my anime series first</option>
              </Select>
              <LinkRows links={c.links} onChange={(links) => setColumn(i, { links })} max={15} idPrefix={`col${i}`} />
            </div>
          ))}
        </div>
        {nav.footer.length < 5 && (
          <button type="button" onClick={() => setNav((n) => ({ ...n, footer: [...n.footer, { title: "New column", auto: "none", links: [] }] }))} className={cn("rounded-xl border border-dashed border-line px-4 py-2 text-sm font-medium hover:border-line-strong")}>
            + Add column
          </button>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={save} loading={pending}>Save menus</Button>
        <a href="/" target="_blank" rel="noopener" className="text-sm font-medium text-accent hover:underline">View store ↗</a>
      </div>
    </div>
  );
}
