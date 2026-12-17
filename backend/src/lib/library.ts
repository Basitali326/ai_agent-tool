// Media Library helpers: every file the portal makes or receives gets a MediaFile row.
import path from "node:path";
import { db } from "./db.js";

export const KINDS = ["IMAGE", "VIDEO", "AUDIO", "DOCUMENT", "OTHER"] as const;
export type Kind = (typeof KINDS)[number];

export const MAX_FILE = 200 * 1024 * 1024;

/** File types the library accepts. Anything else is refused (no executables or HTML). */
export const ALLOWED_TYPES = [
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/svg+xml",
  "video/mp4", "video/webm", "video/quicktime",
  "audio/mpeg", "audio/mp4", "audio/wav", "audio/x-wav", "audio/webm", "audio/ogg", "audio/aac",
  "application/pdf", "text/plain", "text/csv", "application/json",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/zip", "application/x-zip-compressed",
] as const;

export const isAllowedType = (t: string) => (ALLOWED_TYPES as readonly string[]).includes(t);

export function kindOf(mime: string): Kind {
  if (mime.startsWith("image/")) return "IMAGE";
  if (mime.startsWith("video/")) return "VIDEO";
  if (mime.startsWith("audio/")) return "AUDIO";
  if (mime === "application/pdf" || mime.startsWith("text/") || mime.includes("word") || mime.includes("excel") || mime.includes("sheet") || mime.includes("powerpoint") || mime.includes("presentation") || mime === "application/json")
    return "DOCUMENT";
  return "OTHER";
}

/** Safe file name for a storage key: keeps letters, digits, dot, dash, underscore. */
export function safeName(name: string) {
  const base = path.basename(name || "file").normalize("NFC").replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/-+/g, "-").replace(/^[-.]+/, "");
  return (base || "file").slice(-80);
}

/** Storage key for a new library file, grouped by month: library/2026/12/<id>-<name>. */
export function libraryKey(id: string, name: string, now = new Date()) {
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `library/${now.getUTCFullYear()}/${m}/${id}-${safeName(name)}`;
}

export const cleanTags = (tags: string[] | string | undefined) =>
  [...new Set((Array.isArray(tags) ? tags : String(tags ?? "").split(",")).map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 30).map((t) => t.slice(0, 40));

export const cleanFolder = (f: string | undefined) =>
  String(f ?? "").trim().replace(/[\\]+/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "").slice(0, 80);

/**
 * Records an Images/Videos asset file in the library. Never throws: a library hiccup
 * must not fail a generation or upload that already succeeded.
 */
export async function addAssetToLibrary(a: {
  id: string; kind: string; title: string; prompt: string; source: string;
  storeId: string; productId: string; filePath: string | null;
}, info: { mimeType: string; size: number; name?: string }) {
  if (!a.filePath) return;
  try {
    const data = {
      name: (info.name || a.title || a.prompt || a.id).slice(0, 120),
      kind: kindOf(info.mimeType),
      mimeType: info.mimeType,
      size: info.size,
      location: a.filePath,
      folder: a.kind === "VIDEO" ? "Videos" : "Images",
      source: a.source,
      storeId: a.storeId,
      productId: a.productId,
    };
    await db.mediaFile.upsert({ where: { assetId: a.id }, create: { ...data, assetId: a.id }, update: data });
  } catch (e) {
    console.error("Library: could not record asset", a.id, e);
  }
}
