// "Welcome back" is only for a shopper with notes from an earlier visit.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cameBefore, guardGreeting, isStub } from "../src/lib/greeting.js";
import { memoryText, noorPersona } from "../src/lib/noor.js";

const now = new Date("2026-12-30T12:00:00Z");
const ago = (min: number) => new Date(now.getTime() - min * 60000);
const fix = (reply: string, message = "mother", more = {}) => guardGreeting({ reply, message, returning: false, firstReply: false, ...more });

describe("greeting a shopper", () => {
  it("knows an earlier visit from this one", () => {
    assert.equal(cameBefore({ facts: [], since: null }, now), false);
    assert.equal(cameBefore({ facts: ["Shopping for mother"], since: ago(-2) }, now), false); // saved during this chat
    assert.equal(cameBefore({ facts: ["Shopping for mother"], since: ago(5) }, now), false); // another page, same visit
    assert.equal(cameBefore({ facts: ["Shopping for mother"], since: ago(60 * 24) }, now), true);
    assert.equal(cameBefore({ facts: [], since: ago(60 * 24) }, now), false);
  });

  it("only shows the returning greeting to a returning shopper", () => {
    assert.doesNotMatch(noorPersona("Q", "Noor"), /welcome back|last time you were/i);
    assert.match(noorPersona("Q", "Noor", false, true), /Welcome back! Last time/);
    assert.match(memoryText(["Shopping for mother"], false), /THIS visit/);
  });

  it("takes a wrong welcome back out, as seen on the store", () => {
    assert.equal(fix("Welcome back! What are you looking for, and who is it for?"), "Welcome! What are you looking for, and who is it for?");
    for (const r of [
      "Welcome back! Is it for your mother again today, and what kind of piece would you like to see for her?",
      "Welcome back! Last time you were looking for your father. Is it for him again today?",
      "Welcome back! Is she still looking for an abaya, or would you like to see what we have?",
    ]) assert.equal(fix(r), "Welcome! What would you like to see today?");
  });

  it("does the same in Arabic and Urdu", () => {
    assert.equal(fix("أهلاً بعودتك! في المرة الماضية كنت تبحث عن قطعة لوالدك. ما الذي تبحث عنه؟", "أمي"), "أهلاً بك! ما الذي تبحث عنه؟");
    assert.equal(fix("مرحباً بعودتك!", "أمي"), "أهلاً بك!");
    assert.equal(fix("أهلاً بك! آخر مرة كنت تبحثين عن والدك. ما القطعة المطلوبة؟", "أمي"), "أهلاً بك! ما القطعة المطلوبة؟");
    assert.equal(fix("Dobara khush amdeed! Aap kya dekhna chahenge?", "Ammi ke liye chahiye"), "Khush amdeed! Aap kya dekhna chahenge?");
  });

  it("keeps it for a returning shopper, once", () => {
    const r = "Welcome back! Last time you were looking for your father. Is it for him again today?";
    assert.equal(fix(r, "hi", { returning: true, firstReply: true }), r);
    assert.equal(fix("Welcome back! Last time you mentioned 165 cm, is that still right?", "yes", { returning: true }), "Welcome! Last time you mentioned 165 cm, is that still right?");
  });

  it("notices an answer of only a word or two", () => {
    for (const r of ["Abaya", "Abayas for your mother", "Abayas or something else?", "عباية لوالدتك"]) assert.ok(isStub(r), r);
    for (const r of ["Does he still sit while dressing?", "ما القطعة التي تبحث عنها اليوم؟", "What kind of piece would you like?"]) assert.ok(!isStub(r), r);
  });

  it("leaves ordinary replies alone", () => {
    for (const r of ["The Floral Collar Abaya opens at the back. Would you like to see it?", "Could you say it again in a short sentence?", "We can bring the zip back to the side.", "Here is the wrap again. Do you like it?"]) assert.equal(fix(r), r);
    const mine = "Last time you were looking at the kandura. Shall I show it?";
    assert.equal(fix(mine, "I was here before, what did I see last time?"), mine);
  });
});
