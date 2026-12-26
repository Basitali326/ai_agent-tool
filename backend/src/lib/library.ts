// Media Library helpers: every file the portal makes, receives or imports gets a MediaFile row.
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "./db.js";
import { storage } from "./storage.js";
import { ingest, makeThumb } from "./ingest.js";

export const KINDS = ["IMAGE", "VIDEO", "AUDIO", "DOCUMENT", "OTHER"] as const;
export type Kind = (typeof KINDS)[number];

export const MAX_FILE = 200 * 1024 * 1024;

/** File types the library accepts. Anything else is refused (no executables, HTML or SVG). */
export const ALLOWED_TYPES = [
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/avif",
  "video/mp4", "video/webm", "video/quicktime",
  "audio/mpeg", "audio/mp4", "audio/wav", "audio/x-wav", "audio/webm", "audio/ogg", "audio/aac",
  "application/pdf", "text/plain", "text/csv", "application/json",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/zip", "application/x-zip-compressed",
] as const;

export const isAllowedType = (t: string) => (ALLOWED_TYPES as readonly string[]).includes(t);

const DOC = /^(application\/(pdf|json|msword|vnd\.ms-|vnd\.openxmlformats)|text\/)/;
export function kindOf(mime: string): Kind {
  if (mime.startsWith("image/")) return "IMAGE";
  if (mime.startsWith("video/")) return "VIDEO";
  if (mime.startsWith("audio/")) return "AUDIO";
  return DOC.test(mime) ? "DOCUMENT" : "OTHER";
}

/** Safe file name for a storage key: keeps letters (any script), digits, dot, dash, underscore. */
export function safeName(name: string) {
  const base = path.basename(name || "file").normalize("NFC").replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/-+/g, "-").replace(/^[-.]+/, "");
  return (base || "file").slice(-80);
}

const newId = () => "mf" + randomUUID().replace(/-/g, "").slice(0, 22);

/** Storage key grouped by month: library/2026/12/<id>-<name>. */
export function libraryKey(id: string, name: string, now = new Date()) {
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `library/${now.getUTCFullYear()}/${m}/${id}-${safeName(name)}`;
}
const thumbKey = (id: string, now = new Date()) =>
  `library/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/thumbs/${id}.webp`;

export const cleanTags = (tags: string[] | string | undefined) =>
  [...new Set((Array.isArray(tags) ? tags : String(tags ?? "").split(",")).map((t) => t.trim().toLowerCase()).filter(Boolean))]
    .slice(0, 30)
    .map((t) => t.slice(0, 40));

export const cleanFolder = (f: string | undefined) =>
  String(f ?? "").trim().replace(/\\+/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "").slice(0, 80);

export const libraryInclude = { product: { select: { title: true, handle: true } }, store: { select: { name: true } } } as const;

export type NewFile = {
  data: Buffer;
  name: string;
  mimeType: string;
  folder?: string;
  tags?: string[] | string;
  alt?: string;
  source?: "UPLOAD" | "AI" | "SHOPIFY";
  storeId?: string | null;
  productId?: string | null;
  externalId?: string;
  /** Where these same bytes already are in Vercel Blob, for the virus scan of large files. */
  url?: string;
};

/** Checks (type, virus scan), optimises and stores a file, then records it. Throws HttpError if refused. */
export async function addToLibrary(f: NewFile) {
  const ok = await ingest(f.data, f.mimeType, f.name, { url: f.url });
  const id = newId();
  const store = storage();
  const location = await store.put(libraryKey(id, ok.name), ok.data, ok.mimeType);
  const thumbLocation = ok.thumb ? await store.put(thumbKey(id), ok.thumb, "image/webp") : null;
  return db.mediaFile.create({
    data: {
      id, name: ok.name.slice(0, 200), kind: kindOf(ok.mimeType), mimeType: ok.mimeType, size: ok.data.length, location, thumbLocation,
      width: ok.width ?? null, height: ok.height ?? null, scanStatus: ok.scanStatus,
      folder: cleanFolder(f.folder), tags: cleanTags(f.tags), alt: (f.alt ?? "").slice(0, 500), source: f.source ?? "UPLOAD",
      storeId: f.storeId ?? null, productId: f.productId ?? null, externalId: f.externalId ?? null,
    },
    include: libraryInclude,
  });
}

/**
 * Records an Images/Videos item's file in the library (its file stays where it is, so a published
 * Shopify media keeps working). Never throws: a library hiccup must not fail a finished generation.
 */
export async function addAssetToLibrary(
  a: { id: string; kind: string; title: string; prompt: string; source: string; storeId: string; productId: string; filePath: string | null; keyword?: string | null },
  info: { mimeType: string; size: number; name?: string; data?: Buffer; scanStatus?: "CLEAN" | "SKIPPED" },
) {
  if (!a.filePath) return;
  try {
    const t = info.data ? await makeThumb(info.data, info.mimeType) : undefined;
    const id = newId();
    const thumbLocation = t ? await storage().put(thumbKey(id), t.thumb, "image/webp") : null;
    const data = {
      name: (info.name || a.keyword || a.title || a.prompt || a.id).slice(0, 120),
      kind: kindOf(info.mimeType),
      mimeType: info.mimeType,
      size: info.size,
      location: a.filePath,
      folder: a.kind === "VIDEO" ? "Videos" : "Images",
      tags: a.keyword ? [a.keyword] : [],
      source: a.source,
      storeId: a.storeId,
      productId: a.productId,
      ...(t ? { thumbLocation, width: t.width ?? null, height: t.height ?? null } : {}),
      ...(info.scanStatus ? { scanStatus: info.scanStatus } : {}),
    };
    await db.mediaFile.upsert({ where: { assetId: a.id }, create: { id, ...data, assetId: a.id }, update: data });
  } catch (e) {
    console.error("Library: could not record asset", a.id, e);
  }
}
