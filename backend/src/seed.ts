// Creates or updates the super admin from ADMIN_EMAIL / ADMIN_PASSWORD.
import "./lib/env.js";
import bcrypt from "bcryptjs";
import { db } from "./lib/db.js";

const email = process.env.ADMIN_EMAIL?.toLowerCase();
const password = process.env.ADMIN_PASSWORD;
if (!email || !password || password.length < 8) {
  console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD (8+ chars) in backend/.env");
  process.exit(1);
}
const existing = await db.user.findUnique({ where: { email } });
if (existing && (await bcrypt.compare(password, existing.passwordHash))) {
  console.log(`Super admin unchanged: ${email}`); // runs on every deploy; keep sessions
} else {
  const passwordHash = await bcrypt.hash(password, 12);
  await db.user.upsert({ where: { email }, create: { email, passwordHash, role: "SUPER_ADMIN" }, update: { passwordHash } });
  await db.session.deleteMany({}); // sign out everywhere after a password change
  console.log(`Super admin ready: ${email}`);
}
await db.$disconnect();
