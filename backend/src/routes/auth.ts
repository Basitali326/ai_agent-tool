import { Router } from "express";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { createSession, destroySession, requireAuth } from "../lib/auth.js";

export const auth = Router();

const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false });

auth.post(
  "/login",
  loginLimiter,
  ah(async (req, res) => {
    const { email, password } = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
    const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new HttpError(401, "Invalid email or password");
    await createSession(res, user.id);
    res.json({ user: { email: user.email, role: user.role } });
  }),
);

auth.post("/logout", ah(async (req, res) => {
  await destroySession(req, res);
  res.json({ ok: true });
}));

auth.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user, expiresAt: req.sessionExpiresAt });
});
