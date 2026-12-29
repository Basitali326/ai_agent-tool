// Approval queue: approve (general media goes to the Shopify product), reject keeps history.
// Need media is approved for its need only, and one approved item per need + kind is the main one.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { sendStored } from "../lib/files.js";
import { publishMedia, unpublishMedia } from "../lib/shopify.js";
import { pageQuery, paged, skipTake } from "../lib/paging.js";
import { ensureMain, setMain } from "../lib/needs.js";
import { contentChanged } from "../lib/jobs.js";
import { improvePrompt } from "../lib/promptAi.js";
import { improveLimiter } from "../lib/quota.js";
import { can } from "../lib/permissions.js";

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

assets.get("/", can("media.view", "products.view", "content.view"), ah(async (req, res) => {
  const q = z
    .object({
      kind: z.enum(["IMAGE", "VIDEO"]).optional(),
      status: z.string().optional(),
      source: z.enum(["AI", "UPLOAD"]).optional(),
      storeId: z.string().optional(),
      productId: z.string().optional(),
      needId: z.string().optional(), // "none" = product gallery media, made for no need
      q: z.string().trim().max(100).optional(),
    })
    .and(pageQuery)
    .parse(req.query);
  const has = { contains: q.q, mode: "insensitive" as const };
  // Everything but the status, so the status tabs can show how many match in each.
  const base = {
    ...(q.storeId ? { storeId: q.storeId } : {}),
    ...(q.productId ? { productId: q.productId } : {}),
    ...(q.needId ? { needId: q.needId === "none" ? null : q.needId } : {}),
    ...(q.kind ? { kind: q.kind } : {}),
    ...(q.source ? { source: q.source } : {}),
    ...(q.q
      ? { OR: [{ title: has }, { keyword: has }, { prompt: has }, { product: { title: has } }, { product: { handle: has } }, { need: { label: has } }] }
      : {}),
  };
  const where = { ...base, ...(q.status ? { status: { in: q.status.split(",") } } : {}) };
  const [rows, total, byStatus] = await Promise.all([
    // The id settles ties, so an item never shows on two pages.
    db.asset.findMany({ where, include, orderBy: [{ createdAt: "desc" }, { id: "desc" }], ...skipTake(q) }),
    db.asset.count({ where }),
    db.asset.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
  ]);
  const counts = await reactionCounts({ assetId: { in: rows.map((r) => r.id) } });
  res.json({
    ...paged(rows.map((r) => ({ ...r, reactions: counts.get(r.id) ?? {} })), total, q),
    counts: Object.fromEntries(byStatus.map((g) => [g.status, g._count._all])),
  });
}));

/** What the Approvals filters offer: only products and needs that have an image or video. */
assets.get("/filters", can("media.view", "products.view", "content.view"), ah(async (_req, res) => {
  const [products, needs] = await Promise.all([
    db.product.findMany({ where: { assets: { some: {} } }, select: { id: true, title: true }, orderBy: { title: "asc" } }),
    db.need.findMany({ where: { assets: { some: {} } }, select: { id: true, label: true }, orderBy: { label: "asc" } }),
  ]);
  res.json({ products, needs });
}));

async function get(id: string) {
  const a = await db.asset.findUnique({ where: { id } });
  if (!a) throw new HttpError(404, "Asset not found");
  return a;
}

assets.get("/:id/file", can("media.view", "products.view", "content.view"), ah(async (req, res) => {
  const a = await get(String(req.params.id));
  if (!a.filePath) throw new HttpError(404, "No file yet");
  // An item's file never changes (a new take is a new item), so the browser may keep it.
  sendStored(res, a.filePath, "private, max-age=31536000, immutable");
}));

/**
 * Approves an item. General media is published to the Shopify product gallery. Media made for a
 * functional need is not: it is shown only for that need (Noor), never in the gallery or "How to wear".
 */
/** `main`: on approve, also make this the one shoppers see for its need (the edit screen does this). */
const reviewBody = z.object({ note: z.string().trim().max(1000).optional(), main: z.boolean().optional() });
/** The review note is kept when none is sent. */
const noteData = (note: string | undefined) => (note === undefined ? {} : { reviewNote: note });

/** Reloads an item after a change, and clears cached lists. */
async function changed(id: string) {
  contentChanged();
  return db.asset.findUniqueOrThrow({ where: { id }, include });
}

