// Admin: chatbot settings per store, live preview, conversation log.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { chat, getChatbot, newPublicKey } from "../lib/chat.js";
import { gql, storeCreds } from "../lib/shopify.js";
import { env } from "../lib/env.js";
import { designSchema, readDesign } from "../lib/design.js";
import { pageQuery, paged, skipTake } from "../lib/paging.js";
import { reactionCounts } from "./assets.js";
import { can } from "../lib/permissions.js";

export const chatbot = Router();

async function store(id: string) {
  const s = await db.store.findUnique({ where: { id } });
  if (!s) throw new HttpError(404, "Store not found");
  return s;
}

chatbot.get("/store/:storeId", can("chatbot.view"), ah(async (req, res) => {
  const s = await store(String(req.params.storeId));
  let bot = await getChatbot(s.id);
  // First visit: add the storefront's primary (custom) domain to the allowed origins.
  if (!bot.origins) {
    try {
      const d = await gql<{ shop: { primaryDomain: { url: string } } }>(
        await storeCreds(s.id),
        "{ shop { primaryDomain { url } } }",
      );
      const url = d.shop.primaryDomain.url.replace(/\/+$/, "");
      if (url !== `https://${s.shopDomain}`) bot = await db.chatbot.update({ where: { storeId: s.id }, data: { origins: url } });
    } catch {
      /* store unreachable; admin can add the domain by hand */
    }
  }
  res.json({ ...bot, design: readDesign(bot.design), shopDomain: s.shopDomain, widgetSrc: `${env.publicApiUrl}/api/public/widget.js` });
}));

chatbot.put("/store/:storeId", can("chatbot.edit"), ah(async (req, res) => {
  const s = await store(String(req.params.storeId));
  const b = z
    .object({
      enabled: z.boolean(),
      name: z.string().trim().min(1).max(40),
      greeting: z.string().trim().min(1).max(300),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      instructions: z.string().max(4000),
      origins: z
        .string()
        .max(1000)
        .refine((v) => v.split(",").map((o) => o.trim()).filter(Boolean).every((o) => /^https:\/\/[^/\s]+\/?$/.test(o)), {
          message: "Origins must look like https://shop.example.com",
        }),
      design: designSchema.optional(),
    })
    .parse(req.body);
  const current = await getChatbot(s.id);
  const { design, ...rest } = b;
  const saved = await db.chatbot.update({
    where: { storeId: s.id },
    data: { ...rest, design: JSON.stringify(design ?? readDesign(current.design)) },
  });
  res.json({ ...saved, design: readDesign(saved.design) });
}));

chatbot.post("/store/:storeId/rotate-key", can("chatbot.edit"), ah(async (req, res) => {
  const s = await store(String(req.params.storeId));
  await getChatbot(s.id);
  res.json(await db.chatbot.update({ where: { storeId: s.id }, data: { publicKey: newPublicKey() } }));
}));

/** Portal preview: same engine as the storefront, works even while the bot is off. */
chatbot.post("/store/:storeId/preview", can("chatbot.test"), ah(async (req, res) => {
  const s = await store(String(req.params.storeId));
  const b = z
    .object({
      message: z.string().trim().min(1).max(1000),
      conversationId: z.string().max(40).optional(),
      productId: z.string().max(255).optional(),
    })
    .parse(req.body);
  res.json(await chat({ storeId: s.id, source: "PREVIEW", ...b }));
}));

chatbot.get("/conversations", can("conversations.view"), ah(async (req, res) => {
  const q = z
    .object({ storeId: z.string().optional(), source: z.enum(["WIDGET", "PREVIEW", ""]).optional(), q: z.string().max(100).optional() })
    .and(pageQuery)
    .parse(req.query);
  const where = {
    storeId: q.storeId || undefined,
    source: q.source || undefined,
    ...(q.q ? { messages: { some: { content: { contains: q.q, mode: "insensitive" as const } } } } : {}),
  };
  const [rows, total] = await Promise.all([
    db.conversation.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      ...skipTake(q),
      include: {
        store: { select: { name: true } },
        _count: { select: { messages: true } },
        messages: { where: { role: "user" }, orderBy: { createdAt: "asc" }, take: 1, select: { content: true } },
      },
    }),
    db.conversation.count({ where }),
  ]);
  res.json(
    paged(
      rows.map((c) => ({
        id: c.id,
        storeName: c.store.name,
        source: c.source,
        productId: c.productId,
        messageCount: c._count.messages,
        firstMessage: c.messages[0]?.content ?? "",
        updatedAt: c.updatedAt,
      })),
      total,
      q,
    ),
  );
}));

chatbot.get("/conversations/:id", can("conversations.view"), ah(async (req, res) => {
  const c = await db.conversation.findUnique({
    where: { id: String(req.params.id) },
    include: { messages: { orderBy: { createdAt: "asc" } }, store: { select: { name: true, shopDomain: true } } },
  });
  if (!c) throw new HttpError(404, "Conversation not found");
  const product = c.productId ? await db.product.findUnique({ where: { id: c.productId }, select: { title: true } }) : null;
  const reactions = await reactionCounts({ messageId: { in: c.messages.map((m) => m.id) } });
  res.json({
    ...c,
    productTitle: product?.title ?? null,
    messages: c.messages.map((m) => ({ ...m, cards: JSON.parse(m.cards), reactions: reactions.get(m.id) ?? {} })),
  });
}));

chatbot.delete("/conversations/:id", can("conversations.delete"), ah(async (req, res) => {
  await db.conversation.delete({ where: { id: String(req.params.id) } });
  res.json({ ok: true });
}));

chatbot.post("/messages/:id/rate", can("conversations.edit"), ah(async (req, res) => {
  const { rating } = z.object({ rating: z.union([z.literal(1), z.literal(-1), z.null()]) }).parse(req.body);
  res.json(await db.chatMessage.update({ where: { id: String(req.params.id) }, data: { rating } }));
}));

/** Turns a shopper question + (optionally corrected) answer into a training example. */
chatbot.post("/messages/:id/to-training", can("conversations.edit"), ah(async (req, res) => {
  const { answer } = z.object({ answer: z.string().trim().min(2).max(4000).optional() }).parse(req.body);
  const m = await db.chatMessage.findUnique({ where: { id: String(req.params.id) } });
  if (!m || m.role !== "assistant") throw new HttpError(404, "Assistant message not found");
  const q = await db.chatMessage.findFirst({
    where: { conversationId: m.conversationId, role: "user", createdAt: { lte: m.createdAt } },
    orderBy: { createdAt: "desc" },
  });
  if (!q) throw new HttpError(409, "No question found for this reply");
  res.status(201).json(await db.trainingExample.create({ data: { question: q.content, answer: answer ?? m.content } }));
}));
