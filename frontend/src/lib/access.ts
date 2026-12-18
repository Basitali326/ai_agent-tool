// Which permission opens each portal page (any of the listed ones). Mirrors the API's guards;
// "super" pages are for the Super admin only.
export const PAGE_ACCESS: [prefix: string, perms: string[] | "super"][] = [
  ["/dashboard", ["dashboard.view"]],
  ["/chatbot", ["chatbot.view"]],
  ["/conversations", ["conversations.view"]],
  ["/preorders", ["preorders.view"]],
  ["/knowledge", ["knowledge.view"]],
  ["/feedback", ["feedback.view"]],
  ["/library", ["library.view"]],
  ["/products", ["products.view"]],
  ["/stores", ["stores.view"]],
  ["/content", ["content.view"]],
  ["/approvals", ["media.view"]],
  ["/needs", ["needs.view"]],
  ["/images", ["media.view"]],
  ["/videos", ["media.view"]],
  ["/training", ["training.view"]],
  ["/ai-logs", ["ailogs.view"]],
  ["/users", "super"],
  ["/roles", "super"],
];

type Who = { isSuperAdmin: boolean; permissions: string[] };

/** Whether this user may open the page at `path`. Unknown paths are allowed (the API still checks). */
export function canOpen(user: Who, path: string) {
  const rule = PAGE_ACCESS.find(([p]) => path === p || path.startsWith(p + "/"));
  if (!rule || user.isSuperAdmin) return true;
  const need = rule[1];
  return need !== "super" && need.some((p) => (user.permissions ?? []).includes(p));
}

/** The first page this user may open, for the home redirect. */
export const firstPage = (user: Who) => PAGE_ACCESS.map(([p]) => p).find((p) => canOpen(user, p)) ?? null;
