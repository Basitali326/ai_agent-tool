// Speech-to-text with Groq-hosted Whisper, used only when VOICE_PROVIDER=groq (see voice.ts).
import Groq, { toFile } from "groq-sdk";
import { env } from "./env.js";
import { HttpError } from "./http.js";

let client: Groq | null = null;
function groq() {
  if (!env.groqKey) throw new HttpError(503, "Voice input is not set up (GROQ_API_KEY is missing)");
  return (client ??= new Groq({ apiKey: env.groqKey }));
}

const EXT: Record<string, string> = {
  "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "mp4", "audio/x-m4a": "m4a", "audio/m4a": "m4a",
  "audio/aac": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/flac": "flac",
};
export const audioExt = (mime: string) => EXT[mime.split(";")[0].trim().toLowerCase()];

// Whisper reports the language as a name ("arabic") or a code ("ar").
function langCode(l: unknown): string {
  const s = String(l ?? "").toLowerCase();
  if (s === "ar" || s === "arabic") return "ar";
  if (s === "en" || s === "english") return "en";
  return s;
}

/** Transcribes a short clip. Detects Arabic or English; anything else is retried as the shopper's UI language,
 *  because short Gulf Arabic clips are sometimes misheard as Urdu or Persian. */
export async function transcribeGroq(audio: Buffer, mime: string, uiLang: "en" | "ar") {
  const ext = audioExt(mime);
  if (!ext) throw new HttpError(415, "Unsupported audio format");
  const run = async (language?: "en" | "ar") => {
    const r = (await groq().audio.transcriptions.create({
      file: await toFile(audio, `voice.${ext}`, { type: mime.split(";")[0] }),
      model: env.groqSttModel,
      response_format: "verbose_json",
      temperature: 0,
      ...(language ? { language } : {}),
    })) as unknown as { text?: string; language?: string };
    return { text: (r.text ?? "").trim(), language: language ?? langCode(r.language) };
  };
  let r = await run();
  if (r.text && r.language !== "ar" && r.language !== "en") r = await run(uiLang);
  return { text: r.text, language: r.language === "ar" ? ("ar" as const) : ("en" as const) };
}
