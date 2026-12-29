// Public, unauthenticated endpoints used by the storefront widget.
// Chat calls are only accepted from the store's own domains (CORS allow-list per chatbot).
import express, { Router, type Request, type Response, type NextFunction } from "express";
import { fileURLToPath } from "node:url";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { sendStored } from "../lib/files.js";
import { chat } from "../lib/chat.js";
import { advance } from "../lib/jobs.js";
import { shownToShoppers } from "../lib/needMedia.js";
import { SHOPPERS } from "../lib/quota.js";
import { readDesign } from "../lib/design.js";
import { env } from "../lib/env.js";
import { audioExt } from "../lib/groq.js";
import { transcribe, voiceReady } from "../lib/voice.js";
import { confirmPreorder, createWebPreorder, NOOR_NAME, NOOR_NAME_AR, orderNumber, preorderCard } from "../lib/noor.js";

export const publicApi = Router();

// The widget is loaded and called from other sites (the storefront).
publicApi.use((_req, res, next) => {
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
});

publicApi.get("/widget.js", (_req, res) => {
  // Relative to this module (src/routes or dist/routes), not the working directory.
  res.sendFile(fileURLToPath(new URL("../../public/widget.js", import.meta.url)), {
    headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });
});

/** Approved media, and AI previews that passed the check; anything else is a 404. */
publicApi.get("/media/:id", ah(async (req, res) => {
  const a = await db.asset.findFirst({ where: { id: String(req.params.id), ...shownToShoppers } });
  if (!a?.filePath) throw new HttpError(404, "Not found");
  // A preview can be rejected at any time, so it is not cached.
  if (a.status !== "APPROVED") return sendStored(res, a.filePath, "no-store");
  // Browsers keep it a day; the CDN keeps it an hour so an unpublished item disappears soon.
  sendStored(res, a.filePath, "public, max-age=86400, s-maxage=3600, stale-while-revalidate=600");
}));

export const allowedOrigins = (shopDomain: string, extra: string) => [
  `https://${shopDomain}`,
  ...extra.split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean),
];

type Bot = NonNullable<Awaited<ReturnType<typeof loadBot>>>;
const loadBot = (key: string) => db.chatbot.findUnique({ where: { publicKey: key }, include: { store: true } });

// Resolves the chatbot by public key and enforces enabled + origin + CORS.
async function guard(req: Request, res: Response, needsChat = true): Promise<boolean> {
  const bot = await loadBot(String(req.params.key));
  if (!bot) throw new HttpError(404, "Unknown chatbot");
  const origin = req.get("origin");
  if (!origin || !allowedOrigins(bot.store.shopDomain, bot.origins).includes(origin))
    throw new HttpError(403, "This site is not allowed to use this chatbot");
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Chat-Language");
  res.setHeader("Vary", "Origin");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return false;
  }
  if (needsChat && !bot.enabled) throw new HttpError(403, "Chatbot is turned off");
  res.locals.bot = bot;
  return true;
}
const withBot = (req: Request, res: Response, next: NextFunction) =>
  guard(req, res).then((ok) => ok && next(), next);
/** Same checks, but for store features that don't need the chat to be on. */
const withStore = (req: Request, res: Response, next: NextFunction) =>
  guard(req, res, false).then((ok) => ok && next(), next);

publicApi.options("/chat/:key", withBot);
publicApi.options("/chat/:key/config", withBot);
publicApi.options("/chat/:key/product/:handle", withBot);
publicApi.options("/chat/:key/feedback", withBot);
publicApi.options("/chat/:key/transcribe", withBot);
publicApi.options("/chat/:key/preview/:id", withBot);
publicApi.options("/chat/:key/preorder/confirm", withBot);
publicApi.options("/chat/:key/preorder", withStore);

publicApi.get("/chat/:key/config", withBot, (_req, res) => {
  const bot: Bot = res.locals.bot;
  const design = readDesign(bot.design);
  if (bot.name === NOOR_NAME) {
    design.nameAr ||= NOOR_NAME_AR;
    design.greetingAr ||= "أهلاً، أنا نور، مصممتك الخاصة. لمن نختار اليوم؟";
  }
  res.json({ name: bot.name, greeting: bot.greeting, color: bot.color, design, voice: voiceReady() });
});

/** What the chat shows for the product page the shopper is on: pre-questions and approved media.
 * Media made for a functional need is left out: Noor shows it only when the shopper asks about that need. */
