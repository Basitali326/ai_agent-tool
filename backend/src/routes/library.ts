// Media Library API: browse, upload, import, edit and delete every stored file (like Shopify Files).
// Every new file passes the upload checks in lib/ingest.ts (real type, virus scan, image optimisation).
// Uploads: with the local driver the browser posts the file to /direct. With a bucket (Vercel Blob) the browser
// uploads straight to it with a token from /blob (Vercel functions reject bodies over 4.5 MB), then /register
// checks that upload, stores the processed copy and deletes the raw one.
import express, { Router } from "express";
import { z } from "zod";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { pageQuery, paged, skipTake } from "../lib/paging.js";
import { driverName, readStored, removeStored, sendStored } from "../lib/storage.js";
import { takeQuota } from "../lib/quota.js";
import { ALLOWED_TYPES, KINDS, MAX_FILE, addToLibrary, cleanFolder, cleanTags, isAllowedType, libraryInclude as include } from "../lib/library.js";
import { importShopifyMedia } from "../lib/shopifyMedia.js";
import { scan, scannerName } from "../lib/scanner.js";
import { can } from "../lib/permissions.js";

export const library = Router();

const tagsField = z.union([z.string().max(1000), z.array(z.string().max(40)).max(30)]);
const meta = z.object({
  folder: z.string().max(80).optional(),
  tags: tagsField.optional(),
  storeId: z.string().max(100).optional(),
  productId: z.string().max(300).optional(),
});

/** Store and product a new file is linked to (the product decides the store). */
async function links(m: { storeId?: string; productId?: string }) {
  if (m.productId) {
    const p = await db.product.findUnique({ where: { id: m.productId }, select: { storeId: true } });
    if (!p) throw new HttpError(404, "Product not found");
    return { storeId: p.storeId, productId: m.productId };
  }
  if (m.storeId && !(await db.store.findUnique({ where: { id: m.storeId }, select: { id: true } }))) throw new HttpError(404, "Store not found");
  return { storeId: m.storeId || null, productId: null };
}

library.get("/mode", can("library.view", "library.upload"), (_req, res) => {
  res.json({
    driver: driverName(),
    blob: driverName() === "blob",
    maxMb: MAX_FILE / 1048576,
    types: ALLOWED_TYPES,
    virusScan: !!scannerName(),
    optimize: process.env.IMAGE_OPTIMIZE !== "off",
  });
});

/** Counts per kind, folders and total size, for the filters. */
library.get("/summary", can("library.view"), ah(async (_req, res) => {
  const [byKind, byFolder, size] = await Promise.all([
    db.mediaFile.groupBy({ by: ["kind"], _count: { _all: true } }),
    db.mediaFile.groupBy({ by: ["folder"], _count: { _all: true }, orderBy: { folder: "asc" } }),
    db.mediaFile.aggregate({ _sum: { size: true }, _count: { _all: true } }),
  ]);
  res.json({
    total: size._count._all,
    totalSize: size._sum.size ?? 0,
    kinds: Object.fromEntries(byKind.map((k) => [k.kind, k._count._all])),
    folders: byFolder.filter((f) => f.folder).map((f) => ({ name: f.folder, count: f._count._all })),
    driver: driverName(),
  });
}));

