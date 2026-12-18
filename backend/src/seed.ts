// Runs on every deploy. Creates the default roles that are missing (never overwrites a role the
// Super admin has changed), then creates or updates the Super admin from ADMIN_EMAIL / ADMIN_PASSWORD.
// That account is always put back to an active Super admin, so there is always a way in.
import "./lib/env.js";
import bcrypt from "bcryptjs";
import { db } from "./lib/db.js";
import { DEFAULT_ROLES, SUPER_ADMIN } from "./lib/permissions.js";

for (const r of DEFAULT_ROLES) {
  await db.role.upsert({
    where: { key: r.key },
    create: { key: r.key, name: r.name, description: r.description, permissions: r.permissions, system: true },
    update: {},
  });
}
const superRole = await db.role.findUniqueOrThrow({ where: { key: SUPER_ADMIN } });
console.log(`Roles ready: ${DEFAULT_ROLES.map((r) => r.name).join(", ")}`);

const email = process.env.ADMIN_EMAIL?.toLowerCase();
const password = process.env.ADMIN_PASSWORD;
if (!email || !password || password.length < 8) {
  console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD (8+ chars) in backend/.env");
  process.exit(1);
}
const existing = await db.user.findUnique({ where: { email } });
// The password set in the portal wins over ADMIN_PASSWORD; set ADMIN_PASSWORD_RESET=true for one deploy to force it back.
const resetPassword = process.env.ADMIN_PASSWORD_RESET === "true" && !(existing && (await bcrypt.compare(password, existing.passwordHash)));
if (!existing) {
  await db.user.create({ data: { email, passwordHash: await bcrypt.hash(password, 12), roleId: superRole.id, name: "Super admin" } });
  console.log(`Super admin created: ${email}`);
} else if (resetPassword) {
  await db.user.update({
    where: { id: existing.id },
    data: { passwordHash: await bcrypt.hash(password, 12), roleId: superRole.id, active: true, mustChangePassword: false },
  });
  await db.session.deleteMany({ where: { userId: existing.id } }); // sign this account out everywhere
  console.log(`Super admin password reset: ${email}`);
} else if (existing.roleId !== superRole.id || !existing.active) {
  await db.user.update({ where: { id: existing.id }, data: { roleId: superRole.id, active: true } });
  console.log(`Super admin restored: ${email}`);
} else {
  console.log(`Super admin unchanged: ${email}`);
}
await db.$disconnect();
