// The AI video switch: off by default, and no paid request leaves while it is off.
import { after, before, it } from "node:test";
import assert from "node:assert/strict";
import { env } from "../src/lib/env.js";
import { startVideo, videoGenerationOn } from "../src/lib/mediaAi.js";

const saved = { fetch: globalThis.fetch, key: env.geminiKey, on: process.env.VIDEO_GENERATION, media: process.env.MEDIA_PROVIDER };
const put = (k: string, v?: string) => (v === undefined ? delete process.env[k] : (process.env[k] = v));
let calls = 0;
before(() => {
  env.geminiKey = "test-key";
  process.env.MEDIA_PROVIDER = "gemini";
  globalThis.fetch = (async () => (calls++, Response.json({ id: "job1" }))) as typeof fetch;
});
after(() => {
  globalThis.fetch = saved.fetch;
  env.geminiKey = saved.key;
  put("VIDEO_GENERATION", saved.on);
  put("MEDIA_PROVIDER", saved.media);
});
const video = { prompt: "test", seconds: 8, shape: "720x1280" as const };

it("AI videos are off by default and cost nothing", async () => {
  delete process.env.VIDEO_GENERATION;
  assert.equal(videoGenerationOn(), false);
  await assert.rejects(startVideo(video), (e: { status?: number }) => e.status === 403);
  assert.equal(calls, 0);
});
it("VIDEO_GENERATION=on makes them again", async () => {
  process.env.VIDEO_GENERATION = "on";
  assert.equal(await startVideo(video), "gemini:job1");
  assert.equal(calls, 1);
});
