// Roles and permissions: the catalog of every permission in the portal, the default roles,
// and the Express guards that enforce them on each API route.
//
// A permission is "<module>.<action>", e.g. "media.approve". A role holds a list of them.
// The Super admin role is special: it always has every permission (its list is ignored),
// it cannot be edited or deleted, and it is the only role that can manage users and roles.
import type { NextFunction, Request, Response } from "express";

type Module = { key: string; label: string; group: string; actions: [action: string, label: string][] };

/** Every module (menu page / widget area) and the actions a role can be given on it. */
export const MODULES: Module[] = [
  { key: "dashboard", label: "Dashboard", group: "Dashboard", actions: [["view", "See the dashboard"]] },
  {
    key: "chatbot", label: "Chatbot settings", group: "Chatbot",
    actions: [["view", "See settings and questions"], ["edit", "Change settings, questions and the embed key"], ["test", "Test chat in the preview (uses AI credits)"]],
  },
  {
    key: "conversations", label: "Conversations", group: "Chatbot",
    actions: [["view", "Read conversations"], ["edit", "Rate replies and send them to training"], ["delete", "Delete conversations"]],
  },
  { key: "preorders", label: "Pre-orders", group: "Pre-orders", actions: [["view", "See pre-orders"], ["edit", "Change pre-order status, price and Shopify order number"]] },
  {
    key: "knowledge", label: "Knowledge", group: "Chatbot",
    actions: [["view", "See knowledge documents"], ["create", "Sync the store and upload files"], ["delete", "Delete documents and clear the answer cache"]],
  },
  { key: "feedback", label: "Feedback", group: "Chatbot", actions: [["view", "See shopper feedback"]] },
  {
    key: "library", label: "Library", group: "Library",
    actions: [["view", "Browse the media library"], ["upload", "Upload files and import from Shopify"], ["edit", "Rename, tag and move files"], ["delete", "Delete files"]],
  },
  { key: "products", label: "Products", group: "Catalog", actions: [["view", "Browse synced products"]] },
  {
    key: "stores", label: "Stores", group: "Catalog",
    actions: [["view", "See connected stores"], ["create", "Connect a store"], ["edit", "Edit, test and sync a store"], ["delete", "Disconnect a store"]],
  },
  { key: "content", label: "Content products", group: "Content", actions: [["view", "See products with their need media"]] },
  {
    key: "media", label: "Images and videos (studios, approvals)", group: "Content",
    actions: [
      ["view", "See images, videos and the approval queue"],
      ["generate", "Generate with AI (uses credits)"],
      ["upload", "Upload or attach media"],
      ["edit", "Edit titles, prompts and notes"],
      ["approve", "Approve, reject, publish and unpublish"],
      ["delete", "Delete media"],
    ],
  },
  {
    key: "needs", label: "Needs", group: "Content",
    actions: [["view", "See the needs list"], ["create", "Add needs"], ["edit", "Edit needs"], ["delete", "Delete needs"]],
  },
  {
    key: "training", label: "Training", group: "AI",
    actions: [["view", "See examples and jobs"], ["edit", "Add and delete examples"], ["run", "Start fine-tunes, activate and test models (uses credits)"]],
  },
  { key: "ailogs", label: "AI logs", group: "AI", actions: [["view", "See AI call logs"]] },
];

export const ALL_PERMISSIONS: string[] = MODULES.flatMap((m) => m.actions.map(([a]) => `${m.key}.${a}`));
const KNOWN = new Set(ALL_PERMISSIONS);

export const SUPER_ADMIN = "super_admin";

/** Keeps only known permissions, sorted and without duplicates. */
export const cleanPermissions = (list: string[]) => [...new Set(list.filter((p) => KNOWN.has(p)))].sort();

const views = ALL_PERMISSIONS.filter((p) => p.endsWith(".view"));

/** Roles created on first deploy. Super admin can change all of them except Super admin itself. */
export const DEFAULT_ROLES: { key: string; name: string; description: string; permissions: string[] }[] = [
  { key: SUPER_ADMIN, name: "Super admin", description: "Everything, including users and roles. Cannot be changed.", permissions: [] },
  { key: "admin", name: "Admin", description: "Everything except users and roles.", permissions: ALL_PERMISSIONS },
  { key: "reviewer", name: "Reviewer", description: "Sees everything, approves or rejects images and videos.", permissions: [...views, "media.approve"] },
  {
    key: "editor", name: "Editor", description: "Sees everything, generates and uploads media, edits needs and the library.",
    permissions: [...views, "media.generate", "media.upload", "media.edit", "library.upload", "library.edit", "needs.create", "needs.edit"],
  },
  { key: "viewer", name: "Viewer", description: "Read only.", permissions: views },
];

export type Actor = { id: string; isSuperAdmin: boolean; permissions: string[] };

/** The signed-in user's effective permissions (Super admin gets all). */
export const effectivePermissions = (roleKey: string, stored: string[]) => (roleKey === SUPER_ADMIN ? ALL_PERMISSIONS : cleanPermissions(stored));

export const hasAny = (actor: Pick<Actor, "isSuperAdmin" | "permissions"> | undefined, perms: string[]) =>
  !!actor && (actor.isSuperAdmin || perms.length === 0 || perms.some((p) => actor.permissions.includes(p)));

/** A guard records what it checks, so a test can prove every API route has one. */
export type Guard = ((req: Request, res: Response, next: NextFunction) => unknown) & { guard: string };

function makeGuard(label: string, ok: (req: Request) => boolean): Guard {
  const fn = ((req: Request, res: Response, next: NextFunction) =>
    ok(req) ? next() : res.status(403).json({ error: "You don't have permission to do this. Ask the Super admin." })) as Guard;
  fn.guard = label;
  return fn;
}

/** Allows the request when the user has at least one of these permissions. */
export function can(...perms: string[]): Guard {
  for (const p of perms) if (!KNOWN.has(p)) throw new Error(`Unknown permission ${p}`);
  if (!perms.length) throw new Error("can() needs at least one permission; use signedIn for any user");
  return makeGuard(`can:${perms.join("|")}`, (req) => hasAny(req.user, perms));
}

/** Any signed-in, active user (shared lookups such as the store picker). */
export const signedIn: Guard = makeGuard("signedIn", (req) => !!req.user);

/** Only the Super admin (users and roles). */
export const superAdminOnly: Guard = makeGuard("superAdmin", (req) => !!req.user?.isSuperAdmin);
