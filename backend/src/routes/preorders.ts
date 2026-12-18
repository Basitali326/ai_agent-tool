// Pre-orders that Noor prepared in the storefront chat, for the admin portal.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { pageQuery, paged, skipTake } from "../lib/paging.js";
import { preorderCard } from "../lib/noor.js";
import { can } from "../lib/permissions.js";

export const preorders = Router();

// REQUESTED = shopper sent a price request (no catalogue price); the team quotes on WhatsApp, then marks it CONFIRMED.
const STATUS = ["DRAFT", "REQUESTED", "CONFIRMED", "DONE", "CANCELLED"] as const;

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
      rows.map((r) => ({ ...preorderCard(r), conversationId: r.conversationId, notes: r.notes, createdAt: r.createdAt, confirmedAt: r.confirmedAt })),
      total,
      q,
    ),
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
  });
}));

preorders.patch("/:id", can("preorders.edit"), ah(async (req, res) => {
  const b = z.object({ status: z.enum(STATUS) }).parse(req.body);
  const p = await db.preOrder.findUnique({ where: { id: String(req.params.id) } });
  if (!p) throw new HttpError(404, "Not found");
  const saved = await db.preOrder.update({
    where: { id: p.id },
    data: { status: b.status, ...(b.status === "CONFIRMED" && !p.confirmedAt ? { confirmedAt: new Date() } : {}) },
  });
  res.json(preorderCard(saved));
}));
