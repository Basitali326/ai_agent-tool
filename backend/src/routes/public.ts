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
import { readDesign } from "../lib/design.js";
import { env } from "../lib/env.js";
import { audioExt, transcribe } from "../lib/groq.js";
import { confirmPreorder, NOOR_NAME, NOOR_NAME_AR, orderNumber, preorderCard } from "../lib/noor.js";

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

/** Approved media only; anything else is a 404. */
publicApi.get("/media/:id", ah(async (req, res) => {
  const a = await db.asset.findUnique({ where: { id: String(req.params.id) } });
  if (!a?.filePath || a.status !== "APPROVED") throw new HttpError(404, "Not found");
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
async function guard(req: Request, res: Response): Promise<boolean> {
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
  if (!bot.enabled) throw new HttpError(403, "Chatbot is turned off");
  res.locals.bot = bot;
  return true;
}
const withBot = (req: Request, res: Response, next: NextFunction) =>
  guard(req, res).then((ok) => ok && next(), next);

publicApi.options("/chat/:key", withBot);
publicApi.options("/chat/:key/config", withBot);
publicApi.options("/chat/:key/product/:handle", withBot);
publicApi.options("/chat/:key/feedback", withBot);
publicApi.options("/chat/:key/transcribe", withBot);
publicApi.options("/chat/:key/preorder/confirm", withBot);

publicApi.get("/chat/:key/config", withBot, (_req, res) => {
  const bot: Bot = res.locals.bot;
  const design = readDesign(bot.design);
  if (bot.name === NOOR_NAME) {
    design.nameAr ||= NOOR_NAME_AR;
    design.greetingAr ||= "أهلاً، أنا نور، مصممتك الخاصة. لمن نختار اليوم؟";
  }
  res.json({ name: bot.name, greeting: bot.greeting, color: bot.color, design, voice: !!env.groqKey });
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
    const a = await db.asset.findFirst({ where: { id: b.assetId, storeId: bot.storeId, status: "APPROVED" }, select: { id: true } });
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
  if (!p) throw new HttpError(404, "Pre-order not found");
  const n = orderNumber(p.number);
  const ar = b.language === "ar";
  const requested = p.status === "REQUESTED";
  const reply = requested
    ? ar
      ? `تم إرسال طلب السعر ${n}. هذا ليس طلب شراء بعد: سيرسل لك فريقنا السعر عبر واتساب على ${p.phone} ويأخذ المقاسات، ولن نبدأ التفصيل قبل موافقتك على السعر.`
      : `Your price request ${n} is sent. This isn't an order yet: our team will send you the price on WhatsApp at ${p.phone} and take your measurements. Nothing is made until you agree to the price.`
    : ar
      ? `تم تأكيد طلبك المسبق ${n}. سيتواصل معك فريقنا عبر واتساب على ${p.phone} لتأكيد المقاسات. شكراً لك، ونتمنى أن تحبه!`
      : `Your pre-order ${n} is confirmed. Our team will message you on WhatsApp at ${p.phone} to take measurements. Thank you, I hope you love it!`;
  const cards = [preorderCard(p)];
  await db.chatMessage.create({ data: { conversationId: p.conversationId, role: "user", content: requested ? (ar ? "إرسال طلب السعر" : "Send price request") : ar ? "تأكيد" : "Confirm" } });
  const saved = await db.chatMessage.create({
    data: { conversationId: p.conversationId, role: "assistant", content: reply, cards: JSON.stringify(cards) },
  });
  res.json({ conversationId: p.conversationId, messageId: saved.id, reply, cards });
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
