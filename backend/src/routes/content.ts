// Content: one page per product with its need-by-need images and videos.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { pageQuery, paged, skipTake } from "../lib/paging.js";
import { claimKeyword, keywordTaken } from "../lib/needs.js";

export const content = Router();

/** Synced products of a store with search, and how many need media each one has. */
content.get("/products", ah(async (req, res) => {
  const q = z.object({ storeId: z.string(), q: z.string().trim().max(100).optional() }).and(pageQuery).parse(req.query);
  const where = {
    storeId: q.storeId,
    ...(q.q
      ? { OR: [{ title: { contains: q.q, mode: "insensitive" as const } }, { handle: { contains: q.q, mode: "insensitive" as const } }, { tags: { contains: q.q, mode: "insensitive" as const } }] }
      : {}),
  };
  const [rows, total] = await Promise.all([
    db.product.findMany({ where, orderBy: { title: "asc" }, ...skipTake(q), select: { id: true, title: true, handle: true, imageUrl: true, price: true, status: true, productType: true } }),
    db.product.count({ where }),
  ]);
  const counts = await db.asset.groupBy({ by: ["productId", "status"], where: { productId: { in: rows.map((r) => r.id) } }, _count: { _all: true } });
  const media = (id: string) => Object.fromEntries(counts.filter((c) => c.productId === id).map((c) => [c.status, c._count._all]));
  res.json(paged(rows.map((r) => ({ ...r, media: media(r.id) })), total, q));
}));

const assetSelect = {
  id: true, kind: true, status: true, title: true, keyword: true, needId: true, source: true, prompt: true,
  filePath: true, error: true, shopifyMediaId: true, createdAt: true, productId: true, model: true,
} as const;

/** A product by its Shopify handle (the URL slug), its needs with their media, and media without a need. */
content.get("/products/:handle", ah(async (req, res) => {
  const { storeId } = z.object({ storeId: z.string().optional() }).parse(req.query);
  const product = await db.product.findFirst({
    where: { handle: String(req.params.handle), ...(storeId ? { storeId } : {}) },
    include: { store: { select: { id: true, name: true, shopDomain: true } } },
  });
  if (!product) throw new HttpError(404, "Product not found. Sync the store first.");
  const [needs, assets, libraryCount] = await Promise.all([
    db.need.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
    db.asset.findMany({ where: { productId: product.id }, orderBy: { createdAt: "desc" }, select: assetSelect }),
    db.mediaFile.count({ where: { productId: product.id } }),
  ]);
  // The live item per need and kind is the one holding the keyword; older ones are history.
  const live = assets.filter((a) => a.keyword);
  res.json({
    product,
    libraryCount,
    needs: needs.map((n) => ({
      ...n,
      image: live.find((a) => a.needId === n.id && a.kind === "IMAGE") ?? null,
      video: live.find((a) => a.needId === n.id && a.kind === "VIDEO") ?? null,
      history: assets.filter((a) => a.needId === n.id && !a.keyword).length,
    })),
    other: assets.filter((a) => !a.keyword),
  });
}));

/** Library-first: uses an image or video already in the Library for this product (and need). No new file is made. */
content.post("/from-library", ah(async (req, res) => {
  const b = z
    .object({ mediaFileId: z.string(), productId: z.string(), needId: z.string().optional(), title: z.string().trim().max(80).default("") })
    .parse(req.body);
  const [file, product] = await Promise.all([
    db.mediaFile.findUnique({ where: { id: b.mediaFileId } }),
    db.product.findUnique({ where: { id: b.productId }, select: { id: true, storeId: true } }),
  ]);
  if (!file) throw new HttpError(404, "Library file not found");
  if (!product) throw new HttpError(404, "Product not found");
  if (file.kind !== "IMAGE" && file.kind !== "VIDEO") throw new HttpError(400, "Only images and videos can be used here");
  if (file.assetId) throw new HttpError(409, "This file is already used by another Content item");
  const kind = file.kind;
  const { keyword, need } = await claimKeyword(product.id, b.needId, kind);
  const asset = await db.asset
    .create({
      data: {
        kind, source: file.source === "AI" ? "AI" : "UPLOAD", storeId: product.storeId, productId: product.id,
        title: b.title || need?.label || file.name.slice(0, 80), prompt: file.alt || file.name, model: "library",
        status: "PENDING", filePath: file.location, needId: need?.id ?? null, keyword,
      },
    })
    .catch(keywordTaken);
  // Link the existing Library row to the new item instead of making a second copy.
  const linked = await db.mediaFile.updateMany({
    where: { id: file.id, assetId: null },
    data: { assetId: asset.id, productId: product.id, storeId: product.storeId, ...(keyword ? { tags: { push: keyword } } : {}) },
  });
  if (!linked.count) {
    await db.asset.delete({ where: { id: asset.id } });
    throw new HttpError(409, "This file was just used by another Content item");
  }
  res.status(201).json(asset);
}));
