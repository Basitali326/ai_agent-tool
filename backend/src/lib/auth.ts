import type { NextFunction, Request, Response } from "express";
import { db } from "./db.js";
import { env } from "./env.js";
import { newToken, sha256 } from "./crypto.js";
import { effectivePermissions, SUPER_ADMIN } from "./permissions.js";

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

/** The signed-in user as routes see it. Permissions are read fresh on every request, so role changes apply at once. */
export type SessionUser = {
  id: string;
  email: string;
  name: string;
  roleId: string;
  roleKey: string;
  roleName: string;
  isSuperAdmin: boolean;
  permissions: string[];
  mustChangePassword: boolean;
};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
      sessionExpiresAt?: Date;
    }
  }
}

type UserWithRole = { id: string; email: string; name: string; mustChangePassword: boolean; role: { id: string; key: string; name: string; permissions: string[] } };

export const toSessionUser = (u: UserWithRole): SessionUser => ({
  id: u.id,
  email: u.email,
  name: u.name,
  roleId: u.role.id,
  roleKey: u.role.key,
  roleName: u.role.name,
  isSuperAdmin: u.role.key === SUPER_ADMIN,
  permissions: effectivePermissions(u.role.key, u.role.permissions),
  mustChangePassword: u.mustChangePassword,
});

/** Routes a user who must change their password can still use. */
const PASSWORD_CHANGE_PATHS = new Set(["/api/auth/me", "/api/auth/password", "/api/auth/logout"]);

/**
 * Rejects with 401 unless the session cookie is valid and the user is active. Sliding expiry: renews past half-life.
 * What the user may do is checked per route with the guards in permissions.ts.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (!token) return res.status(401).json({ error: "Not signed in" });
  const session = await db.session.findUnique({ where: { id: sha256(token) }, include: { user: { include: { role: true } } } });
  if (!session || session.expiresAt < new Date() || !session.user.active) {
    if (session) await db.session.delete({ where: { id: session.id } }).catch(() => {});
    res.clearCookie(COOKIE, { path: "/" });
    return res.status(401).json({ error: session && !session.user.active ? "Your account is deactivated" : "Session expired" });
  }

  let expiresAt = session.expiresAt;
  if (expiresAt.getTime() - Date.now() < env.sessionTtlMs / 2) {
    expiresAt = new Date(Date.now() + env.sessionTtlMs);
    await db.session.update({ where: { id: session.id }, data: { expiresAt } });
    res.cookie(COOKIE, token, cookieOpts());
  }
  req.user = toSessionUser(session.user);
  req.sessionExpiresAt = expiresAt;

  // A temporary password must be replaced before anything else.
  const path = req.originalUrl.split("?")[0];
  if (req.user.mustChangePassword && !PASSWORD_CHANGE_PATHS.has(path)) {
    return res.status(403).json({ error: "Change your temporary password first", code: "PASSWORD_CHANGE_REQUIRED" });
  }
  next();
}
