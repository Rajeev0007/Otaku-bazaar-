"use client";

import { useRef, useState } from "react";
import type { LiveBackgroundConfig } from "@/components/store/live-background";
import { THEMES } from "@/lib/themes";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";

export type BackgroundState = LiveBackgroundConfig & { effects: boolean };

const isVideoUrl = (u: string) => /\.(mp4|webm|m4v)(\?|#|$)/i.test(u);

async function uploadBackground(file: File): Promise<{ url: string; type: string }> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch("/api/admin/upload?purpose=background", { method: "POST", body: fd });
  const json = await res.json().catch(() => ({ error: res.status === 413 ? "That file is too large. Use one under 4 MB, or paste a link to it instead." : "Upload failed" }));
  if (!res.ok) throw new Error(json.error ?? "Upload failed");
  return json.files[0];
}

/** "Live wallpaper" settings: the owner's own video/GIF/image behind the storefront. */
export function BackgroundEditor({ value, onChange }: { value: BackgroundState; onChange: (v: BackgroundState) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<"main" | "poster" | null>(null);
  const mainRef = useRef<HTMLInputElement>(null);
  const posterRef = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<BackgroundState>) => onChange({ ...value, ...patch });

  async function pick(file: File | undefined, which: "main" | "poster") {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      toast({ tone: "error", title: "Files must be under 4 MB", description: "Compress the video (10–15 s loop, 720p, WebM or MP4), or upload it elsewhere and paste the https link." });
      return;
    }
    setBusy(which);
    try {
      const f = await uploadBackground(file);
      if (which === "main") set({ url: f.url, kind: f.type.startsWith("video/") ? "video" : "image", enabled: true });
      else set({ posterUrl: f.url });
      toast({ title: which === "main" ? "Background uploaded. Press Save settings to publish it." : "Still image uploaded." });
    } catch (e) {
      toast({ tone: "error", title: e instanceof Error ? e.message : "Upload failed" });
    } finally {
      setBusy(null);
      if (mainRef.current) mainRef.current.value = "";
      if (posterRef.current) posterRef.current.value = "";
    }
  }

  return (
    <div className="space-y-4 rounded-xl border border-line p-4">
      <div>
        <h3 className="text-sm font-semibold">Live wallpaper (your own background)</h3>
        <p className="mt-1 text-xs text-muted">
          A looping video, GIF or image behind the whole store. Only use artwork you made or are licensed to use commercially; official anime clips and fan wallpapers usually aren&apos;t, and can get your store taken down.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-[220px_1fr]">
        <div className="relative aspect-video overflow-hidden rounded-lg border border-line bg-surface-2">
          {value.url ? (
            value.kind === "video" ? (
              <video src={value.url} poster={value.posterUrl || undefined} autoPlay muted loop playsInline className="h-full w-full object-cover" style={{ filter: value.blur ? `blur(${value.blur}px)` : undefined }} />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={value.url} alt="" className="h-full w-full object-cover" style={{ filter: value.blur ? `blur(${value.blur}px)` : undefined }} />
            )
          ) : (
            <span className="grid h-full place-items-center px-3 text-center text-xs text-muted">No background yet</span>
          )}
          {value.url && <div className="absolute inset-0" style={{ background: `rgb(0 0 0 / ${value.dim / 100})` }} />}
          {value.url && <span className="absolute bottom-2 left-2 text-xs font-semibold text-white">Preview text</span>}
        </div>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <input ref={mainRef} type="file" accept="video/mp4,video/webm,image/gif,image/jpeg,image/png,image/webp,image/avif" className="hidden" onChange={(e) => pick(e.target.files?.[0], "main")} />
            <Button type="button" size="sm" loading={busy === "main"} onClick={() => mainRef.current?.click()}>{value.url ? "Replace video / image" : "Upload video / image"}</Button>
            <input ref={posterRef} type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="hidden" onChange={(e) => pick(e.target.files?.[0], "poster")} />
            <Button type="button" size="sm" variant="outline" loading={busy === "poster"} onClick={() => posterRef.current?.click()}>{value.posterUrl ? "Replace still image" : "Add still image"}</Button>
            {value.url && <Button type="button" size="sm" variant="ghost" onClick={() => set({ url: "", posterUrl: "", enabled: false })}>Remove</Button>}
          </div>
          <Field label="…or paste a link (https://) to an MP4/WebM video or image" htmlFor="bg-url" hint="For files over 4 MB: upload them to Vercel Blob, Cloudinary, etc. and paste the link.">
            <Input id="bg-url" value={value.url} placeholder="https://…/wallpaper.webm" onChange={(e) => set({ url: e.target.value.trim(), kind: isVideoUrl(e.target.value) ? "video" : "image" })} />
          </Field>
          <Checkbox label="Show this background on the store" checked={value.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={`Darken: ${value.dim}%`} htmlFor="bg-dim" hint="Keeps text readable">
          <input id="bg-dim" type="range" min={0} max={90} step={5} value={value.dim} onChange={(e) => set({ dim: Number(e.target.value) })} className="w-full accent-[var(--accent)]" />
        </Field>
        <Field label={`Blur: ${value.blur}px`} htmlFor="bg-blur">
          <input id="bg-blur" type="range" min={0} max={20} step={1} value={value.blur} onChange={(e) => set({ blur: Number(e.target.value) })} className="w-full accent-[var(--accent)]" />
        </Field>
        <Field label="On phones" htmlFor="bg-mobile" hint="Saves customers' mobile data">
          <Select id="bg-mobile" value={value.mobile} onChange={(e) => set({ mobile: e.target.value as BackgroundState["mobile"] })}>
            <option value="video">Play the video</option>
            <option value="poster">Show the still image</option>
            <option value="off">No background</option>
          </Select>
        </Field>
        <div className="pt-6">
          <Checkbox label="Keep theme effects on top (leaves, petals…)" checked={value.effects} onChange={(e) => set({ effects: e.target.checked })} />
        </div>
      </div>
      <fieldset>
        <legend className="mb-2 text-xs font-medium text-muted">Use with these themes (none ticked = all themes)</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {THEMES.map((t) => (
            <Checkbox key={t.id} label={t.name} checked={value.themes.includes(t.id)} onChange={(e) => set({ themes: e.target.checked ? [...value.themes, t.id] : value.themes.filter((x) => x !== t.id) })} />
          ))}
        </div>
      </fieldset>
      <p className="text-xs text-muted">Tips: 10–15 second seamless loop, 720p, no sound needed (it always plays muted), under 4 MB. Add a still image so phones on data saver and visitors who turn animations off still see your art. The video pauses when the tab is hidden.</p>
    </div>
  );
}
