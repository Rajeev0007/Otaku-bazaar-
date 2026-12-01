"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { prepareImage } from "@/components/admin/image-resize";

/** Image URL field with an upload button (blog covers, in-post images). The URL goes in a named input. */
export function ImageField({ name, defaultValue, label = "Upload image", onUploaded }: { name?: string; defaultValue?: string | null; label?: string; onUploaded?: (url: string) => void }) {
  const [url, setUrl] = useState(defaultValue ?? "");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const toast = useToast();
  async function pick(file?: File) {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", await prepareImage(file));
      const res = await fetch("/api/admin/upload?purpose=content", { method: "POST", body: fd });
      const json = await res.json().catch(() => ({ error: "Upload failed" }));
      if (!res.ok) throw new Error(json.error ?? "Upload failed");
      const u = json.files[0].url as string;
      if (name) setUrl(u);
      onUploaded?.(u);
    } catch (e) {
      toast({ tone: "error", title: e instanceof Error ? e.message : "Upload failed" });
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  }
  return (
    <div className="space-y-2">
      {name && url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="aspect-[16/9] w-full max-w-sm rounded-xl object-cover" />
      )}
      <div className="flex gap-2">
        {name && <Input name={name} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… or upload" />}
        <input ref={ref} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        <Button type="button" size="sm" variant="outline" loading={busy} onClick={() => ref.current?.click()}>{label}</Button>
      </div>
    </div>
  );
}

/** Uploads an image and copies Markdown for it, to paste into the post body. */
export function InsertImage() {
  const toast = useToast();
  return (
    <ImageField
      label="Upload image for the post"
      onUploaded={(u) => {
        const md = `![Describe the image](${u})`;
        void navigator.clipboard?.writeText(md);
        toast({ title: "Image uploaded. Markdown copied: paste it on its own line in the post.", description: md });
      }}
    />
  );
}
