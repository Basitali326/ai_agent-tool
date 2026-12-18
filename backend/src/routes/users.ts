// Users and roles: Super admin only. Lockout rules live in lib/users.ts.
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { cleanPermissions, SUPER_ADMIN, superAdminOnly } from "../lib/permissions.js";
import { passwordSchema, roleDeleteError, roleEditError, roleKeyFromName, tempPassword, userChangeError } from "../lib/users.js";

export const users = Router();
export const roles = Router();

const publicUser = {
  id: true, email: true, name: true, active: true, mustChangePassword: true, lastLoginAt: true, createdAt: true,
  role: { select: { id: true, key: true, name: true } },
} as const;

const activeSuperAdmins = () => db.user.count({ where: { active: true, role: { key: SUPER_ADMIN } } });

const duplicate = (what: string) => (e: unknown): never => {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new HttpError(409, `${what} already exists`);
  throw e;
};

async function findRole(id: string) {
  const role = await db.role.findUnique({ where: { id } });
  if (!role) throw new HttpError(400, "Pick a role");
  return role;
}

// ---- Users ----

users.get("/", superAdminOnly, ah(async (_req, res) => {
  res.json(await db.user.findMany({ select: publicUser, orderBy: [{ active: "desc" }, { createdAt: "asc" }] }));
}));

/** Adds a user with a temporary password (typed, or made here). The password is returned once, to hand over. */
users.post("/", superAdminOnly, ah(async (req, res) => {
  const b = z
    .object({ email: z.string().trim().toLowerCase().email(), name: z.string().trim().max(80).default(""), roleId: z.string(), password: passwordSchema.optional() })
    .parse(req.body);
  await findRole(b.roleId);
  const password = b.password || tempPassword();
  const user = await db.user
    .create({
      data: { email: b.email, name: b.name, roleId: b.roleId, passwordHash: await bcrypt.hash(password, 12), mustChangePassword: true, createdById: req.user!.id },
      select: publicUser,
    })
    .catch(duplicate("A user with this email"));
  res.status(201).json({ user, password });
}));

/** Name, role, or active (deactivate / reactivate). Deactivating signs the user out everywhere. */
users.patch("/:id", superAdminOnly, ah(async (req, res) => {
  const b = z.object({ name: z.string().trim().max(80).optional(), roleId: z.string().optional(), active: z.boolean().optional() }).parse(req.body);
  const target = await db.user.findUnique({ where: { id: req.params.id as string }, include: { role: true } });
  if (!target) throw new HttpError(404, "User not found");
  const role = b.roleId ? await findRole(b.roleId) : undefined;
  const err = userChangeError(req.user!.id, { id: target.id, roleKey: target.role.key, active: target.active }, { roleKey: role?.key, active: b.active }, await activeSuperAdmins());
  if (err) throw new HttpError(400, err);
  const user = await db.user.update({ where: { id: target.id }, data: { name: b.name, roleId: role?.id, active: b.active }, select: publicUser });
  if (b.active === false) await db.session.deleteMany({ where: { userId: target.id } });
  res.json(user);
}));

/** Sets a new temporary password (returned once) and signs the user out. */
users.post("/:id/reset-password", superAdminOnly, ah(async (req, res) => {
  const target = await db.user.findUnique({ where: { id: req.params.id as string } });
  if (!target) throw new HttpError(404, "User not found");
  if (target.id === req.user!.id) throw new HttpError(400, "Change your own password from the menu instead.");
  const password = tempPassword();
  await db.user.update({ where: { id: target.id }, data: { passwordHash: await bcrypt.hash(password, 12), mustChangePassword: true } });
  await db.session.deleteMany({ where: { userId: target.id } });
  res.json({ password });
}));

// ---- Roles ----

roles.get("/", superAdminOnly, ah(async (_req, res) => {
  const rows = await db.role.findMany({ include: { _count: { select: { users: true } } }, orderBy: [{ system: "desc" }, { createdAt: "asc" }] });
  res.json(rows.map(({ _count, ...r }) => ({ ...r, users: _count.users, locked: r.key === SUPER_ADMIN })));
}));

const roleBody = z.object({
  name: z.string().trim().min(2).max(40),
  description: z.string().trim().max(200).default(""),
  permissions: z.array(z.string()).max(200).default([]),
});

roles.post("/", superAdminOnly, ah(async (req, res) => {
  const b = roleBody.parse(req.body);
  let key = roleKeyFromName(b.name);
  if (await db.role.findUnique({ where: { key } })) key = `${key}_${Date.now().toString(36)}`;
  const role = await db.role
    .create({ data: { key, name: b.name, description: b.description, permissions: cleanPermissions(b.permissions) } })
    .catch(duplicate("A role with this name"));
  res.status(201).json(role);
}));

roles.patch("/:id", superAdminOnly, ah(async (req, res) => {
  const b = roleBody.partial().parse(req.body);
  const role = await db.role.findUnique({ where: { id: req.params.id as string } });
  if (!role) throw new HttpError(404, "Role not found");
  const err = roleEditError(role);
  if (err) throw new HttpError(400, err);
  const updated = await db.role
    .update({
      where: { id: role.id },
      data: { name: b.name, description: b.description, permissions: b.permissions ? cleanPermissions(b.permissions) : undefined },
    })
    .catch(duplicate("A role with this name"));
  res.json(updated);
}));

roles.delete("/:id", superAdminOnly, ah(async (req, res) => {
  const role = await db.role.findUnique({ where: { id: req.params.id as string }, include: { _count: { select: { users: true } } } });
  if (!role) throw new HttpError(404, "Role not found");
  const err = roleDeleteError(role, role._count.users);
  if (err) throw new HttpError(400, err);
  await db.role.delete({ where: { id: role.id } });
  res.json({ ok: true });
}));
