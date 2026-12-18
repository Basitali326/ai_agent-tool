// Helpers for the Functional Needs List (100 needs): body-function categories and search.
import type { Need } from "./types";

/** Body functions used by the needs, e.g. ["Mobility", "Movement", ...], sorted. */
export const needCategories = (needs: Pick<Need, "category">[]) =>
  [...new Set(needs.flatMap((n) => n.category.split(";").map((c) => c.trim()).filter(Boolean)))].sort();

/** Needs matching a category and free text (name, ID, user groups, keywords, what it must achieve). */
export function filterNeeds<T extends Need>(needs: T[], category: string, text: string) {
  const t = text.trim().toLowerCase();
  return needs.filter(
    (n) =>
      (!category || n.category.split(";").some((c) => c.trim() === category)) &&
      (!t || [n.label, n.labelAr, n.code, n.helpsWith, n.keywords, n.prompt].join(" ").toLowerCase().includes(t)),
  );
}