library.get("/", can("library.view", "media.upload"), ah(async (req, res) => {
  const q = z
    .object({
      q: z.string().trim().max(100).optional(),
      kind: z.enum(KINDS).optional(),
      source: z.enum(["AI", "UPLOAD", "SHOPIFY"]).optional(),
      folder: z.string().max(80).optional(),
      storeId: z.string().optional(),
      productId: z.string().optional(),
      unlinked: z.literal("1").optional(), // only files not yet used by an Images/Videos item
      sort: z.enum(["new", "old", "name", "size"]).default("new"),
    })
    .and(pageQuery)
    .parse(req.query);
  const term = q.q?.toLowerCase();
  const where = {
    ...(q.kind ? { kind: q.kind } : {}),
    ...(q.source ? { source: q.source } : {}),
    ...(q.folder !== undefined && q.folder !== "*" ? { folder: cleanFolder(q.folder) } : {}),
    ...(q.storeId ? { storeId: q.storeId } : {}),
    ...(q.productId ? { productId: q.productId } : {}),
    ...(q.unlinked ? { assetId: null } : {}),
    ...(term
      ? {
          OR: [
            { name: { contains: term, mode: "insensitive" as const } },
            { alt: { contains: term, mode: "insensitive" as const } },
            { tags: { has: term } },
            { product: { title: { contains: term, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };
  const orderBy =
    q.sort === "old" ? { createdAt: "asc" as const } : q.sort === "name" ? { name: "asc" as const } : q.sort === "size" ? { size: "desc" as const } : { createdAt: "desc" as const };
  const [rows, total] = await Promise.all([
    db.mediaFile.findMany({ where, include, orderBy, ...skipTake(q) }),
    db.mediaFile.count({ where }),
  ]);
  res.json(paged(rows, total, q));
}));

/** Copies product images and videos from Shopify into the Library (one store, or all). */
library.post("/import-shopify", can("library.upload"), ah(async (req, res) => {
  const { storeId } = z.object({ storeId: z.string().optional() }).parse(req.body ?? {});
  const stores = await db.store.findMany({ where: storeId ? { id: storeId } : {}, select: { id: true, name: true } });
  if (!stores.length) throw new HttpError(404, "No store to import from");
  const total = { imported: 0, skipped: 0, errors: [] as string[] };
  for (const s of stores) {
    try {
      const r = await importShopifyMedia(s.id);
      total.imported += r.imported;
      total.skipped += r.skipped;
      total.errors.push(...r.errors);
    } catch (e) {
      total.errors.push(`${s.name}: ${(e as Error).message}`);
    }
  }
  res.json(total);
}));

async function get(id: string) {
  const f = await db.mediaFile.findUnique({ where: { id }, include });
  if (!f) throw new HttpError(404, "File not found");
  return f;
}

library.get("/:id", can("library.view", "media.upload"), ah(async (req, res) => {
  res.json(await get(String(req.params.id)));
}));

/** Serves the file. ?thumb=1 gives the small preview when there is one; ?download=1 saves it under its name. */
library.get("/:id/file", can("library.view", "media.upload"), ah(async (req, res) => {
  const f = await get(String(req.params.id));
  // A stored file never changes (edits only touch its details), so the browser may keep it.
  if (req.query.thumb === "1" && f.thumbLocation) return sendStored(res, f.thumbLocation, "private, max-age=31536000, immutable", { contentType: "image/webp" });
  const ext = f.location.match(/\.[a-z0-9]{1,5}$/i)?.[0] ?? "";
  const name = f.name.toLowerCase().endsWith(ext.toLowerCase()) ? f.name : f.name + ext;
  sendStored(res, f.location, "private, max-age=31536000, immutable", { downloadName: req.query.download === "1" ? name : undefined, contentType: f.mimeType || undefined });
}));

/** Local driver: raw file body, details in headers and the query string. */
library.post(
  "/direct",
  can("library.upload"), express.raw({ type: () => true, limit: MAX_FILE }),
  ah(async (req, res) => {
    const m = meta.parse(req.query);
    const type = String(req.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!isAllowedType(type)) throw new HttpError(415, `This file type is not allowed (${type || "unknown"})`);
    const data = req.body as Buffer;
    if (!Buffer.isBuffer(data) || !data.length) throw new HttpError(400, "Empty file");
    const name = decodeURIComponent(String(req.get("x-file-name") ?? "file")).slice(0, 200);
    await takeQuota(req.user?.id, "UPLOAD");
    const f = await addToLibrary({ data, name, mimeType: type, folder: m.folder, tags: m.tags, ...(await links(m)) });
    res.status(201).json(f);
  }),
);

/** Bucket mode: issues a client upload token (called by @vercel/blob/client upload()). */
library.post("/blob", can("library.upload"), ah(async (req, res) => {
  const r = await handleUpload({
    body: req.body as HandleUploadBody,
    request: req,
    onBeforeGenerateToken: async (pathname, clientPayload) => {
      if (!pathname.startsWith("incoming/")) throw new HttpError(400, "Bad upload path");
      await links(meta.parse(JSON.parse(clientPayload ?? "{}")));
      return { allowedContentTypes: [...ALLOWED_TYPES], maximumSizeInBytes: MAX_FILE, addRandomSuffix: true };
    },
  });
  res.json(r);
}));

/** Bucket mode: checks a file the browser uploaded to incoming/, stores the processed copy, deletes the raw one. */
library.post("/register", can("library.upload"), ah(async (req, res) => {
  const b = meta
    .and(z.object({ url: z.string().url(), name: z.string().min(1).max(200), mimeType: z.string().max(120) }))
    .parse(req.body);
  const url = new URL(b.url);
  if (!url.hostname.endsWith(".public.blob.vercel-storage.com") || !url.pathname.startsWith("/incoming/")) throw new HttpError(400, "Unexpected upload URL");
  const type = b.mimeType.toLowerCase();
  try {
    if (!isAllowedType(type)) throw new HttpError(415, "This file type is not allowed");
    const data = await readStored(b.url);
    await takeQuota(req.user?.id, "UPLOAD");
    const f = await addToLibrary({ data, url: b.url, name: b.name, mimeType: type, folder: b.folder, tags: b.tags, ...(await links(b)) });
    res.status(201).json(f);
  } finally {
    await removeStored(b.url).catch((e) => console.error("Library: could not remove raw upload", e));
  }
}));

/**
 * Scans a file that is already stored (added before scanning was on) and records a clean result.
 * A virus is only reported: the file stays as it is until someone deletes it.
 */
library.post("/:id/scan", can("library.edit"), ah(async (req, res) => {
  const f = await get(String(req.params.id));
  const r = await scan(await readStored(f.location), f.location).catch((e: Error) => {
    console.error("Virus scan failed", f.id, e);
    throw new HttpError(503, "The virus scanner is not answering. Please try again in a minute.");
  });
  if (!r) throw new HttpError(503, "No virus scanner is set up");
  await db.mediaFile.update({ where: { id: f.id }, data: { scanStatus: r.status === "CLEAN" ? "CLEAN" : "SKIPPED" } });
  res.json(r);
}));

library.patch("/:id", can("library.edit"), ah(async (req, res) => {
  const b = z
    .object({
      name: z.string().trim().min(1).max(200).optional(),
      alt: z.string().trim().max(500).optional(),
      folder: z.string().max(80).optional(),
      tags: tagsField.optional(),
      productId: z.string().max(300).nullable().optional(),
    })
    .parse(req.body);
  const f = await get(String(req.params.id));
  const data: Record<string, unknown> = {};
  if (b.name !== undefined) data.name = b.name;
  if (b.alt !== undefined) data.alt = b.alt;
  if (b.folder !== undefined) data.folder = cleanFolder(b.folder);
  if (b.tags !== undefined) data.tags = cleanTags(b.tags);
  if (b.productId !== undefined) {
    if (f.assetId) throw new HttpError(409, "This file belongs to a product's Content item; its product is set there");
    Object.assign(data, b.productId ? await links({ productId: b.productId }) : { productId: null });
  }
  res.json(await db.mediaFile.update({ where: { id: f.id }, data, include }));
}));

/**
 * Deletes a file from the library. Files used by a Content item stay until that item is deleted there
 * (it may be published on Shopify or shown in the chat).
 */
library.delete("/:id", can("library.delete"), ah(async (req, res) => {
  const f = await get(String(req.params.id));
  if (f.assetId) throw new HttpError(409, "This file is used in Content. Delete it there first.");
  await db.mediaFile.delete({ where: { id: f.id } });
  const stillUsed =
    (await db.mediaFile.count({ where: { location: f.location } })) + (await db.asset.count({ where: { filePath: f.location } }));
  for (const loc of [stillUsed ? null : f.location, f.thumbLocation])
    if (loc) await removeStored(loc).catch((e) => console.error("Library: could not remove file", loc, e));
  res.json({ ok: true });
}));