publicApi.get("/chat/:key/product/:handle", withBot, ah(async (req, res) => {
  const bot: Bot = res.locals.bot;
  const product = await db.product.findFirst({
    where: { storeId: bot.storeId, handle: String(req.params.handle) },
    select: { id: true, title: true, handle: true, price: true, imageUrl: true },
  });
  const order = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }];
  let questions = product
    ? await db.productQuestion.findMany({ where: { storeId: bot.storeId, productId: product.id }, orderBy: order })
    : [];
  if (!questions.length)
    questions = await db.productQuestion.findMany({ where: { storeId: bot.storeId, productId: null }, orderBy: order });
  const media = product
    ? await db.asset.findMany({
        where: { storeId: bot.storeId, productId: product.id, status: "APPROVED", needId: null },
        orderBy: [{ kind: "desc" }, { createdAt: "desc" }], // videos first
        take: 8,
      })
    : [];
  res.setHeader("Cache-Control", "public, max-age=60");
  res.json({
    product,
    questions: questions.map((q) => ({ id: q.id, text: q.text, textAr: q.textAr })),
    media: media.map((a) => ({ id: a.id, kind: a.kind, title: a.title, url: `/api/public/media/${a.id}` })),
  });
}));

const feedbackLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });

/** Shopper reaction on a reply or a video/image. reaction null removes it. */
publicApi.post("/chat/:key/feedback", feedbackLimiter, withBot, ah(async (req, res) => {
  const bot: Bot = res.locals.bot;
  const b = z
    .object({
      visitorId: z.string().min(4).max(64),
      reaction: z.enum(["love", "like", "meh", "dislike"]).nullable(),
      assetId: z.string().max(40).optional(),
      messageId: z.string().max(40).optional(),
    })
    .refine((v) => !!v.assetId !== !!v.messageId, "Send assetId or messageId")
    .parse(req.body);
  if (b.assetId) {
    const a = await db.asset.findFirst({ where: { id: b.assetId, storeId: bot.storeId, ...shownToShoppers }, select: { id: true } });
    if (!a) throw new HttpError(404, "Not found");
  } else {
    const m = await db.chatMessage.findFirst({
      where: { id: b.messageId, role: "assistant", conversation: { storeId: bot.storeId } },
      select: { id: true },
    });
    if (!m) throw new HttpError(404, "Not found");
  }
  const target = b.assetId ? { assetId: b.assetId } : { messageId: b.messageId };
  const existing = await db.feedback.findFirst({ where: { storeId: bot.storeId, visitorId: b.visitorId, ...target } });
  if (b.reaction === null) {
    if (existing) await db.feedback.delete({ where: { id: existing.id } });
  } else if (existing) {
    await db.feedback.update({ where: { id: existing.id }, data: { reaction: b.reaction } });
  } else {
    await db.feedback.create({ data: { storeId: bot.storeId, visitorId: b.visitorId, reaction: b.reaction, ...target } });
  }
  res.json({ ok: true });
}));

const previewLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });

/** The widget asks this every few seconds while an AI preview is being made: making, ready or none. */
publicApi.get("/chat/:key/preview/:id", previewLimiter, withBot, ah(async (req, res) => {
  const bot: Bot = res.locals.bot;
  const id = String(req.params.id);
  let a = await db.asset.findFirst({ where: { id, storeId: bot.storeId, createdById: SHOPPERS }, select: { status: true, previewAt: true } });
  if (a && (a.status === "QUEUED" || a.status === "GENERATING")) a = await advance(id); // restarts a lost job
  const making = a?.status === "QUEUED" || a?.status === "GENERATING";
  const ready = a?.status === "APPROVED" || (a?.status === "PENDING" && !!a.previewAt);
  res.setHeader("Cache-Control", "no-store");
  res.json({ state: making ? "making" : ready ? "ready" : "none" });
}));

const limiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

publicApi.post("/chat/:key", limiter, withBot, ah(async (req, res) => {
  const bot: Bot = res.locals.bot;
  const b = z
    .object({
      message: z.string().trim().min(1).max(1000),
      conversationId: z.string().max(40).optional(),
      visitorId: z.string().max(64).optional(),
      productHandle: z.string().max(255).optional(),
      // What the shopper has selected on the page (read by the widget). Untrusted, so kept small.
      productContext: z
        .object({
          variant: z.string().max(120).optional(),
          options: z.record(z.string().max(40), z.string().max(80)).optional(),
          price: z.string().max(40).optional(),
          available: z.boolean().optional(),
        })
        .optional(),
      language: z.enum(["en", "ar"]).optional(),
    })
    .parse(req.body);
  const product = b.productHandle
    ? await db.product.findFirst({ where: { storeId: bot.storeId, handle: b.productHandle }, select: { id: true } })
    : null;
  const r = await chat({
    storeId: bot.storeId,
    source: "WIDGET",
    conversationId: b.conversationId,
    visitorId: b.visitorId,
    productId: product?.id,
    message: b.message,
    selection: b.productContext,
    language: b.language,
  });
  res.json({ conversationId: r.conversationId, messageId: r.messageId, reply: r.reply, cards: r.cards });
}));

