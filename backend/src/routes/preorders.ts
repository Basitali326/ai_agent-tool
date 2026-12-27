// Pre-orders from Noor's chat and from the product page form, for the admin portal. The team confirms each one by
// WhatsApp or email and makes the Shopify order by hand; nothing here writes to Shopify.
import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { pageQuery, paged, skipTake } from "../lib/paging.js";
import { preorderCard, uaeMobile } from "../lib/noor.js";
import { can } from "../lib/permissions.js";

export const preorders = Router();

// DRAFT = Noor's summary the shopper has not sent yet. REQUESTED = new, waiting for the team. ORDERED = Shopify order made.
const STATUS = ["DRAFT", "REQUESTED", "CONFIRMED", "ORDERED", "DONE", "CANCELLED"] as const;

type Row = NonNullable<Awaited<ReturnType<typeof db.preOrder.findUnique>>>;
const row = (r: Row) => ({
  ...preorderCard(r), conversationId: r.conversationId, source: r.source, language: r.language, shopifyOrder: r.shopifyOrder,
  notes: r.notes, createdAt: r.createdAt, confirmedAt: r.confirmedAt,
});

/** Search by request number (Q-1002), customer, mobile (any format), email, piece, address or Shopify order number. */
async function searchWhere(q: string): Promise<Prisma.PreOrderWhereInput> {
  const has = { contains: q, mode: "insensitive" as const };
  const or: Prisma.PreOrderWhereInput[] = [
    { customerName: has }, { email: has }, { productTitle: has }, { area: has }, { shopifyOrder: has }, { phone: { contains: q } },
  ];
  const number = q.match(/^q-?\s*(\d{4,9})$/i)?.[1] ?? (/^\d{4}$/.test(q) ? q : null);
  if (number && Number(number) > 1000) or.push({ number: Number(number) - 1000 });
  const full = uaeMobile(q);
  if (full) or.push({ phone: full });
  // Part of a mobile number, typed without the spaces it is stored with.
  const digits = q.replace(/\D/g, "").replace(/^0+/, "");
  if (!full && digits.length >= 4 && /^[\d\s+()-]+$/.test(q)) {
    const like = `%${digits}%`;
    const ids = await db.$queryRaw<{ id: string }[]>`SELECT "id" FROM "PreOrder" WHERE regexp_replace("phone", '[^0-9]', '', 'g') LIKE ${like} LIMIT 500`;
    or.push({ id: { in: ids.map((r) => r.id) } });
  }
  return { OR: or };
}

preorders.get("/", can("preorders.view"), ah(async (req, res) => {
  const q = z
    .object({ storeId: z.string().optional(), status: z.enum([...STATUS, ""]).optional(), q: z.string().trim().max(100).optional() })
    .and(pageQuery)
    .parse(req.query);
  const where = { ...(q.storeId ? { storeId: q.storeId } : {}), ...(q.status ? { status: q.status } : {}), ...(q.q ? await searchWhere(q.q) : {}) };
  const [rows, total, counts] = await Promise.all([
    db.preOrder.findMany({ where, orderBy: { createdAt: "desc" }, ...skipTake(q) }),
    db.preOrder.count({ where }),
    db.preOrder.groupBy({ by: ["status"], where: q.storeId ? { storeId: q.storeId } : {}, _count: { _all: true } }),
  ]);
  res.json({
    ...paged(
      rows.map(row),
      total,
      q,
    ),
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
  });
}));

/** For the badge in the menu. */
preorders.get("/new-count", can("preorders.view"), ah(async (_req, res) => {
  res.json({ count: await db.preOrder.count({ where: { status: "REQUESTED" } }) });
}));

/** One pre-order, with its product photo and the store it belongs to. */
preorders.get("/:id", can("preorders.view"), ah(async (req, res) => {
  const p = await db.preOrder.findUnique({ where: { id: String(req.params.id) }, include: { store: { select: { shopDomain: true } } } });
  if (!p) throw new HttpError(404, "Pre-order not found");
  const product = p.productId
    ? await db.product.findFirst({ where: { id: p.productId, storeId: p.storeId }, select: { handle: true, imageUrl: true } })
    : null;
  res.json({ ...row(p), shopDomain: p.store.shopDomain, product });
}));

preorders.patch("/:id", can("preorders.edit"), ah(async (req, res) => {
  const b = z
    .object({
      status: z.enum(STATUS).optional(),
      price: z.string().trim().max(60).optional(), // what the team agreed with the shopper, e.g. "AED 850"
      shopifyOrder: z.string().trim().max(30).optional(),
    })
    .parse(req.body);
  const p = await db.preOrder.findUnique({ where: { id: String(req.params.id) } });
  if (!p) throw new HttpError(404, "Not found");
  if (b.status === "ORDERED" && !(b.shopifyOrder ?? p.shopifyOrder)) throw new HttpError(400, "Add the Shopify order number first");
  const saved = await db.preOrder.update({
    where: { id: p.id },
    data: { ...b, ...(b.status === "CONFIRMED" && !p.confirmedAt ? { confirmedAt: new Date() } : {}) },
  });
  res.json(preorderCard(saved));
}));