assets.post("/:id/approve", can("media.approve"), ah(async (req, res) => {
  const { note, main } = reviewBody.parse(req.body ?? {});
  const a = await get(String(req.params.id));
  if (a.status !== "PENDING" && a.status !== "REJECTED") throw new HttpError(409, `Cannot approve a ${a.status} asset`);
  if (!a.filePath) throw new HttpError(409, "Asset has no file");
  if (a.needId) {
    await db.asset.update({ where: { id: a.id }, data: { status: "APPROVED", publishedAt: new Date(), error: null, ...noteData(note) } });
    if (main) await setMain(a.id);
    else await ensureMain(a.productId, a.needId, a.kind);
    res.json(await changed(a.id));
    return;
  }
  const mediaId = await publishMedia({
    storeId: a.storeId,
    productId: a.productId,
    kind: a.kind as "IMAGE" | "VIDEO",
    filePath: a.filePath,
    alt: a.title || a.prompt,
  });
  await db.asset.update({
    where: { id: a.id },
    data: { status: "APPROVED", shopifyMediaId: mediaId, publishedAt: new Date(), error: null, ...noteData(note) },
  });
  res.json(await changed(a.id));
}));

/** Rejects an item with the reason. The portal then asks for a better prompt (improve-prompt). */
assets.post("/:id/reject", can("media.approve"), ah(async (req, res) => {
  const { note } = reviewBody.parse(req.body ?? {});
  if (!note) throw new HttpError(400, "Say what is wrong with it first");
  const a = await get(String(req.params.id));
  if (a.status !== "PENDING") throw new HttpError(409, `Cannot reject a ${a.status} asset`);
  await db.asset.update({ where: { id: a.id }, data: { status: "REJECTED", ...noteData(note) } });
  res.json(await changed(a.id));
}));

/**
 * Rewrites a rejected item's prompt from the reviewer's comment and saves it as its next prompt.
 * Text only: no image or video is made. Separate from reject, so a failed rewrite never loses the review.
 */
assets.post("/:id/improve-prompt", can("media.approve"), improveLimiter, ah(async (req, res) => {
  const a = await db.asset.findUnique({ where: { id: String(req.params.id) }, include: { product: true, need: true } });
  if (!a) throw new HttpError(404, "Asset not found");
  if (a.status !== "REJECTED") throw new HttpError(409, "Only a rejected item's prompt is improved from its comment");
  if (!a.reviewNote.trim()) throw new HttpError(400, "Say what is wrong with it first");
  await db.asset.update({ where: { id: a.id }, data: { nextPrompt: await improvePrompt(a) } });
  res.json(await changed(a.id));
}));

/** Makes an approved need item the main one Noor shows for its need. */
assets.post("/:id/main", can("media.approve"), ah(async (req, res) => {
  await setMain(String(req.params.id));
  res.json(await changed(String(req.params.id)));
}));

/** Takes an approved item back to review (and off the Shopify gallery if it is there). */
assets.post("/:id/unpublish", can("media.approve"), ah(async (req, res) => {
  const a = await get(String(req.params.id));
  if (a.status !== "APPROVED") throw new HttpError(409, "Asset is not approved");
  if (a.shopifyMediaId) await unpublishMedia(a.storeId, a.shopifyMediaId);
  await db.asset.update({ where: { id: a.id }, data: { status: "PENDING", shopifyMediaId: null, publishedAt: null, isMain: false, previewAt: null } });
  await ensureMain(a.productId, a.needId, a.kind);
  res.json(await changed(a.id));
}));

/** Edits the chat card title, the prompt for the next version (at any status) and the review note. */
assets.patch("/:id", can("media.edit"), ah(async (req, res) => {
  const b = z
    .object({ title: z.string().trim().max(80), nextPrompt: z.string().trim().max(4000), reviewNote: z.string().trim().max(1000) })
    .partial()
    .parse(req.body);
  const a = await get(String(req.params.id));
  await db.asset.update({ where: { id: a.id }, data: b });
  res.json(await changed(a.id));
}));

/**
 * Deletes an item. Items on the Shopify gallery must be unpublished first; an approved need item
 * (never on Shopify) can be deleted directly, and the next approved one becomes main.
 * The file stays in the Library, unlinked.
 */
assets.delete("/:id", can("media.delete"), ah(async (req, res) => {
  const a = await get(String(req.params.id));
  if (a.shopifyMediaId) throw new HttpError(409, "Unpublish it from Shopify before deleting");
  if (a.status === "QUEUED" || a.status === "GENERATING") throw new HttpError(409, "Wait until it finishes generating");
  await db.asset.delete({ where: { id: a.id } });
  await ensureMain(a.productId, a.needId, a.kind);
  contentChanged();
  res.json({ ok: true });
}));
