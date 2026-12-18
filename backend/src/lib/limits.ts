// Rate limits for the signed-in portal API. Counts are per IP and per server instance
// (Vercel can run several instances, so treat these as a guard against runaway loops, not exact quotas).
import rateLimit from "express-rate-limit";

const opts = { windowMs: 60_000, standardHeaders: true, legacyHeaders: false } as const;

/** Every admin API call: generous, stops a stuck page from hammering the database. */
export const adminLimiter = rateLimit({ ...opts, limit: 300, message: { error: "Too many requests, slow down for a minute." } });

/** Calls that spend AI credits (chat preview, model test, fine-tune). Generation has its own per-user limits in quota.ts. */
export const aiLimiter = rateLimit({ ...opts, limit: 20, message: { error: "Too many AI requests, try again in a minute." } });
