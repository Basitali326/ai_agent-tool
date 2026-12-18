// Approval queue: approve publishes to the Shopify product, reject keeps history.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { sendStored } from "../lib/files.js";
import { publishMedia, unpublishMedia } from "../lib/shopify.js";
import { pageQuery, paged, skipTake } from "../lib/paging.js";

export const assets = Router();

const include = { product: { select: { title: true, handle: true } }, store: { select: { name: true } }, need: { select: { label: true } } } as const;

/** Reaction counts per asset, e.g. { love: 3, dislike: 1 }. */
export async function reactionCounts(where: { assetId?: { in: string[] }; messageId?: { in: string[] } }) {
  const key = where.assetId ? "assetId" : "messageId";
  const groups = await db.feedback.groupBy({ by: [key, "reaction"], where, _count: { _all: true } });
  const out = new Map<string, Record<string, number>>();
  for (const g of groups) {
    const id = (g as Record<string, unknown>)[key] as string | null;
    if (!id) continue;
    const c = out.get(id) ?? {};
    c[g.reaction] = g._count._all;
    out.set(id, c);
  }
  return out;
}

assets.get("/", ah(async (req, res) => {
  const q = z
    .object({
      kind: z.enum(["IMAGE", "VIDEO"]).optional(),
      status: z.string().optional(),
      source: z.enum(["AI", "UPLOAD"]).optional(),
      storeId: z.string().optional(),
      productId: z.string().optional(),
    })
    .and(pageQuery)
    .parse(req.query);
  const where = {
    ...(q.storeId ? { storeId: q.storeId } : {}),
    ...(q.productId ? { productId: q.productId } : {}),
    ...(q.kind ? { kind: q.kind } : {}),
    ...(q.source ? { source: q.source } : {}),
    ...(q.status ? { status: { in: q.status.split(",") } } : {}),
  };
  const [rows, total] = await Promise.all([
    db.asset.findMany({ where, include, orderBy: { createdAt: "desc" }, ...skipTake(q) }),
    db.asset.count({ where }),
  ]);
  const counts = await reactionCounts({ assetId: { in: rows.map((r) => r.id) } });
  res.json(paged(rows.map((r) => ({ ...r, reactions: counts.get(r.id) ?? {} })), total, q));
}));

async function get(id: string) {
  const a = await db.asset.findUnique({ where: { id } });
  if (!a) throw new HttpError(404, "Asset not found");
  return a;
}

assets.get("/:id/file", ah(async (req, res) => {
  const a = await get(String(req.params.id));
  if (!a.filePath) throw new HttpError(404, "No file yet");
  sendStored(res, a.filePath, "private, max-age=3600");
}));

/**
 * Approves an item. General media is published to the Shopify product gallery. Media made for a
 * functional need is not: it is shown only for that need (Noor), never in the gallery or "How to wear".
 */
assets.post("/:id/approve", ah(async (req, res) => {
  const a = await get(String(req.params.id));
  if (a.status !== "PENDING" && a.status !== "REJECTED") throw new HttpError(409, `Cannot approve a ${a.status} asset`);
  if (!a.filePath) throw new HttpError(409, "Asset has no file");
  if (a.needId) {
    res.json(await db.asset.update({ where: { id: a.id }, data: { status: "APPROVED", publishedAt: new Date(), error: null }, include }));
    return;
  }
  const mediaId = await publishMedia({
    storeId: a.storeId,
    productId: a.productId,
    kind: a.kind as "IMAGE" | "VIDEO",
    filePath: a.filePath,
    alt: a.title || a.prompt,
  });
  res.json(
    await db.asset.update({
      where: { id: a.id },
      data: { status: "APPROVED", shopifyMediaId: mediaId, publishedAt: new Date(), error: null },
      include,
    }),
  );
}));

assets.post("/:id/reject", ah(async (req, res) => {
  const a = await get(String(req.params.id));
  if (a.status !== "PENDING") throw new HttpError(409, `Cannot reject a ${a.status} asset`);
  res.json(await db.asset.update({ where: { id: a.id }, data: { status: "REJECTED" }, include }));
}));

/** Takes an approved item back to review (and off the Shopify gallery if it is there). */
assets.post("/:id/unpublish", ah(async (req, res) => {
  const a = await get(String(req.params.id));
  if (a.status !== "APPROVED") throw new HttpError(409, "Asset is not approved");
  if (a.shopifyMediaId) await unpublishMedia(a.storeId, a.shopifyMediaId);
  res.json(
    await db.asset.update({ where: { id: a.id }, data: { status: "PENDING", shopifyMediaId: null, publishedAt: null }, include }),
  );
}));

/** Title shown on the chat card. */
assets.patch("/:id", ah(async (req, res) => {
  const { title } = z.object({ title: z.string().trim().max(80) }).parse(req.body);
  const a = await get(String(req.params.id));
  res.json(await db.asset.update({ where: { id: a.id }, data: { title }, include }));
}));

/** Deletes an item from the library. Published items must be unpublished first. */
assets.delete("/:id", ah(async (req, res) => {
  const a = await get(String(req.params.id));
  if (a.status === "APPROVED") throw new HttpError(409, "Unpublish it before deleting");
  if (a.status === "GENERATING") throw new HttpError(409, "Wait until it finishes generating");
  await db.asset.delete({ where: { id: a.id } });
  res.json({ ok: true });
}));
