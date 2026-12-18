import { Router } from "express";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { db } from "../lib/db.js";
import { sha256 } from "../lib/crypto.js";
import { ah, HttpError } from "../lib/http.js";
import { COOKIE, createSession, destroySession, requireAuth } from "../lib/auth.js";
import { MODULES } from "../lib/permissions.js";
import { passwordSchema } from "../lib/users.js";

export const auth = Router();

const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false });

auth.post(
  "/login",
  loginLimiter,
  ah(async (req, res) => {
    const { email, password } = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
    const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new HttpError(401, "Invalid email or password");
    if (!user.active) throw new HttpError(403, "Your account is deactivated. Ask the Super admin.");
    await createSession(res, user.id);
    await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    res.json({ user: { email: user.email, mustChangePassword: user.mustChangePassword } });
  }),
);

auth.post("/logout", ah(async (req, res) => {
  await destroySession(req, res);
  res.json({ ok: true });
}));

auth.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user, expiresAt: req.sessionExpiresAt });
});

/** Change your own password. Signs out your other sessions. */
auth.post("/password", requireAuth, ah(async (req, res) => {
  const b = z.object({ current: z.string().min(1), next: passwordSchema }).parse(req.body);
  const user = await db.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!(await bcrypt.compare(b.current, user.passwordHash))) throw new HttpError(400, "Your current password is wrong");
  if (b.current === b.next) throw new HttpError(400, "Choose a new password, not the current one");
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(b.next, 12), mustChangePassword: false } });
  const keep = sha256(req.cookies[COOKIE]);
  await db.session.deleteMany({ where: { userId: user.id, id: { not: keep } } });
  res.json({ ok: true });
}));

/** The permission catalog, for the Roles page. */
auth.get("/permissions", requireAuth, (_req, res) => {
  res.json(MODULES.map((m) => ({ key: m.key, label: m.label, group: m.group, actions: m.actions.map(([key, label]) => ({ key: `${m.key}.${key}`, label })) })));
});
