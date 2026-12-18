// Pre-questions: tap-to-ask chips in the storefront chat. productId "" means the store's defaults,
// shown on products that have none of their own.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { can } from "../lib/permissions.js";

export const questions = Router();

const MAX_PER_PRODUCT = 8;

questions.get("/", can("chatbot.view", "products.view"), ah(async (req, res) => {
  const q = z.object({ storeId: z.string(), productId: z.string().default("") }).parse(req.query);
  res.json(
    await db.productQuestion.findMany({
      where: { storeId: q.storeId, productId: q.productId || null },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
  );
}));

const body = z.object({
  text: z.string().trim().min(2).max(120),
  textAr: z.string().trim().max(120).default(""),
});

questions.post("/", can("chatbot.edit"), ah(async (req, res) => {
  const b = body.and(z.object({ storeId: z.string(), productId: z.string().default("") })).parse(req.body);
  const productId = b.productId || null;
  if (productId && !(await db.product.findFirst({ where: { id: productId, storeId: b.storeId }, select: { id: true } })))
    throw new HttpError(404, "Product not found for this store");
  const count = await db.productQuestion.count({ where: { storeId: b.storeId, productId } });
  if (count >= MAX_PER_PRODUCT) throw new HttpError(409, `Up to ${MAX_PER_PRODUCT} questions each`);
  res.status(201).json(
    await db.productQuestion.create({ data: { storeId: b.storeId, productId, text: b.text, textAr: b.textAr, sortOrder: count } }),
  );
}));

questions.put("/:id", can("chatbot.edit"), ah(async (req, res) => {
  const b = body.parse(req.body);
  res.json(await db.productQuestion.update({ where: { id: String(req.params.id) }, data: b }));
}));

questions.delete("/:id", can("chatbot.edit"), ah(async (req, res) => {
  await db.productQuestion.delete({ where: { id: String(req.params.id) } });
  res.json({ ok: true });
}));

/** Saves a new order: ids top to bottom. */
questions.post("/reorder", can("chatbot.edit"), ah(async (req, res) => {
  const { ids } = z.object({ ids: z.array(z.string()).max(MAX_PER_PRODUCT) }).parse(req.body);
  await db.$transaction(ids.map((id, i) => db.productQuestion.update({ where: { id }, data: { sortOrder: i } })));
  res.json({ ok: true });
}));
