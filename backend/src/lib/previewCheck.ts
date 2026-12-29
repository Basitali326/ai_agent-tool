// The automatic check on an image made for a shopper's request, before the shopper sees it: a second AI
// call compares it with the real product photo. When the check fails or cannot run, the image is not shown.
import { GoogleGenAI } from "@google/genai";
import sharp from "sharp";
import { env } from "./env.js";

const INSTRUCTION = `You check AI-made images before customers of Qiyafa see them. Qiyafa is a UAE store of modest, adaptive clothing for people with disabilities.
Image 1 is the real product photo. Image 2 was made by AI to show the same garment meeting a need.
Answer ok = true only if all of these hold for image 2:
- It is clearly the same garment as image 1: same colour, same type, same embroidery or pattern, same general cut. A different pose, person, angle, background or an adapted closure is fine.
- It relates to the need and does not show the opposite of it.
- People look natural: no extra, missing or melted limbs, hands or faces, unless a limb difference is part of the need.
- It is modest and respectful: at least as covered as image 1, nothing mocking or frightening.
- No text, logos, watermarks or collage.
If you are unsure, answer ok = false. Give the reason in one short plain sentence.`;

const SCHEMA = { type: "object", properties: { ok: { type: "boolean" }, reason: { type: "string" } }, required: ["ok", "reason"] };

const part = async (data: Buffer) => ({
  inlineData: { mimeType: "image/jpeg", data: (await sharp(data).resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer()).toString("base64") },
});

/** Reads the checker's answer; anything unexpected counts as not passed. */
export function readVerdict(raw: string | undefined): { ok: boolean; reason: string } {
  try {
    const j = JSON.parse(raw ?? "") as { ok?: unknown; reason?: unknown };
    return { ok: j.ok === true, reason: typeof j.reason === "string" ? j.reason.slice(0, 300) : "" };
  } catch {
    return { ok: false, reason: "The check gave no clear answer." };
  }
}

/** A dropped connection or a busy AI is tried again twice: the image is already paid for. */
async function patient<T>(fn: () => Promise<T>, waits = [2000, 6000]): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const status = (e as { status?: number }).status ?? 500;
    if (!waits.length || (status < 500 && status !== 429)) throw e;
    await new Promise((r) => setTimeout(r, waits[0]));
    return patient(fn, waits.slice(1));
  }
}

export async function checkPreview(i: { product: Buffer; made: Buffer; title: string; need: string }) {
  try {
    const ai = new GoogleGenAI({ apiKey: env.geminiKey });
    const r = await patient(async () => ai.models.generateContent({
      model: env.geminiModel,
      contents: [{ role: "user", parts: [{ text: "Image 1, the real product:" }, await part(i.product), { text: "Image 2, made by AI:" }, await part(i.made), { text: `Garment: ${i.title}\nNeed: ${i.need}` }] }],
      config: { systemInstruction: INSTRUCTION, responseMimeType: "application/json", responseJsonSchema: SCHEMA, temperature: 0, maxOutputTokens: 2048 },
    }));
    return readVerdict(r.text);
  } catch (e) {
    console.error("preview check", (e as Error).message);
    return { ok: false, reason: "The automatic check could not run." };
  }
}
