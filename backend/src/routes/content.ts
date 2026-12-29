// Content: one page per product with its need-by-need images and videos (several per need, one main).
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { pageQuery, paged, skipTake } from "../lib/paging.js";
import { activeNeeds, claimKeyword, keywordTaken, MEDIA_PER_NEED, needPrompt } from "../lib/needs.js";
import { cached } from "../lib/cache.js";
import { contentChanged } from "../lib/jobs.js";
import { takeQuota } from "../lib/quota.js";
import { can } from "../lib/permissions.js";

export const content = Router();

// Filter tabs on the Content page. Every product is in exactly one, so the counts add up to "all":
// something to review, else something approved, else it still needs media.
const SHOW = {
  all: {},
  needs: { assets: { none: { status: { in: ["PENDING", "APPROVED"] } } } },
  waiting: { assets: { some: { status: "PENDING" } } },
  approved: { AND: [{ assets: { some: { status: "APPROVED" } } }, { assets: { none: { status: "PENDING" } } }] },
};
type Show = keyof typeof SHOW;

/** Synced products of a store with search and a status tab, their media counts and how many needs are live. */
content.get("/products", can("content.view"), ah(async (req, res) => {
  const q = z
    .object({ storeId: z.string(), q: z.string().trim().max(100).optional(), show: z.enum(["all", "needs", "waiting", "approved"]).default("all") })
    .and(pageQuery)
    .parse(req.query);
  const base = {
    storeId: q.storeId,
    ...(q.q
      ? { OR: [{ title: { contains: q.q, mode: "insensitive" as const } }, { handle: { contains: q.q, mode: "insensitive" as const } }, { tags: { contains: q.q, mode: "insensitive" as const } }] }
      : {}),
  };
  // Cached for 30 s per query; any media change clears it (lib/jobs.ts contentChanged).
  const body = await cached(`content:products:${JSON.stringify(q)}`, 30_000, async () => {
    const count = (show: Show) => db.product.count({ where: { AND: [base, SHOW[show]] } });
    const [rows, all, needs, waiting, approved, needsTotal] = await Promise.all([
      db.product.findMany({ where: { AND: [base, SHOW[q.show]] }, orderBy: { title: "asc" }, ...skipTake(q), select: { id: true, title: true, handle: true, imageUrl: true, price: true, status: true, productType: true } }),
      count("all"),
      count("needs"),
      count("waiting"),
      count("approved"),
      activeNeeds().then((n) => n.length),
    ]);
    const tabs: Record<Show, number> = { all, needs, waiting, approved };
    const productId = { in: rows.map((r) => r.id) };
    const [counts, live] = await Promise.all([
      db.asset.groupBy({ by: ["productId", "status"], where: { productId }, _count: { _all: true } }),
      // One row per product + need that has a main image or video, the same rule as the product page.
      db.asset.groupBy({ by: ["productId", "needId"], where: { productId, isMain: true, need: { active: true } } }),
    ]);
    const media = (id: string) => Object.fromEntries(counts.filter((c) => c.productId === id).map((c) => [c.status, c._count._all]));
    const items = rows.map((r) => ({ ...r, media: media(r.id), needsLive: live.filter((l) => l.productId === r.id).length }));
    return { ...paged(items, tabs[q.show], q), counts: tabs, needsTotal };
  });
  res.json(body);
}));

const assetSelect = {
  id: true, kind: true, status: true, title: true, keyword: true, needId: true, source: true, prompt: true,
  filePath: true, error: true, shopifyMediaId: true, createdAt: true, productId: true, model: true,
  isMain: true, reviewNote: true, nextPrompt: true, jobInput: true, need: { select: { label: true } },
} as const;

const ORDER: Record<string, number> = { APPROVED: 0, PENDING: 1, GENERATING: 2, QUEUED: 2, REJECTED: 3, FAILED: 4 };
/** Main first, then approved, waiting, being made, rejected, failed; newest first within each. */
const byShowOrder = <T extends { isMain: boolean; status: string; createdAt: Date }>(a: T, b: T) =>
  Number(b.isMain) - Number(a.isMain) || (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || b.createdAt.getTime() - a.createdAt.getTime();

/** A product by its Shopify handle (the URL slug), its needs with their media, and media without a need. */
content.get("/products/:handle", can("content.view"), ah(async (req, res) => {
  const { storeId } = z.object({ storeId: z.string().optional() }).parse(req.query);
  const product = await db.product.findFirst({
    where: { handle: String(req.params.handle), ...(storeId ? { storeId } : {}) },
    include: { store: { select: { id: true, name: true, shopDomain: true } } },
  });
  if (!product) throw new HttpError(404, "Product not found. Sync the store first.");
  const [needs, assets, libraryCount] = await Promise.all([
    activeNeeds(),
    db.asset.findMany({ where: { productId: product.id }, orderBy: { createdAt: "desc" }, select: assetSelect }),
    db.mediaFile.count({ where: { productId: product.id } }),
  ]);
  const forNeed = (needId: string, kind: string) => assets.filter((a) => a.needId === needId && a.kind === kind).sort(byShowOrder);
  res.json({
    product,
    libraryCount,
    perNeed: MEDIA_PER_NEED,
    needs: needs.map((n) => ({
      ...n,
      images: forNeed(n.id, "IMAGE"),
      videos: forNeed(n.id, "VIDEO"),
      // The edit screen starts from these when a need has no AI version yet.
      prompts: { IMAGE: needPrompt(n, product, "", "IMAGE"), VIDEO: needPrompt(n, product, "", "VIDEO") },
    })),
    // Studio media without a need, plus need media whose need was switched off.
    other: assets.filter((a) => !a.needId || !needs.some((n) => n.id === a.needId)),
  });
}));

/** Library-first: uses an image or video already in the Library for this product (and need). No new file is made. */
content.post("/from-library", can("media.upload"), ah(async (req, res) => {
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
  await takeQuota(req.user?.id, "UPLOAD");
  const asset = await db.asset
    .create({
      data: {
        kind, source: file.source === "AI" ? "AI" : "UPLOAD", storeId: product.storeId, productId: product.id,
        title: b.title || need?.label || file.name.slice(0, 80), prompt: file.alt || file.name, model: "library",
        status: "PENDING", filePath: file.location, needId: need?.id ?? null, keyword, createdById: req.user?.id ?? null,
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
  contentChanged();
  res.status(201).json(asset);
}));
