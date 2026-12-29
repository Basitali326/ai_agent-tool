import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

const req = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Missing env ${k}`);
  return v;
};

export const env = {
  port: Number(process.env.PORT ?? 4000),
  frontendOrigin: process.env.FRONTEND_ORIGIN ?? "http://localhost:3000",
  sessionTtlMs: Number(process.env.SESSION_TTL_MINUTES ?? 60) * 60_000,
  encryptionKey: () => Buffer.from(req("ENCRYPTION_KEY"), "hex"),
  openaiKey: process.env.OPENAI_API_KEY ?? "",
  imageModel: process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-1",
  videoModel: process.env.OPENAI_VIDEO_MODEL ?? "sora-2",
  fineTuneBase: process.env.OPENAI_FINETUNE_BASE_MODEL ?? "gpt-4.1-mini-2025-04-14",
  // Public URL of this API, used in the storefront embed snippet (must be reachable from the store).
  publicApiUrl: (process.env.PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/+$/, ""),
  // Chatbot: "claude" (default), "gemini" (free tier for testing) or "openai" (uses the active fine-tuned model if any).
  chatProvider: (process.env.CHAT_PROVIDER ?? "claude") as "claude" | "gemini" | "openai",
  geminiKey: process.env.GEMINI_API_KEY ?? "",
  geminiModel: process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite",
  claudeModel: process.env.CLAUDE_MODEL ?? "claude-opus-5-5",
  claudeEffort: (process.env.CLAUDE_EFFORT ?? "low") as "low" | "medium" | "high",
  // Voice input with Groq, only when VOICE_PROVIDER=groq (default is Gemini, see lib/voice.ts).
  groqKey: process.env.GROQ_API_KEY ?? "",
  groqSttModel: process.env.GROQ_STT_MODEL ?? "whisper-large-v3",
  chatModel: process.env.OPENAI_CHAT_MODEL ?? "gpt-4.1-mini",
  shopifyApiVersion: process.env.SHOPIFY_API_VERSION ?? "2026-10",
  isProd: process.env.NODE_ENV === "production",
};
