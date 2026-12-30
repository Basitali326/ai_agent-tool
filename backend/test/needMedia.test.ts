// Matching shopper requests to saved media, checked against the real Functional Needs List. No database needed.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchNeeds } from "../src/lib/needs.js";
import { readVerdict } from "../src/lib/previewCheck.js";
import { hasMagnets, hideDrafts, languageNote, namedIn, onlyKind, rankPieces } from "../src/lib/chat.js";
import { cleanWords, needsBrief, pickMedia, pieceInChat, pieceNamed } from "../src/lib/needMedia.js";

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
  const pieces = [{ id: "f", title: "Floral Collar Abaya", assets: [{ needId: needs[0].id, kind: "IMAGE" }, { needId: needs[0].id, kind: "VIDEO" }] }];
  it("has every need, and what is saved for the piece in the chat", () => {
    const text = needsBrief(needs, pieces, pieces[0]);
    for (const n of needs) assert.ok(text.includes(`- ${n.code}: ${n.label}`), n.code);
    assert.match(text, /now about: Floral Collar Abaya \(id: f\)\. Saved photos and videos of it: seated \(photo and video\)/);
    assert.match(needsBrief(needs, pieces, null), /No single piece is chosen yet/);
    assert.match(needsBrief(needs, pieces, { id: "k", title: "Kandura" }), /Saved photos and videos of it: none/);
  });
});

describe("the piece a chat is about", () => {
  const pieces = [{ id: "a", title: "Wrap Abaya" }, { id: "s", title: "Wrap Abaya Set" }, { id: "f", title: "Floral Collar Abaya" }];
  const at = (...lines: { content: string; cards?: string }[]) => pieceInChat(pieces, lines)?.id ?? null;
  it("is the last one named, and stays while nobody names another", () => {
    assert.equal(at({ content: "We have the Wrap Abaya." }, { content: "The Floral Collar Abaya opens at the front." }, { content: "she is bed-bound" }), "f");
    assert.equal(at({ content: "Here it is", cards: '[{"type":"media","productTitle":"Floral Collar Abaya"}]' }, { content: "show me all" }), "f");
    assert.equal(at({ content: "The Wrap Abaya Set is easy" }), "s");
  });
  it("is nobody's when several were just offered, or none", () => {
    assert.equal(at({ content: "Wrap Abaya or Floral Collar Abaya?" }, { content: "hmm" }), null);
    assert.equal(at({ content: "hello" }), null);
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

describe("search results", () => {
  it("keeps every matching piece, with the one that has the most saved photos first among equals", () => {
    const p = (title: string, saved = 0) => ({ title, tags: "", productType: "Abaya", saved });
    const rows = [p("Pearl Vine Abaya"), p("Scalloped Wave Abaya"), p("Layered Wrap Abaya Set"), p("Gold Vine Wrap Abaya"), p("Floral Collar Abaya", 12)];
    const names = rankPieces(rows, ["abaya"]).map((x) => x.title);
    assert.equal(names.length, 5);
    assert.equal(names[0], "Floral Collar Abaya");
    assert.equal(rankPieces(rows, ["pearl", "abaya"])[0].title, "Pearl Vine Abaya");
  });
});

describe("answers from the accuracy test", () => {
  const p = (title: string, productType = "Abaya", description = "") => ({ title, productType, description });
  const all = [p("Gold Vine Wrap Abaya"), p("Layered Wrap Abaya Set"), p("Pearl Vine Abaya", "Abaya", "A magnetic zipper."), p("Qiyafa Kandura", "Kandura")];

  it("searches only the kind of piece that was asked for", () => {
    assert.deepEqual(onlyKind(all, ["kandura", "men"]).map((x) => x.title), ["Qiyafa Kandura"]);
    assert.equal(onlyKind(all, ["abaya", "side", "zip"]).length, 3);
    assert.equal(onlyKind(all, ["velcro"]).length, 4);
  });

  it("shows cards for the pieces the reply names", () => {
    assert.deepEqual(namedIn("The Gold Vine Wrap has a side zip.", all).map((x) => x.title), ["Gold Vine Wrap Abaya"]);
    assert.equal(namedIn("Which of these do you prefer?", all).length, 0);
    assert.equal(namedIn("We have the Layered Wrap Abaya Set and the Pearl Vine Abaya.", all).length, 2);
  });

  it("knows magnets and hides draft policy numbers", () => {
    assert.deepEqual(all.filter(hasMagnets).map((x) => x.title), ["Pearl Vine Abaya"]);
    const text = hideDrafts("within [CONFIRM: 14] days, fee [CONFIRM: AED 25] applies");
    assert.ok(!/CONFIRM|14|25/.test(text), text);
  });

  it("answers Roman Urdu in Roman Urdu and leaves Arabic alone", () => {
    assert.match(languageNote("Ammi ke pair par plaster hai, mujhe tasveer dikhao", "en")!, /Roman Urdu/);
    assert.match(languageNote("مجھے تصویر دکھائیں")!, /Reply in Urdu/);
    assert.equal(languageNote("أريد كندورة لوالدي", "en"), null);
  });
});
