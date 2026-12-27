// Pre-orders from Noor's chat and from the product page form, for the admin portal. The team confirms each one by
// WhatsApp or email and makes the Shopify order by hand; nothing here writes to Shopify.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { pageQuery, paged, skipTake } from "../lib/paging.js";
import { preorderCard } from "../lib/noor.js";
import { can } from "../lib/permissions.js";

export const preorders = Router();

// DRAFT = Noor's summary the shopper has not sent yet. REQUESTED = new, waiting for the team. ORDERED = Shopify order made.
const STATUS = ["DRAFT", "REQUESTED", "CONFIRMED", "ORDERED", "DONE", "CANCELLED"] as const;

preorders.get("/", can("preorders.view"), ah(async (req, res) => {
  const q = z
    .object({ storeId: z.string().optional(), status: z.enum([...STATUS, ""]).optional() })
    .and(pageQuery)
    .parse(req.query);
  const where = { ...(q.storeId ? { storeId: q.storeId } : {}), ...(q.status ? { status: q.status } : {}) };
  const [rows, total, counts] = await Promise.all([
    db.preOrder.findMany({ where, orderBy: { createdAt: "desc" }, ...skipTake(q) }),
    db.preOrder.count({ where }),
    db.preOrder.groupBy({ by: ["status"], where: q.storeId ? { storeId: q.storeId } : {}, _count: { _all: true } }),
  ]);
  res.json({
    ...paged(
      rows.map((r) => ({ ...preorderCard(r), conversationId: r.conversationId, source: r.source, language: r.language, shopifyOrder: r.shopifyOrder, notes: r.notes, createdAt: r.createdAt, confirmedAt: r.confirmedAt })),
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
