import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // stays under serverless request body limits

const SIGNATURES: { type: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { type: "image/jpeg", ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: "image/png", ext: "png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: "image/webp", ext: "webp", test: (b) => b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP" },
  { type: "image/avif", ext: "avif", test: (b) => b.subarray(4, 8).toString("ascii") === "ftyp" && ["avif", "avis"].includes(b.subarray(8, 12).toString("ascii")) },
];

// Extra formats allowed only for store backgrounds ("live wallpapers"). Video and GIF can't carry scripts.
const MP4_BRANDS = ["isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "dash", "mmp4", "MSNV"];
const BACKGROUND_SIGNATURES: { type: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { type: "image/gif", ext: "gif", test: (b) => ["GIF87a", "GIF89a"].includes(b.subarray(0, 6).toString("ascii")) },
  { type: "video/webm", ext: "webm", test: (b) => b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) },
  { type: "video/mp4", ext: "mp4", test: (b) => b.subarray(4, 8).toString("ascii") === "ftyp" && MP4_BRANDS.includes(b.subarray(8, 12).toString("ascii")) },
];

export function sniffBackground(buf: Buffer) {
  return sniffImage(buf) ?? BACKGROUND_SIGNATURES.find((s) => s.test(buf)) ?? null;
}

export class UploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UploadError";
  }
}

/** Detects the real image type from file bytes. The browser-supplied MIME type is never trusted. SVG is rejected (can carry scripts). */
export function sniffImage(buf: Buffer) {
  return SIGNATURES.find((s) => s.test(buf)) ?? null;
}

function s3() {
  const { S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_ENDPOINT, S3_REGION, MEDIA_PUBLIC_HOST } = process.env;
  if (!S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY || !MEDIA_PUBLIC_HOST) return null;
  return {
    bucket: S3_BUCKET,
    host: MEDIA_PUBLIC_HOST,
    client: new S3Client({
      region: S3_REGION || "auto",
      endpoint: S3_ENDPOINT || undefined,
      forcePathStyle: !!S3_ENDPOINT,
      credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
    }),
  };
}

export async function storeImage(file: File, folder = "products", opts: { background?: boolean } = {}): Promise<{ url: string; bytes: number; type: string }> {
  if (file.size === 0) throw new UploadError("The file is empty.");
  if (file.size > MAX_IMAGE_BYTES) throw new UploadError(opts.background ? "Backgrounds must be 4 MB or smaller. Shorten or compress the video (10–15 s, 720p WebM/MP4 works well), or paste a link to a larger file." : `Images must be ${MAX_IMAGE_BYTES / 1024 / 1024} MB or smaller.`);
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = opts.background ? sniffBackground(buf) : sniffImage(buf);
  if (!kind) {
    if (opts.background && buf.subarray(4, 12).toString("ascii") === "ftypqt  ") throw new UploadError("This is a .mov file. Export it as MP4 (H.264) or WebM, which work in every browser.");
    throw new UploadError(opts.background ? "Use an MP4 or WebM video, a GIF, or a JPEG/PNG/WebP/AVIF image." : "Only JPEG, PNG, WebP or AVIF images are allowed.");
  }
  const key = `${folder}/${new Date().toISOString().slice(0, 7)}/${randomBytes(12).toString("hex")}.${kind.ext}`;

  // Vercel Blob: connect a Blob store to the Vercel project and BLOB_READ_WRITE_TOKEN is set automatically.
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const { put } = await import("@vercel/blob");
    const blob = await put(key, buf, { access: "public", contentType: kind.type, addRandomSuffix: false, cacheControlMaxAge: 31536000 });
    return { url: blob.url, bytes: buf.length, type: kind.type };
  }

  const storage = s3();
  if (storage) {
    await storage.client.send(
      new PutObjectCommand({ Bucket: storage.bucket, Key: key, Body: buf, ContentType: kind.type, CacheControl: "public, max-age=31536000, immutable" }),
    );
    return { url: `https://${storage.host}/${key}`, bytes: buf.length, type: kind.type };
  }
  // No Blob/S3 connected: store in the database (works out of the box; connect Vercel Blob for big catalogs).
  if (process.env.NODE_ENV === "production" || process.env.MEDIA_IN_DB === "true") {
    const { db } = await import("@/server/db");
    const row = await db.mediaFile.create({ data: { contentType: kind.type, size: buf.length, bytes: buf } });
    return { url: `/media/${row.id}`, bytes: buf.length, type: kind.type };
  }
  // Development fallback: local disk under public/uploads (git-ignored).
  const dest = path.join(process.cwd(), "public", "uploads", key);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, buf);
  return { url: `/uploads/${key}`, bytes: buf.length, type: kind.type };
}
