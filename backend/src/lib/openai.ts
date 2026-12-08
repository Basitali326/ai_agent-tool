import OpenAI from "openai";
import { env } from "./env.js";
import { HttpError } from "./http.js";

let client: OpenAI | null = null;
export function openai() {
  if (!env.openaiKey) throw new HttpError(400, "OPENAI_API_KEY is not set in backend/.env");
  return (client ??= new OpenAI({ apiKey: env.openaiKey }));
}
