import { NextResponse } from "next/server";
import { assertPermission, ForbiddenError } from "@/server/auth/session";
import { assertSameOrigin } from "@/server/request";
import { storeImage, UploadError } from "@/server/storage";
import { enforceRateLimit, RateLimitError } from "@/server/security/rate-limit";
import { audit } from "@/server/audit";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    // Backgrounds (live wallpapers) change the whole store's look, so they need settings access.
    const purpose = new URL(req.url).searchParams.get("purpose");
    const background = purpose === "background";
    // Blog/page images need content access; product photos need product access.
    const user = await assertPermission(background ? "settings.write" : purpose === "content" ? "content.write" : "products.write");
    await enforceRateLimit(`upload:${user.id}`, 60, 60 * 10);
    if (Number(req.headers.get("content-length") ?? 0) > 4.4 * 1024 * 1024) return NextResponse.json({ error: "That file is too large. Use one under 4 MB." }, { status: 413 });
    const form = await req.formData();
    const files = form.getAll("file").filter((f): f is File => f instanceof File).slice(0, background ? 1 : 10);
    if (!files.length) return NextResponse.json({ error: "No file received." }, { status: 400 });
    const uploaded = [];
    for (const f of files) uploaded.push(await storeImage(f, background ? "backgrounds" : purpose === "content" ? "content" : "products", { background }));
    await audit({ actorId: user.id, action: "media.upload", entityType: "Media", data: { urls: uploaded.map((u) => u.url) } });
    return NextResponse.json({ files: uploaded });
  } catch (err) {
    if (err instanceof Response) return err;
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    if (err instanceof UploadError || err instanceof RateLimitError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("[upload]", err);
    return NextResponse.json({ error: "Upload failed." }, { status: 500 });
  }
}
