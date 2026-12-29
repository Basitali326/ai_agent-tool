// Matching shopper requests to saved media, checked against the real Functional Needs List. No database needed.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchNeeds } from "../src/lib/needs.js";
import { readVerdict } from "../src/lib/previewCheck.js";
import { cleanWords, noteLine, pickMedia, pieceNamed } from "../src/lib/needMedia.js";

// The rows of the needs list migration: id, code, label, helpsWith, category, tasks, prompt, keywords.
const sql = readFileSync(new URL("../prisma/migrations/20261218_needs_list/migration.sql", import.meta.url), "utf8");
const needs = [...sql.matchAll(/^\((.*)\),?\s*$/gm)]
  .map((m) => [...m[1].matchAll(/'((?:[^']|'')*)'/g)].map((x) => x[1].replaceAll("''", "'")))
  .map(([id, code, label, , , , , keywords]) => ({ id, code, label, labelAr: "", keywords }));
const codes = (text: string, inText = false) => matchNeeds(text, needs, inText).map((n) => n.code);

describe("reading a shopper's request", () => {
  it("has the whole list to match against", () => assert.equal(needs.length, 100));

  it("finds the need in a normal sentence, in English and Arabic", () => {
    for (const [text, code] of [
      ["My father uses a wheelchair, what is easy for him?", "seated"],
      ["I can only use one hand after a stroke", "onehand"],
      ["show me the hidden zipper please", "grip"],
      ["she has a frozen shoulder", "reach"],
      ["أريد عباية تلبس بيد واحدة", "onehand"],
    ]) assert.ok(codes(text, true).includes(code), `${text} -> ${codes(text, true)}`);
  });

  it("finds nothing in ordinary messages", () => {
    for (const t of ["hello", "yes", "what is the price?", "do you deliver to Dubai?", "I like the black one"]) assert.deepEqual(codes(t, true), [], t);
  });
});

describe("choosing saved media", () => {
  const a = { id: "a", label: "A" }, b = { id: "b", label: "B" };
  const item = (id: string, needId: string | null, productId: string, kind = "IMAGE") => ({ id, needId, productId, kind });
  it("takes the best matching need that has media on this piece, main item first", () => {
    const hit = pickMedia([a, b], [item("1", "b", "p"), item("2", "b", "p"), item("3", "b", "p", "VIDEO"), item("4", "a", "other")], "p");
    assert.equal(hit?.need.id, "b");
    assert.deepEqual(hit?.items.map((i) => i.id), ["1", "3"]);
  });
  it("never takes media of another piece or of no need", () => assert.equal(pickMedia([a], [item("1", "a", "other"), item("2", null, "p")], "p"), null));
});

describe("what Noor is told before she answers", () => {
  const row = (productId: string, title: string, kind = "IMAGE") => ({ productId, kind, product: { title } });
  it("this piece first, then other pieces, then nothing saved", () => {
    assert.match(noteLine("Seated", [row("p", "Kandura"), row("p", "Kandura", "VIDEO")], "p"), /photo and video saved for the piece on this page/);
    assert.match(noteLine("Seated", [row("q", "Pearl Vine Abaya")], "p"), /nothing saved for the piece on this page, but saved for Pearl Vine Abaya \(id: q, made for: women\)/);
    assert.match(noteLine("Seated", [], "p"), /nothing saved yet/);
  });
});

describe("another piece's photo", () => {
  const named = (...texts: string[]) => pieceNamed("Pearl Vine Abaya", "Layered Wrap Abaya Set", texts);
  it("waits until that piece has come up by name", () => {
    assert.equal(named("Show me this abaya seated", "Welcome!"), false);
    assert.ok(named("show me the pearl one", ""));
    assert.ok(named("yes", "Would you like to see the Pearl Vine Abaya?"));
  });
});

describe("words kept for the team", () => {
  it("drops phone numbers and emails", () => assert.equal(cleanWords("velcro 050 123 4567 me@x.com  please"), "velcro please"));
});

describe("the check before a shopper sees an AI preview", () => {
  it("passes only a clear yes", () => {
    assert.equal(readVerdict('{"ok":true,"reason":"Same garment."}').ok, true);
    for (const raw of ['{"ok":false,"reason":"Different colour."}', '{"ok":"true"}', "{}", "not json", undefined]) assert.equal(readVerdict(raw).ok, false, String(raw));
  });
});
