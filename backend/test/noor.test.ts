// Noor's chat checks: needs only from this chat, a bare "yes", who a piece is for, changing a sent request.
// No database needed: these are the pure parts of lib/noor.ts and lib/needs.ts.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cleanEmail, isBareYes, memoryText, requestToUpdate, saidInChat, splitNeeds, yesNote } from "../src/lib/noor.js";
import { madeFor } from "../src/lib/needs.js";

const u = (content: string) => ({ role: "user", content });
const n = (content: string) => ({ role: "assistant", content });

describe("needs on a pre-order", () => {
  // The real chat where a remembered need of the father ended up on the shopper's own request.
  const chat = [
    u("yes the layered abaya"),
    n("The skirt has Velcro to make dressing easier while seated. Would you like to see how the snaps and Velcro openings work?"),
    u("yes show me"),
    n("Would you like to prepare a pre-order for your father?"),
    u("for me"),
    n("Since you are dressing seated and have a weak grip, this set is easy. Would you like to prepare a pre-order for this set?"),
    u("yes i want a preorder but i don't have weak grip"),
  ];

  it("leaves off a need the shopper never said", () => {
    for (const shopperWords of ["", "dresses seated", "yes show me", "yes"])
      assert.deepEqual(splitNeeds([{ need: "Dresses seated", shopperWords }], chat), { said: [], unsaid: ["Dresses seated"] }, shopperWords);
  });

  it("does not take Noor's own words as the shopper's", () => assert.equal(saidInChat("Dresses seated", "dressing seated", chat), false));

  it("keeps a need in the shopper's own words, in English and Arabic", () => {
    assert.ok(saidInChat("Dresses seated", "I sit in a wheelchair", [u("Hi, I sit in a wheelchair.")]));
    assert.ok(saidInChat("Weak grip", "يدي ضعيفة", [u("مرحبا، يدي ضعيفة")]));
  });

  it("keeps a need confirmed with yes to a question about it", () => {
    assert.ok(saidInChat("Dresses seated", "yes", [n("Does he usually sit while dressing?"), u("Yes")]));
    assert.equal(saidInChat("Weak grip", "yes", [n("Does he usually sit while dressing?"), u("Yes")]), false);
  });

  it("keeps needs already on the request being changed", () =>
    assert.deepEqual(splitNeeds([{ need: "Weak grip", shopperWords: "" }], [u("use 0501234567")], ["Weak grip"]).said, ["Weak grip"]));
});

describe("a bare yes", () => {
  it("is recognised", () => {
    for (const t of ["yes", "Yes!", "ok", "yes please", "نعم", "yes show me"]) assert.ok(isBareYes(t), t);
    for (const t of ["yes the layered abaya", "right", "for me", "hello", "yes but not black"]) assert.equal(isBareYes(t), false, t);
  });

  it("tells Noor not to repeat her question", () => {
    const q = "Would you like the Layered Wrap Abaya Set, or a different style?";
    assert.match(yesNote("yes", [n(q)]) ?? "", /Do not ask that question again/);
    assert.equal(yesNote("the second one", [n(q)]), null);
    assert.equal(yesNote("yes", []), null);
    assert.equal(yesNote("yes", [n("Welcome.")]), null);
  });
});

describe("who a piece is for", () => {
  it("reads it from the product", () => {
    assert.equal(madeFor({ title: "Layered Wrap Abaya Set" }), "women");
    assert.equal(madeFor({ title: "Kandura" }), "men");
    assert.equal(madeFor({ title: "Gift card" }), null);
  });
});

describe("changing a sent request", () => {
  const sent = [{ id: "r1", conversationId: "c1", productId: "p1", productTitle: "Layered Wrap Abaya Set", forWhom: "Herself" }];
  const ask = { requestId: "", conversationId: "c1", productId: "p1", productTitle: "Layered Wrap Abaya Set", forWhom: "herself" };
  it("updates the same request", () => {
    assert.equal(requestToUpdate(sent, ask)?.id, "r1");
    assert.equal(requestToUpdate(sent, { ...ask, requestId: "r1", conversationId: "c2" })?.id, "r1");
  });
  it("makes a new one for another piece, another wearer, another chat, or when asked", () => {
    assert.equal(requestToUpdate(sent, { ...ask, productId: "p2", productTitle: "Kandura" }), null);
    assert.equal(requestToUpdate(sent, { ...ask, forWhom: "Mother" }), null);
    assert.equal(requestToUpdate(sent, { ...ask, conversationId: "c2" }), null);
    assert.equal(requestToUpdate(sent, { ...ask, requestId: "new" }), null);
  });
});

describe("memory", () => {
  it("is marked as unconfirmed", () => assert.match(memoryText(["Father: dresses seated"]), /only if the shopper has also said or confirmed it in this chat/));
});

describe("cleanEmail", () => {
  it("accepts a normal address and lower-cases it", () => assert.equal(cleanEmail(" Sara.A@Example.ae "), "sara.a@example.ae"));
  it("rejects what is not an address", () => {
    for (const bad of ["", "sara", "sara@", "sara@home", "a b@x.com", "x@y.com, z@y.com", "<x@y.com>"]) assert.equal(cleanEmail(bad), null, bad);
  });
});
