import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { encrypt } from "../lib/crypto.js";
import { ah, HttpError } from "../lib/http.js";
import { pageQuery, paged, skipTake } from "../lib/paging.js";
import { fetchClientToken, storeCreds, syncProducts, testConnection } from "../lib/shopify.js";
import { syncStore } from "../lib/knowledge.js";
import { contentChanged } from "../lib/jobs.js";
import { can, signedIn } from "../lib/permissions.js";

export const stores = Router();

const domain = z
  .string()
  .trim()
  .toLowerCase()
  .transform((d) => d.replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
  .refine((d) => /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(d), "Use the store's xxx.myshopify.com domain");

const publicStore = { id: true, name: true, shopDomain: true, clientId: true, lastSyncAt: true, createdAt: true, _count: { select: { products: true } } } as const;

stores.get("/", signedIn, ah(async (_req, res) => {
  res.json(await db.store.findMany({ select: publicStore, orderBy: { createdAt: "asc" } }));
}));

// Either a legacy Admin API token, or a Dev Dashboard app's Client ID + secret.
const creds = z.union([
  z.object({
    token: z
      .string()
      .trim()
      .min(10)
      .refine((t) => !t.startsWith("shpss_"), "That is the Client secret, not an access token. Use the Client ID + secret option."),
  }),
  z.object({ clientId: z.string().trim().min(10), clientSecret: z.string().trim().min(10) }),
]);

/** Verifies credentials against Shopify and returns the fields to store. */
async function resolveCreds(shopDomain: string, c: z.infer<typeof creds>) {
  if ("token" in c) {
    await testConnection({ shopDomain, token: c.token });
    return { tokenEnc: encrypt(c.token), clientId: null, clientSecretEnc: null, tokenExpiresAt: null };
  }
  const t = await fetchClientToken(shopDomain, c.clientId, c.clientSecret);
  await testConnection({ shopDomain, token: t.token });
  return { tokenEnc: encrypt(t.token), clientId: c.clientId, clientSecretEnc: encrypt(c.clientSecret), tokenExpiresAt: t.expiresAt };
}

stores.post("/", can("stores.create"), ah(async (req, res) => {
  const b = z.object({ name: z.string().trim().min(1), shopDomain: domain }).and(creds).parse(req.body);
  if (await db.store.findUnique({ where: { shopDomain: b.shopDomain } })) throw new HttpError(409, "This store is already connected");
  const data = await resolveCreds(b.shopDomain, b);
  const s = await db.store.create({ data: { name: b.name, shopDomain: b.shopDomain, ...data }, select: publicStore });
  res.status(201).json(s);
}));

stores.patch("/:id", can("stores.edit"), ah(async (req, res) => {
  const b = z.object({ name: z.string().trim().min(1).optional() }).and(creds.optional()).parse(req.body);
  const existing = await db.store.findUnique({ where: { id: String(req.params.id) } });
  if (!existing) throw new HttpError(404, "Store not found");
  const c = "token" in b || "clientId" in b ? await resolveCreds(existing.shopDomain, b as z.infer<typeof creds>) : {};
  const s = await db.store.update({
    where: { id: existing.id },
    data: { ...(b.name ? { name: b.name } : {}), ...c },
    select: publicStore,
  });
  res.json(s);
}));

stores.delete("/:id", can("stores.delete"), ah(async (req, res) => {
  await db.store.delete({ where: { id: String(req.params.id) } });
  res.json({ ok: true });
}));

stores.post("/:id/test", can("stores.edit"), ah(async (req, res) => {
  res.json({ shopName: await testConnection(await storeCreds(String(req.params.id))) });
}));

stores.post("/:id/sync", can("stores.edit"), ah(async (req, res) => {
  const synced = await syncProducts(String(req.params.id));
  contentChanged(); // new and removed products show on the Content page at once
  res.json({ synced });
}));

/** Products + store info + policies + pages in one go (Knowledge page button; the daily cron does the same). */
stores.post("/:id/sync-all", can("stores.edit", "knowledge.create"), ah(async (req, res) => {
  res.json(await syncStore(String(req.params.id)));
}));

stores.get("/:id/products", can("products.view", "chatbot.view", "feedback.view", "media.view", "content.view"), ah(async (req, res) => {
  res.json(await db.product.findMany({ where: { storeId: String(req.params.id) }, orderBy: { title: "asc" } }));
}));

/** Products with media counts per status and pre-question counts, for the Products page. */
stores.get("/:id/catalog", can("products.view"), ah(async (req, res) => {
  const storeId = String(req.params.id);
  const q = z.object({ q: z.string().max(100).optional() }).and(pageQuery).parse(req.query);
  const where = { storeId, ...(q.q ? { title: { contains: q.q, mode: "insensitive" as const } } : {}) };
  const [products, total] = await Promise.all([
    db.product.findMany({ where, orderBy: { title: "asc" }, ...skipTake(q), include: { _count: { select: { questions: true } } } }),
    db.product.count({ where }),
  ]);
  const ids = products.map((p) => p.id);
  const groups = await db.asset.groupBy({ by: ["productId", "status"], where: { storeId, productId: { in: ids } }, _count: { _all: true } });
  const counts = new Map<string, Record<string, number>>();
  for (const g of groups) {
    const c = counts.get(g.productId) ?? {};
    c[g.status] = g._count._all;
    counts.set(g.productId, c);
  }
  res.json(
    paged(
      products.map(({ _count, ...p }) => ({ ...p, media: counts.get(p.id) ?? {}, questionCount: _count.questions })),
      total,
      q,
    ),
  );
}));
