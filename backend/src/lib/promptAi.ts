// Rewrites an item's prompt from the reviewer's comment (Content > Approvals, on reject). Only text is
// written here, with the Gemini chat model; making a new image from it is a separate, clicked step.
// Approved items are the good examples: their prompts worked, so the new prompt is written like them.
import { GoogleGenAI, ApiError as GeminiError } from "@google/genai";
import type { Asset, Need, Product } from "@prisma/client";
import sharp from "sharp";
import { db } from "./db.js";
import { env } from "./env.js";
import { HttpError } from "./http.js";
import { fetchImage } from "./mediaAi.js";
import { needPrompt } from "./needs.js";
import { readStored } from "./storage.js";

type Item = Asset & { product: Product; need: Need | null };

/** Cloudflare's image model reads only the first 2048 characters, with a line of ours in front. */
const MAX_CHARS = 1900;
const EXAMPLES = 5;

const INSTRUCTION = `You improve prompts for an AI that makes product images and videos for Qiyafa, a UAE store of adaptive abayas and kanduras for people with disabilities.
A reviewer rejected a result and said what is wrong. Rewrite the prompt so the next result fixes it.
Rules:
- Return one complete prompt in clear English that works on its own, not a list of changes. The comment may be in any language, including Roman Urdu or Arabic.
- Fix everything the comment asks for, with concrete visual detail (position, shape, colour, count, what the hands do). Describe what must be seen instead of only what to avoid.
- Keep every part of the current prompt the comment does not complain about: the person, their disability and equipment described literally, the design solution and where it is on the garment, the action, the background and the light.
- The garment must stay exactly as in the product photo: colour, fabric, embroidery, cut and closures. If a product photo is given, describe the details the comment is about from it. Use the photos only for the garment and for what went wrong, never for the background, the person or the pose. Never invent details you cannot see or were not told.
- Follow the style and level of detail of the approved examples, but never take their garment, person, pose or background: those come from the current prompt.
- Modest, respectful and realistic. No text or logos in the picture.
- Example: if the current prompt says "Clean studio background" and the comment is not about the background, the new prompt says "Clean studio background" too.
- At most ${MAX_CHARS - 200} characters.`;

const SCHEMA = { type: "object", properties: { prompt: { type: "string" } }, required: ["prompt"] };

/** The prompt to improve: the saved next one, the one it was made with, or a first one for an upload. */
export function currentPrompt(a: Item): string {
  if (a.nextPrompt) return a.nextPrompt;
  if (a.source === "AI") return a.prompt;
  const kind = a.kind as "IMAGE" | "VIDEO";
  return needPrompt(a.need ?? { label: a.title || "how it is worn", prompt: "" }, a.product, "", kind);
}

/** Prompts of approved AI items, closest first: same product and need, same need, same product. */
async function goodPrompts(a: Item): Promise<string[]> {
  const near = [...(a.needId ? [{ productId: a.productId, needId: a.needId }, { needId: a.needId }] : []), { productId: a.productId }];
  const found = await Promise.all(
    near.map((where) =>
      db.asset.findMany({ where: { ...where, kind: a.kind, source: "AI", status: "APPROVED", id: { not: a.id } }, orderBy: { publishedAt: "desc" }, take: EXAMPLES, select: { prompt: true } }),
    ),
  );
  return [...new Set(found.flat().map((x) => x.prompt))].slice(0, EXAMPLES);
}

/** What reviewers said about other rejected versions of the same thing, so those mistakes don't come back. */
async function earlierComments(a: Item): Promise<string[]> {
  if (!a.needId) return [];
  const rows = await db.asset.findMany({
    where: { productId: a.productId, needId: a.needId, kind: a.kind, status: "REJECTED", reviewNote: { not: "" }, id: { not: a.id } },
    orderBy: { updatedAt: "desc" }, take: 3, select: { reviewNote: true },
  });
  return rows.map((r) => r.reviewNote);
}

