// Voice input on Gemini, with a stand-in for Google's API. No key, network or database needed.
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { env } from "../src/lib/env.js";
import { transcribe, voiceProvider, voiceReady } from "../src/lib/voice.js";

const status = (code: number) => (e: unknown) => (e as { status?: number }).status === code;
const realFetch = globalThis.fetch;
const saved = { gemini: env.geminiKey, groq: env.groqKey, voice: process.env.VOICE_PROVIDER };
let sent: { url: string; body: any }[] = [];
let answer: () => Response;
const says = (text: string) => () => Response.json({ candidates: [{ content: { role: "model", parts: [{ text }] } }] });

before(() => {
  globalThis.fetch = (async (url: any, init: any) => {
    sent.push({ url: String(url?.url ?? url), body: JSON.parse(String(init?.body ?? "{}")) });
    return answer();
  }) as typeof fetch;
});
beforeEach(() => {
  sent = [];
  env.geminiKey = "test-key";
  env.groqKey = "";
  process.env.VOICE_PROVIDER = "gemini";
});
after(() => {
  globalThis.fetch = realFetch;
  env.geminiKey = saved.gemini;
  env.groqKey = saved.groq;
  if (saved.voice === undefined) delete process.env.VOICE_PROVIDER;
  else process.env.VOICE_PROVIDER = saved.voice;
});

describe("voice input", () => {
  it("is off until VOICE_PROVIDER is set, and refuses recordings", async () => {
    delete process.env.VOICE_PROVIDER;
    assert.equal(voiceReady(), false);
    await assert.rejects(transcribe(Buffer.from("clip"), "audio/webm", "en"), status(503));
    assert.equal(sent.length, 0);
  });
  it("works with only the Gemini key", () => {
    assert.equal(voiceProvider(), "gemini");
    assert.equal(voiceReady(), true);
  });
  it("can still be switched to Groq", () => {
    process.env.VOICE_PROVIDER = "groq";
    assert.equal(voiceProvider(), "groq");
    assert.equal(voiceReady(), false);
  });
  it("sends the clip to the Gemini chat model and returns the words and language", async () => {
    answer = says('{"text":" أبغى عباية سوداء ","language":"ar"}');
    assert.deepEqual(await transcribe(Buffer.from("clip"), "audio/webm;codecs=opus", "en"), { text: "أبغى عباية سوداء", language: "ar" });
    assert.equal(sent.length, 1);
    assert.ok(sent[0].url.includes(`${env.geminiModel}:generateContent`));
    assert.deepEqual(sent[0].body.contents[0].parts[0].inlineData, { data: Buffer.from("clip").toString("base64"), mimeType: "audio/webm" });
  });
  it("sends iPhone recordings (audio/mp4) as m4a", async () => {
    answer = says('{"text":"hello","language":"en"}');
    await transcribe(Buffer.from("clip"), "audio/mp4", "en");
    assert.equal(sent[0].body.contents[0].parts[0].inlineData.mimeType, "audio/m4a");
  });
  it("gives a plain error when Gemini answers badly or refuses", async () => {
    answer = says("not json");
    await assert.rejects(transcribe(Buffer.from("clip"), "audio/webm", "en"), status(502));
    answer = () => Response.json({ error: { code: 400, message: "bad", status: "INVALID_ARGUMENT" } }, { status: 400 });
    await assert.rejects(transcribe(Buffer.from("clip"), "audio/webm", "en"), status(502));
  });
});