/** The Confirm button on a pre-order summary card. Only the shopper (same browser) who got the summary can confirm it. */
publicApi.post("/chat/:key/preorder/confirm", limiter, withBot, ah(async (req, res) => {
  const bot: Bot = res.locals.bot;
  const b = z
    .object({ id: z.string().min(1).max(40), visitorId: z.string().min(4).max(64), language: z.enum(["en", "ar"]).optional() })
    .parse(req.body);
  const p = await confirmPreorder({ id: b.id, storeId: bot.storeId, visitorId: b.visitorId });
  if (!p?.conversationId) throw new HttpError(404, "Pre-order not found");
  const n = orderNumber(p.number);
  const ar = b.language === "ar";
  const reply = ar
    ? `تم إرسال طلبك المسبق ${n}. هذا ليس طلب شراء نهائياً بعد: سيؤكد لك فريقنا السعر والتفاصيل عبر واتساب على ${p.phone} أو بالبريد الإلكتروني، ولن نبدأ التفصيل قبل موافقتك.`
    : `Your pre-order request ${n} is sent. This isn't a final order yet: our team will confirm the price and details with you on WhatsApp at ${p.phone} or by email. Nothing is made until you agree.`;
  const cards = [preorderCard(p)];
  await db.chatMessage.create({ data: { conversationId: p.conversationId, role: "user", content: ar ? "إرسال الطلب" : "Send request" } });
  const saved = await db.chatMessage.create({
    data: { conversationId: p.conversationId, role: "assistant", content: reply, cards: JSON.stringify(cards) },
  });
  res.json({ conversationId: p.conversationId, messageId: saved.id, reply, cards });
}));

const preorderLimiter = rateLimit({ windowMs: 10 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false });
const EMIRATES = ["Abu Dhabi", "Dubai", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"] as const;

/** The Pre-order form on the store's product pages. Works even when the chat is turned off. */
publicApi.post("/chat/:key/preorder", preorderLimiter, withStore, ah(async (req, res) => {
  const bot: Bot = res.locals.bot;
  const b = z
    .object({
      productHandle: z.string().min(1).max(255),
      variant: z.string().max(80).default(""),
      quantity: z.number().int().min(1).max(20).default(1),
      name: z.string().max(80),
      phone: z.string().max(30),
      email: z.string().max(120),
      address: z.string().max(200),
      emirate: z.enum(EMIRATES),
      size: z.string().max(60).default(""),
      notes: z.string().max(500).default(""),
      language: z.enum(["en", "ar"]).default("en"),
      website: z.string().max(200).default(""), // hidden field: only bots fill it
    })
    .parse(req.body);
  if (b.website) throw new HttpError(400, "Not sent");
  const r = await createWebPreorder(bot.storeId, b);
  if (r.fields) {
    res.status(422).json({ error: "Check the highlighted details", fields: r.fields });
    return;
  }
  res.status(201).json({ number: orderNumber(r.row.number) });
}));

// Voice input: the widget posts the recorded clip as the raw body (Content-Type audio/*) and gets the transcript,
// which it then sends through /chat like a typed message. Clips are capped at about a minute by the widget.
const voiceLimiter = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: true, legacyHeaders: false });
const audioBody = express.raw({ type: (req) => !!audioExt(String(req.headers["content-type"] ?? "")), limit: "4mb" });

publicApi.post("/chat/:key/transcribe", voiceLimiter, withBot, audioBody, ah(async (req, res) => {
  const audio = req.body;
  if (!Buffer.isBuffer(audio) || audio.length < 1000) throw new HttpError(400, "No audio received");
  const uiLang = req.get("x-chat-language") === "ar" ? "ar" : "en";
  const r = await transcribe(audio, String(req.headers["content-type"]), uiLang);
  res.json({ text: r.text.slice(0, 1000), language: r.language });
}));
