// Improving a prompt from a reject comment: what the AI is asked, and how its answer is handled.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { env } from "../src/lib/env.js";
import { buildRequest, currentPrompt, rewrite } from "../src/lib/promptAi.js";

type Item = Parameters<typeof currentPrompt>[0];
const item = (o: Partial<Item>) => ({ source: "AI", kind: "IMAGE", prompt: "made with", nextPrompt: "", title: "T", product: { title: "Floral Collar Abaya", productType: "", tags: "" }, need: null, ...o }) as Item;

describe("the prompt to improve", () => {
  it("is the saved next prompt, else the one it was made with", () => {
    assert.equal(currentPrompt(item({ nextPrompt: "newer" })), "newer");
    assert.equal(currentPrompt(item({})), "made with");
  });
  it("an upload gets a first prompt about its garment, not its title", () => {
    const p = currentPrompt(item({ source: "UPLOAD", prompt: "Dressing while seated" }));
    assert.notEqual(p, "Dressing while seated");
    assert.match(p, /Floral Collar Abaya/);
  });
});

it("the request carries the comment, approved examples and earlier comments", () => {
  const base = { product: "P", need: "N", kind: "IMAGE", prompt: "old", comment: "sleeve too short", examples: ["good one"], earlier: ["wrong colour"] };
  const t = buildRequest(base);
  for (const x of ["old", "sleeve too short", "good one", "wrong colour"]) assert.ok(t.includes(x), x);
  assert.ok(!buildRequest({ ...base, examples: [], earlier: [] }).includes("Approved examples"));
});

describe("the AI's answer", () => {
  const saved = { fetch: globalThis.fetch, key: env.geminiKey };
  let answer = "";
  let busy = 0;
  before(() => {
    env.geminiKey = "test-key";
    globalThis.fetch = (async () => busy-- > 0 ? Response.json({ error: { code: 503, message: "high demand" } }, { status: 503 }) : Response.json({ candidates: [{ content: { role: "model", parts: [{ text: answer }] } }] })) as typeof fetch;
  });
  after(() => {
    globalThis.fetch = saved.fetch;
    env.geminiKey = saved.key;
  });
  it("returns the new prompt", async () => {
    answer = JSON.stringify({ prompt: " Better prompt. " });
    assert.equal(await rewrite("x"), "Better prompt.");
  });
  it("tries again when Gemini is overloaded for a moment", async () => {
    busy = 1;
    answer = JSON.stringify({ prompt: "Second try." });
    assert.equal(await rewrite("x"), "Second try.");
  });
  it("cuts a too long prompt at a sentence", async () => {
    answer = JSON.stringify({ prompt: "A sentence here. ".repeat(200) });
    const p = await rewrite("x");
    assert.ok(p.length <= 1900 && p.endsWith("here."));
  });
  it("an unusable answer is an error, never an empty prompt", async () => {
    answer = "not json";
    await assert.rejects(rewrite("x"), (e: { status?: number }) => e.status === 502);
  });
});
