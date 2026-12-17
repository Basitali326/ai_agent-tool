// Media Library API: browse, upload, edit and delete every stored file (like Shopify Files).
// Uploads: with the local driver the browser posts the file to /direct and it is written to uploads/library/.
// With a bucket (Vercel Blob) the browser uploads straight to it with a token from /blob, then calls /register,
// because Vercel functions reject request bodies over 4.5 MB.
import express, { Router } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { pageQuery, paged, skipTake } from "../lib/paging.js";
import { driverName, removeStored, sendStored, storage } from "../lib/storage.js";
import { ALLOWED_TYPES, KINDS, MAX_FILE, cleanFolder, cleanTags, isAllowedType, kindOf, libraryKey } from "../lib/library.js";

export const library = Router();

const include = { product: { select: { title: true } }, store: { select: { name: true } } } as const;

const meta = z.object({
  folder: z.string().max(80).optional(),
  tags: z.union([z.string().max(1000), z.array(z.string().max(40)).max(30)]).optional(),
  storeId: z.string().max(100).optional(),
  productId: z.string().max(300).optional(),
});

async function links(m: z.infer<typeof meta>) {
  let storeId = m.storeId || null;
  const productId = m.productId || null;
  if (productId) {
    const p = await db.product.findUnique({ where: { id: productId }, select: { storeId: true } });
    if (!p) throw new HttpError(404, "Product not found");
    storeId = p.storeId;
  } else if (storeId && !(await db.store.findUnique({ where: { id: storeId }, select: { id: true } }))) {
    throw new HttpError(404, "Store not found");
  }
  return { storeId, productId };
}

library.get("/mode", (_req, res) => {
  res.json({ driver: driverName(), blob: driverName() === "blob", maxMb: MAX_FILE / 1048576, types: ALLOWED_TYPES });
});

/** Counts per kind, folders and total size, for the filters. */
library.get("/summary", ah(async (_req, res) => {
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

library.get("/", ah(async (req, res) => {
  const q = z
    .object({
      q: z.string().trim().max(100).optional(),
      kind: z.enum(KINDS).optional(),
      source: z.enum(["AI", "UPLOAD"]).optional(),
      folder: z.string().max(80).optional(),
      storeId: z.string().optional(),
      productId: z.string().optional(),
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

async function get(id: string) {
  const f = await db.mediaFile.findUnique({ where: { id }, include });
  if (!f) throw new HttpError(404, "File not found");
  return f;
}

library.get("/:id", ah(async (req, res) => {
  res.json(await get(String(req.params.id)));
}));

/** Serves the file. ?download=1 saves it under its library name. */
library.get("/:id/file", ah(async (req, res) => {
  const f = await get(String(req.params.id));
  const ext = f.location.match(/\.[a-z0-9]{1,5}$/i)?.[0] ?? "";
  const name = f.name.toLowerCase().endsWith(ext.toLowerCase()) ? f.name : f.name + ext;
  // SVGs can carry scripts: serve them as downloads only.
  const download = req.query.download === "1" || f.mimeType === "image/svg+xml";
  sendStored(res, f.location, "private, max-age=3600", { downloadName: download ? name : undefined, contentType: f.mimeType || undefined });
}));

/** Local driver: raw file body, details in headers and the query string. */
library.post(
  "/direct",
  express.raw({ type: () => true, limit: MAX_FILE }),
  ah(async (req, res) => {
    const m = meta.parse(req.query);
    const type = String(req.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!isAllowedType(type)) throw new HttpError(415, `This file type is not allowed (${type || "unknown"})`);
    const data = req.body as Buffer;
    if (!Buffer.isBuffer(data) || !data.length) throw new HttpError(400, "Empty file");
    const name = decodeURIComponent(String(req.get("x-file-name") ?? "file")).slice(0, 200);
    const l = await links(m);
    const id = "mf" + randomUUID().replace(/-/g, "").slice(0, 22);
    const location = await storage().put(libraryKey(id, name), data, type);
    const f = await db.mediaFile.create({
      data: {
        id, name, kind: kindOf(type), mimeType: type, size: data.length, location,
        folder: cleanFolder(m.folder), tags: cleanTags(m.tags), source: "UPLOAD", ...l,
      },
      include,
    });
    res.status(201).json(f);
  }),
);

/** Bucket mode: issues a client upload token (called by @vercel/blob/client upload()). */
library.post("/blob", ah(async (req, res) => {
  const r = await handleUpload({
    body: req.body as HandleUploadBody,
    request: req,
    onBeforeGenerateToken: async (pathname, clientPayload) => {
      if (!pathname.startsWith("library/")) throw new HttpError(400, "Bad upload path");
      await links(meta.parse(JSON.parse(clientPayload ?? "{}")));
      return { allowedContentTypes: [...ALLOWED_TYPES], maximumSizeInBytes: MAX_FILE, addRandomSuffix: true };
    },
  });
  res.json(r);
}));

/** Bucket mode: records a file the browser already uploaded. */
library.post("/register", ah(async (req, res) => {
  const b = meta
    .and(z.object({ url: z.string().url(), name: z.string().min(1).max(200), mimeType: z.string().max(120), size: z.number().int().min(0) }))
    .parse(req.body);
  if (!new URL(b.url).hostname.endsWith(".public.blob.vercel-storage.com")) throw new HttpError(400, "Unexpected upload URL");
  const type = b.mimeType.toLowerCase();
  if (!isAllowedType(type)) throw new HttpError(415, "This file type is not allowed");
  const f = await db.mediaFile.create({
    data: {
      name: b.name, kind: kindOf(type), mimeType: type, size: b.size, location: b.url,
      folder: cleanFolder(b.folder), tags: cleanTags(b.tags), source: "UPLOAD", ...(await links(b)),
    },
    include,
  });
  res.status(201).json(f);
}));

library.patch("/:id", ah(async (req, res) => {
  const b = z
    .object({
      name: z.string().trim().min(1).max(200).optional(),
      alt: z.string().trim().max(500).optional(),
      folder: z.string().max(80).optional(),
      tags: z.union([z.string().max(1000), z.array(z.string().max(40)).max(30)]).optional(),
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
    if (f.assetId) throw new HttpError(409, "This file belongs to an Images/Videos item; its product is set there");
    Object.assign(data, b.productId ? await links({ productId: b.productId }) : { productId: null });
  }
  res.json(await db.mediaFile.update({ where: { id: f.id }, data, include }));
}));

/**
 * Deletes a file from the library. Files used by an Images/Videos item stay until that item is
 * deleted there (it may be published on Shopify or shown in the chat).
 */
library.delete("/:id", ah(async (req, res) => {
  const f = await get(String(req.params.id));
  if (f.assetId) throw new HttpError(409, "This file is used in Images/Videos. Delete it there first.");
  await db.mediaFile.delete({ where: { id: f.id } });
  const stillUsed =
    (await db.mediaFile.count({ where: { location: f.location } })) + (await db.asset.count({ where: { filePath: f.location } }));
  if (!stillUsed) await removeStored(f.location).catch((e) => console.error("Library: could not remove file", f.location, e));
  res.json({ ok: true });
}));
