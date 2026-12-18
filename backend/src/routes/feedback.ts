// Shopper reactions from the storefront chat, for the admin portal.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah } from "../lib/http.js";
import { pageQuery, paged, skipTake } from "../lib/paging.js";
import { can } from "../lib/permissions.js";

export const feedback = Router();

feedback.get("/", can("feedback.view"), ah(async (req, res) => {
  const q = z
    .object({
      storeId: z.string().optional(),
      productId: z.string().optional(),
      target: z.enum(["media", "reply", ""]).default(""),
      reaction: z.string().optional(),
    })
    .and(pageQuery)
    .parse(req.query);
  const where = {
    ...(q.storeId ? { storeId: q.storeId } : {}),
    ...(q.reaction ? { reaction: q.reaction } : {}),
    ...(q.target === "media" ? { assetId: { not: null } } : q.target === "reply" ? { messageId: { not: null } } : {}),
    ...(q.productId
      ? { OR: [{ asset: { productId: q.productId } }, { message: { conversation: { productId: q.productId } } }] }
      : {}),
  };
  const [rows, total, totals] = await Promise.all([
    db.feedback.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      ...skipTake(q),
      include: {
        asset: { select: { id: true, kind: true, title: true, prompt: true, product: { select: { title: true } } } },
        message: { select: { id: true, content: true, conversationId: true } },
      },
    }),
    db.feedback.count({ where }),
    db.feedback.groupBy({ by: ["reaction"], where, _count: { _all: true } }),
  ]);
  res.json({
    ...paged(rows, total, q),
    totals: Object.fromEntries(totals.map((t) => [t.reaction, t._count._all])),
  });
}));
