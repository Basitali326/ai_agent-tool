// Approval queue: approve publishes to the Shopify product, reject keeps history.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { sendStored } from "../lib/files.js";
import { publishMedia, unpublishMedia } from "../lib/shopify.js";

export const assets = Router();

const include = { product: { select: { title: true } }, store: { select: { name: true } } } as const;

assets.get("/", ah(async (req, res) => {
  const q = z
    .object({ kind: z.enum(["IMAGE", "VIDEO"]).optional(), status: z.string().optional(), productId: z.string().optional(), take: z.coerce.number().max(200).default(60) })
    .parse(req.query);
  res.json(
    await db.asset.findMany({
      where: { ...(q.productId ? { productId: q.productId } : {}), ...(q.kind ? { kind: q.kind } : {}), ...(q.status ? { status: { in: q.status.split(",") } } : {}) },
      include,
      orderBy: { createdAt: "desc" },
      take: q.take,
    }),
  );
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

assets.post("/:id/approve", ah(async (req, res) => {
  const a = await get(String(req.params.id));
  if (a.status !== "PENDING" && a.status !== "REJECTED") throw new HttpError(409, `Cannot approve a ${a.status} asset`);
  if (!a.filePath) throw new HttpError(409, "Asset has no file");
  const mediaId = await publishMedia({
    storeId: a.storeId,
    productId: a.productId,
    kind: a.kind as "IMAGE" | "VIDEO",
    filePath: a.filePath,
    alt: a.prompt,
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

assets.post("/:id/unpublish", ah(async (req, res) => {
  const a = await get(String(req.params.id));
  if (a.status !== "APPROVED" || !a.shopifyMediaId) throw new HttpError(409, "Asset is not published");
  await unpublishMedia(a.storeId, a.shopifyMediaId);
  res.json(
    await db.asset.update({ where: { id: a.id }, data: { status: "PENDING", shopifyMediaId: null, publishedAt: null }, include }),
  );
}));