export function buildRequest(i: { product: string; need: string; kind: string; prompt: string; comment: string; examples: string[]; earlier: string[] }) {
  const list = (items: string[]) => items.map((x, n) => `${n + 1}. ${x}`).join("\n");
  return [
    `Garment: ${i.product}`,
    i.need && `Need it must show: ${i.need}`,
    `Makes: ${i.kind === "VIDEO" ? "a short video" : "an image"}`,
    `Current prompt:\n${i.prompt}`,
    `Reviewer's comment on the rejected result:\n${i.comment}`,
    i.earlier.length && `Comments on earlier rejected versions (do not bring these problems back):\n${list(i.earlier)}`,
    i.examples.length && `Approved examples (these prompts gave good results):\n${list(i.examples)}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const small = async (data: Buffer) => ({ inlineData: { data: (await sharp(data).resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()).toString("base64"), mimeType: "image/jpeg" } });

/** The product photo and the rejected image, so the rewrite is about what is really there. Optional: text alone works too. */
async function pictures(a: Item) {
  const load = async (name: string, get: () => Promise<Buffer>) => {
    try {
      return [{ text: name }, await small(await get())];
    } catch (e) {
      console.error("prompt picture", name, (e as Error).message);
      return [];
    }
  };
  const { filePath, product } = a;
  const parts = await Promise.all([
    product.imageUrl ? load("Product photo (the real garment):", async () => (await fetchImage(product.imageUrl!)).data) : [],
    a.kind === "IMAGE" && filePath ? load("Rejected result:", () => readStored(filePath)) : [],
  ]);
  return parts.flat();
}

let client: GoogleGenAI | null = null;

/** Gemini is sometimes overloaded for a second or two: try again before giving up. */
async function patient<T>(fn: () => Promise<T>, waits = [1000, 3000]): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!waits.length || !(e instanceof GeminiError) || e.status < 500) throw e;
    await new Promise((r) => setTimeout(r, waits[0]));
    return patient(fn, waits.slice(1));
  }
}

/** Asks the AI for the improved prompt. */
export async function rewrite(text: string, images: Awaited<ReturnType<typeof pictures>> = []): Promise<string> {
  if (!env.geminiKey) throw new HttpError(503, "Improving prompts is not set up (GEMINI_API_KEY is missing)");
  let raw: string | undefined;
  try {
    const ai = (client ??= new GoogleGenAI({ apiKey: env.geminiKey }));
    const r = await patient(() => ai.models.generateContent({
      model: env.geminiModel,
      contents: [{ role: "user", parts: [...images, { text }] }],
      config: { systemInstruction: INSTRUCTION, responseMimeType: "application/json", responseJsonSchema: SCHEMA, maxOutputTokens: 4096 },
    }));
    raw = r.text;
  } catch (e) {
    console.error("prompt rewrite", e);
    if (e instanceof GeminiError && e.status === 429) throw new HttpError(429, "The AI is busy. Try again in a moment.");
    throw new HttpError(502, "The AI could not improve the prompt. Try again, or change it by hand.");
  }
  let prompt = "";
  try {
    const j = JSON.parse(raw ?? "") as { prompt?: unknown };
    if (typeof j.prompt === "string") prompt = j.prompt.trim();
  } catch {
    // Handled below: no usable prompt.
  }
  if (prompt.length < 3) throw new HttpError(502, "The AI could not improve the prompt. Try again, or change it by hand.");
  if (prompt.length <= MAX_CHARS) return prompt;
  const cut = prompt.slice(0, MAX_CHARS);
  return cut.slice(0, cut.lastIndexOf(". ") + 1) || cut;
}

/** The improved prompt for a rejected item, from its review note. */
export async function improvePrompt(a: Item): Promise<string> {
  const [examples, earlier, images] = await Promise.all([goodPrompts(a), earlierComments(a), pictures(a)]);
  return rewrite(buildRequest({ product: a.product.title, need: a.need?.label ?? "", kind: a.kind, prompt: currentPrompt(a), comment: a.reviewNote, examples, earlier }), images);
}
