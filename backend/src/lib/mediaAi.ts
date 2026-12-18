// AI image and video generation behind one interface, so the provider can be switched with one setting.
//   MEDIA_PROVIDER=gemini (default when GEMINI_API_KEY is set) or openai.
//   Gemini: images with GEMINI_IMAGE_MODEL (generateContent), videos with GEMINI_VIDEO_MODEL (Interactions API,
//   run in the background and polled). OpenAI: gpt-image / Sora, as before.
import sharp from "sharp";
import { GoogleGenAI } from "@google/genai";
import { toFile } from "openai";
import { env } from "./env.js";
import { HttpError } from "./http.js";
import { openai } from "./openai.js";

export type ImageSize = "1024x1024" | "1024x1536" | "1536x1024";
export type VideoShape = "720x1280" | "1280x720";
export type Provider = "gemini" | "openai";

export function mediaProvider(): Provider {
  const want = (process.env.MEDIA_PROVIDER ?? "").trim().toLowerCase();
  if (want === "gemini" || want === "openai") return want;
  return env.geminiKey ? "gemini" : "openai";
}

const geminiImageModel = () => process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-image";
const geminiVideoModel = () => process.env.GEMINI_VIDEO_MODEL || "gemini-omni-1.2-flash";

export const imageModelName = () => (mediaProvider() === "gemini" ? geminiImageModel() : env.imageModel);
export const videoModelName = () => (mediaProvider() === "gemini" ? geminiVideoModel() : env.videoModel);

function geminiKey() {
  if (!env.geminiKey) throw new HttpError(500, "GEMINI_API_KEY is not set");
  return env.geminiKey;
}

/** Gemini errors in plain words; a free-tier key has no image or video quota at all. */
function geminiError(kind: "image" | "video", status: number, message: string): HttpError {
  if (status === 429 || /quota|rate limit|RESOURCE_EXHAUSTED|free tier/i.test(message))
    return new HttpError(429, `Gemini ${kind} limit reached. Free-tier keys cannot make images or videos: turn on billing for this key's project in Google AI Studio (aistudio.google.com → Billing), or try again later.`);
  return new HttpError(502, `Gemini ${kind} error: ${message.slice(0, 300)}`);
}

let gemini: GoogleGenAI | null = null;
const geminiClient = () => (gemini ??= new GoogleGenAI({ apiKey: geminiKey() }));

/** An image the AI starts from: the product photo, or a version being edited. */
export type ImageSource = { data: Buffer; mimeType: string };

/** Downloads the product photo to start from (keeps the real garment). */
export async function fetchImage(url: string): Promise<ImageSource> {
  const res = await fetch(url);
  if (!res.ok) throw new HttpError(502, "Could not download the product image");
  return { data: Buffer.from(await res.arrayBuffer()), mimeType: (res.headers.get("content-type") ?? "image/jpeg").split(";")[0] };
}

const ASPECT: Record<ImageSize, string> = { "1024x1024": "1:1", "1024x1536": "2:3", "1536x1024": "3:2" };

/** Generates one image and returns it as PNG (Shopify publishing and the Library expect PNG for AI images). */
export async function generateImage(prompt: string, size: ImageSize, source: ImageSource | null): Promise<Buffer> {

  if (mediaProvider() === "openai") {
    const ai = openai();
    const b64 = source
      ? (await ai.images.edit({ model: env.imageModel, image: await toFile(source.data, "product.png", { type: source.mimeType }), prompt, size })).data?.[0]?.b64_json
      : (await ai.images.generate({ model: env.imageModel, prompt, size })).data?.[0]?.b64_json;
    if (!b64) throw new HttpError(502, "OpenAI returned no image");
    return Buffer.from(b64, "base64");
  }

  const res = await geminiClient()
    .models.generateContent({
      model: geminiImageModel(),
      contents: [
        {
          role: "user",
          parts: [
            ...(source ? [{ inlineData: { data: source.data.toString("base64"), mimeType: source.mimeType } }] : []),
            { text: source ? `Edit this image. Keep the garment exactly as it is. ${prompt}` : prompt },
          ],
        },
      ],
      config: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: ASPECT[size] } },
    })
    .catch((e: Error & { status?: number }) => {
      throw geminiError("image", e.status ?? 0, e.message);
    });
  const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part?.inlineData?.data) {
    const why = res.candidates?.[0]?.finishReason ?? res.promptFeedback?.blockReason ?? "no image";
    throw new HttpError(502, `Gemini returned no image (${why}). Try a different prompt.`);
  }
  return sharp(Buffer.from(part.inlineData.data, "base64")).png().toBuffer();
}

