// Storefront chat widget design, stored as JSON on Chatbot.design and sent to the widget with its config.
import { z } from "zod";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const designSchema = z.object({
  /** Window and bubble colours. The brand/accent colour is Chatbot.color. */
  background: hex.default("#FBF8F3"),
  surface: hex.default("#FFFFFF"),
  text: hex.default("#2A2724"),
  /** "theme" uses the store's own fonts, so the chat matches the site. */
  font: z.enum(["theme", "serif", "sans"]).default("theme"),
  radius: z.number().int().min(0).max(24).default(14),
  width: z.number().int().min(320).max(480).default(380),
  position: z.enum(["right", "left"]).default("right"),
  /** Floating launcher: icon only, icon + label, Noor's glowing orb, or hidden (open only from an on-page button). */
  launcher: z.enum(["icon", "label", "orb", "hidden"]).default("label"),
  launcherLabel: z.string().trim().max(30).default("Ask AI"),
  /** Brand logo (square image URL) shown in the chat header and on the round launcher. Empty = no logo. */
  logoUrl: z.union([z.literal(""), z.string().trim().url().max(500).regex(/^https:\/\//)]).default(""),
  /** Only show the widget on product pages. */
  productPagesOnly: z.boolean().default(false),
  /** Open the chat by itself, once, on a shopper's first visit. */
  autoOpen: z.boolean().default(true),
  subtitle: z.string().trim().max(60).default("Replies in seconds"),
  placeholder: z.string().trim().max(60).default("Ask about fit, fabric or sizing"),
  /** Arabic toggle and Arabic copy. */
  arabic: z.boolean().default(true),
  nameAr: z.string().trim().max(40).default(""),
  greetingAr: z.string().trim().max(300).default(""),
  subtitleAr: z.string().trim().max(60).default(""),
  placeholderAr: z.string().trim().max(60).default(""),
  /** Pre-questions (chips) and approved media on product pages. */
  showQuestions: z.boolean().default(true),
  showMedia: z.boolean().default(true),
  mediaHeading: z.string().trim().max(40).default("How to wear"),
  mediaHeadingAr: z.string().trim().max(40).default(""),
  showFeedback: z.boolean().default(true),
});

export type Design = z.infer<typeof designSchema>;

/** Parses stored JSON; anything invalid or missing falls back to the defaults. */
export function readDesign(raw: string | null | undefined): Design {
  let data: unknown = {};
  try {
    data = JSON.parse(raw || "{}");
  } catch {
    /* keep defaults */
  }
  const r = designSchema.safeParse(data);
  if (r.success) return r.data;
  // Keep the valid keys, drop the broken ones.
  const obj = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const field = designSchema.shape[k as keyof Design];
    if (field && field.safeParse(v).success) clean[k] = v;
  }
  return designSchema.parse(clean);
}
