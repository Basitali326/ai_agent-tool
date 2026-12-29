// Cost guards for AI generation and uploads:
//  - a per-user limit per minute (in memory, per server instance: stops runaway clicks and loops);
//  - a per-user daily cap kept in the database (exact across instances), counted per Dubai day.
import type { NextFunction, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { db } from "./db.js";
import { HttpError } from "./http.js";

export type QuotaAction = "IMAGE" | "VIDEO" | "UPLOAD";

const num = (v: string | undefined, d: number) => (Number(v) > 0 ? Math.floor(Number(v)) : d);

/** Daily caps per user: DAILY_IMAGE_CAP, DAILY_VIDEO_CAP, DAILY_UPLOAD_CAP. */
export const DAILY_CAPS: Record<QuotaAction, number> = {
  IMAGE: num(process.env.DAILY_IMAGE_CAP, 60),
  VIDEO: num(process.env.DAILY_VIDEO_CAP, 15),
  UPLOAD: num(process.env.DAILY_UPLOAD_CAP, 300),
};

/** Today's date in Dubai, e.g. "2026-12-18". */
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date());

const userKey = (req: Request) => req.user?.id ?? req.ip ?? "anon";
const perMinute = (limit: number, what: string) =>
  rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: userKey,
    message: { error: `Too many ${what} in one minute. Wait a moment and try again.` },
  });

/** Generation requests per user per minute (GENERATE_PER_MINUTE, default 10). */
export const generateLimiter = perMinute(num(process.env.GENERATE_PER_MINUTE, 10), "generate requests");
/** Upload requests per user per minute (UPLOADS_PER_MINUTE, default 40). */
export const uploadLimiter = perMinute(num(process.env.UPLOADS_PER_MINUTE, 40), "uploads");

/** Prompt rewrites per user per minute (text only, but still an AI call). */
export const improveLimiter = perMinute(num(process.env.IMPROVE_PER_MINUTE, 20), "prompt rewrites");

/** Only POSTs that start new work count; status checks and other reads pass through. */
export const onlyStarts =
  (limiter: (req: Request, res: Response, next: NextFunction) => unknown, skip: RegExp) =>
  (req: Request, res: Response, next: NextFunction) =>
    req.method === "POST" && !skip.test(req.path) ? limiter(req, res, next) : next();

/**
 * Takes one unit of today's quota for this user, or throws 429 when the cap is reached.
 * Atomic: the counter is incremented first and given back if it went over.
 */
export async function takeQuota(userId: string | undefined, action: QuotaAction) {
  if (!userId) return;
  const key = { userId, day: today(), action };
  const row = await db.usage.upsert({
    where: { userId_day_action: key },
    create: { ...key, count: 1 },
    update: { count: { increment: 1 } },
  });
  if (row.count > DAILY_CAPS[action]) {
    await giveBackQuota(userId, action);
    const what = { IMAGE: "image generations", VIDEO: "video generations", UPLOAD: "uploads" }[action];
    throw new HttpError(429, `Daily limit reached: ${DAILY_CAPS[action]} ${what} per day. It resets at midnight (Dubai time).`);
  }
}

/** Counter name for images started by shopper requests in the chat (not a portal user). */
export const SHOPPERS = "shoppers";

/** Caps on images made for shoppers: each shopper per day, and all shoppers together per day and month. */
const SHOPPER_CAPS = {
  each: num(process.env.SHOPPER_IMAGES_EACH, 2),
  day: num(process.env.SHOPPER_IMAGES_PER_DAY, 10),
  month: num(process.env.SHOPPER_IMAGES_PER_MONTH, 100),
};

/** Takes one image from the shopper's and the shared quota (Dubai time). False when a cap is reached. */
export async function takeShopperQuota(visitorId: string) {
  const day = today();
  const add = (userId: string) => {
    const key = { userId, day, action: "IMAGE" };
    return db.usage.upsert({ where: { userId_day_action: key }, create: { ...key, count: 1 }, update: { count: { increment: 1 } } });
  };
  const visitor = `visitor:${visitorId}`;
  if ((await add(visitor)).count > SHOPPER_CAPS.each) {
    await giveBackQuota(visitor, "IMAGE");
    return false;
  }
  const all = await add(SHOPPERS);
  const month = await db.usage.aggregate({ where: { userId: SHOPPERS, action: "IMAGE", day: { startsWith: day.slice(0, 7) } }, _sum: { count: true } });
  if (all.count <= SHOPPER_CAPS.day && (month._sum.count ?? 0) <= SHOPPER_CAPS.month) return true;
  await Promise.all([giveBackQuota(SHOPPERS, "IMAGE"), giveBackQuota(visitor, "IMAGE")]);
  return false;
}

/** Returns a unit taken by takeQuota (the work failed before it cost anything). */
export async function giveBackQuota(userId: string | null | undefined, action: QuotaAction) {
  if (!userId) return;
  await db.usage
    .updateMany({ where: { userId, day: today(), action, count: { gt: 0 } }, data: { count: { decrement: 1 } } })
    .catch(() => undefined);
}

/** Today's use and caps for this user, for the portal to show. */
export async function quotaToday(userId: string) {
  const rows = await db.usage.findMany({ where: { userId, day: today() } });
  const used = (a: QuotaAction) => rows.find((r) => r.action === a)?.count ?? 0;
  return (Object.keys(DAILY_CAPS) as QuotaAction[]).map((a) => ({ action: a, used: used(a), cap: DAILY_CAPS[a] }));
}
