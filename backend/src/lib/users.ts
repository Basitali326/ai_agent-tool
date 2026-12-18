// Rules for managing users and roles, kept as plain functions so they can be tested without a database.
import { randomInt } from "node:crypto";
import { z } from "zod";
import { SUPER_ADMIN } from "./permissions.js";

export const passwordSchema = z.string().min(10, "Use at least 10 characters").max(200);

/** A readable temporary password, e.g. "kite-7Hq4-mango-29". Shown once to the Super admin. */
export function tempPassword() {
  const words = ["amber", "cedar", "coral", "dune", "falcon", "harbor", "jasmine", "kite", "lotus", "mango", "oasis", "pearl", "saffron", "silk", "tide", "velvet"];
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const pick = (s: string | string[]) => s[randomInt(s.length)];
  const mid = Array.from({ length: 4 }, () => pick(chars)).join("");
  return `${pick(words)}-${mid}-${pick(words)}-${randomInt(10, 100)}`;
}

type Target = { id: string; roleKey: string; active: boolean };
type Change = { roleKey?: string; active?: boolean };

/**
 * Why a change to a user is not allowed, or null when it is.
 * Stops the Super admin locking themselves (or everyone) out.
 */
export function userChangeError(actorId: string, target: Target, change: Change, activeSuperAdmins: number): string | null {
  const self = actorId === target.id;
  if (self && change.active === false) return "You can't deactivate your own account.";
  if (self && change.roleKey !== undefined && change.roleKey !== target.roleKey) return "You can't change your own role.";
  const losesSuper =
    target.roleKey === SUPER_ADMIN && target.active && (change.active === false || (change.roleKey !== undefined && change.roleKey !== SUPER_ADMIN));
  if (losesSuper && activeSuperAdmins <= 1) return "There must always be at least one active Super admin.";
  return null;
}

/** Why a role cannot be edited, or null. */
export const roleEditError = (role: { key: string }) => (role.key === SUPER_ADMIN ? "The Super admin role always has every permission and can't be changed." : null);

/** Why a role cannot be deleted, or null. */
export function roleDeleteError(role: { key: string; system: boolean }, userCount: number) {
  if (role.key === SUPER_ADMIN || role.system) return "Default roles can't be deleted. You can change their permissions.";
  if (userCount > 0) return `${userCount} user${userCount === 1 ? " has" : "s have"} this role. Move them to another role first.`;
  return null;
}

/** "Content reviewer" -> "content_reviewer" */
export const roleKeyFromName = (name: string) =>
  name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "role";
