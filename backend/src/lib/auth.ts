import type { NextFunction, Request, Response } from "express";
import { db } from "./db.js";
import { env } from "./env.js";
import { newToken, sha256 } from "./crypto.js";

export const COOKIE = "sid";

const cookieOpts = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: env.isProd,
  path: "/",
  maxAge: env.sessionTtlMs,
});

export async function createSession(res: Response, userId: string) {
  const token = newToken();
  await db.session.create({
    data: { id: sha256(token), userId, expiresAt: new Date(Date.now() + env.sessionTtlMs) },
  });
  res.cookie(COOKIE, token, cookieOpts());
}

export async function destroySession(req: Request, res: Response) {
  const token = req.cookies?.[COOKIE];
  if (token) await db.session.deleteMany({ where: { id: sha256(token) } });
  res.clearCookie(COOKIE, { path: "/" });
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: { id: string; email: string; role: string };
      sessionExpiresAt?: Date;
    }
  }
}

/** Rejects with 401 unless the session cookie is valid. Sliding expiry: renews past half-life. */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (!token) return res.status(401).json({ error: "Not signed in" });
  const session = await db.session.findUnique({ where: { id: sha256(token) }, include: { user: true } });
  if (!session || session.expiresAt < new Date()) {
    if (session) await db.session.delete({ where: { id: session.id } });
    res.clearCookie(COOKIE, { path: "/" });
    return res.status(401).json({ error: "Session expired" });
  }
  if (session.user.role !== "SUPER_ADMIN") return res.status(403).json({ error: "Forbidden" });

  let expiresAt = session.expiresAt;
  if (expiresAt.getTime() - Date.now() < env.sessionTtlMs / 2) {
    expiresAt = new Date(Date.now() + env.sessionTtlMs);
    await db.session.update({ where: { id: session.id }, data: { expiresAt } });
    res.cookie(COOKIE, token, cookieOpts());
  }
  req.user = { id: session.user.id, email: session.user.email, role: session.user.role };
  req.sessionExpiresAt = expiresAt;
  next();
}
