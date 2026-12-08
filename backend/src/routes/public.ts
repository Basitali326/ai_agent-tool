// Public, unauthenticated endpoints used by the storefront widget.
// Chat calls are only accepted from the store's own domains (CORS allow-list per chatbot).
import { Router, type Request, type Response, type NextFunction } from "express";
import { fileURLToPath } from "node:url";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { sendStored } from "../lib/files.js";
import { chat } from "../lib/chat.js";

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
  sendStored(res, a.filePath, "public, max-age=86400");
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
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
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

publicApi.get("/chat/:key/config", withBot, (_req, res) => {
  const bot: Bot = res.locals.bot;
  res.json({ name: bot.name, greeting: bot.greeting, color: bot.color });
});

const limiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

publicApi.post("/chat/:key", limiter, withBot, ah(async (req, res) => {
  const bot: Bot = res.locals.bot;
  const b = z
    .object({
      message: z.string().trim().min(1).max(1000),
      conversationId: z.string().max(40).optional(),
      visitorId: z.string().max(64).optional(),
      productHandle: z.string().max(255).optional(),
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
  });
  res.json({ conversationId: r.conversationId, reply: r.reply, cards: r.cards });
}));