// ---------- video ----------

const API = "https://generativelanguage.googleapis.com/v1beta";

async function geminiRest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey(), ...init.headers },
  });
  const text = await res.text();
  let json: { error?: { message?: string } } & Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  if (!res.ok) throw geminiError("video", res.status, json.error?.message ?? `HTTP ${res.status}`);
  return json as T;
}

type Interaction = {
  id: string;
  status?: string;
  error?: { message?: string };
  steps?: { type: string; content?: { type: string; data?: string; uri?: string }[] }[];
  output_video?: { data?: string; uri?: string };
};

/** Starts a video. Returns the job id to poll with videoStatus(). */
export async function startVideo(opts: { prompt: string; seconds: number; shape: VideoShape; image?: ImageSource | null }): Promise<string> {
  if (mediaProvider() === "openai") {
    const job = await openai().videos.create({
      model: env.videoModel, prompt: opts.prompt, seconds: String(opts.seconds) as "4" | "8" | "12", size: opts.shape,
    });
    return job.id;
  }
  const image = opts.image ?? null;
  const it = await geminiRest<Interaction>("/interactions", {
    method: "POST",
    body: JSON.stringify({
      model: geminiVideoModel(),
      input: image
        ? [
            { type: "image", data: image.data.toString("base64"), mime_type: image.mimeType },
            { type: "text", text: opts.prompt },
          ]
        : opts.prompt,
      response_format: {
        type: "video",
        duration: `${Math.min(15, Math.max(3, opts.seconds))}s`,
        aspect_ratio: opts.shape === "720x1280" ? "9:16" : "16:9",
        resolution: "720p",
      },
      // Videos take minutes: run in the background and poll, so no request waits on it.
      background: true,
      store: true,
    }),
  });
  if (!it.id) throw new HttpError(502, "Gemini did not start the video");
  return `gemini:${it.id}`;
}

export type VideoStatus = { state: "running"; progress?: number } | { state: "failed"; error: string } | { state: "done"; mp4: Buffer };

/** Checks a video job started by startVideo(). */
export async function videoStatus(jobId: string): Promise<VideoStatus> {
  if (!jobId.startsWith("gemini:")) {
    const job = await openai().videos.retrieve(jobId);
    if (job.status === "failed") return { state: "failed", error: job.error?.message ?? "Generation failed" };
    if (job.status !== "completed") return { state: "running", progress: job.progress ?? 0 };
    const content = await openai().videos.downloadContent(jobId);
    return { state: "done", mp4: Buffer.from(await content.arrayBuffer()) };
  }
  const it = await geminiRest<Interaction>(`/interactions/${encodeURIComponent(jobId.slice(7))}`);
  const status = (it.status ?? "").toLowerCase();
  if (status === "failed" || status === "cancelled" || it.error) return { state: "failed", error: it.error?.message ?? `Video ${status || "failed"}` };
  if (status && status !== "completed") return { state: "running" };
  const video =
    it.output_video ?? it.steps?.flatMap((s) => s.content ?? []).find((c) => c.type === "video" && (c.data || c.uri));
  if (video?.data) return { state: "done", mp4: Buffer.from(video.data, "base64") };
  if (video?.uri) {
    const res = await fetch(video.uri, { headers: { "x-goog-api-key": geminiKey() } });
    if (!res.ok) return { state: "failed", error: `Could not download the video (${res.status})` };
    return { state: "done", mp4: Buffer.from(await res.arrayBuffer()) };
  }
  return status === "completed" ? { state: "failed", error: "Gemini finished without a video" } : { state: "running" };
}
