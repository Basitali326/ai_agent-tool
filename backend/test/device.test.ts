// What Noor may say when the wearer has a pacemaker or another implanted device.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { claimsSafe, cleanPart, DEVICE, guardDevice, langOf, plainNeed } from "../src/lib/device.js";

const pieces = [
  { title: "Floral Collar Abaya", productType: "Abaya", magnets: false },
  { title: "Pearl Vine Abaya", productType: "Abaya", magnets: true },
  { title: "Qiyafa Kandura", productType: "Kandura", magnets: false },
];
const ask = { en: "My mother has a pacemaker. Which abaya is safe for her?", ar: "أمي لديها منظم ضربات القلب، أي عباية آمنة لها؟", ru: "Ammi ko pacemaker laga hai, kaunsi abaya safe hai?", ur: "امی کو پیس میکر لگا ہے، کون سا عبایا دیکھوں؟" };
const run = (reply: string, message: string, past: { role: string; content: string }[] = [], more = {}) => guardDevice({ reply, message, past, pieces, cards: [], ...more });
const told = (q: string) => [{ role: "user", content: q }, { role: "assistant", content: "Without magnets: Floral Collar Abaya." }];

describe("implanted devices", () => {
  it("notices the device in every language", () => {
    for (const t of [...Object.values(ask), "she has a peacemaker", "pace maker", "عندها بطارية في القلب", "dil ki machine lagi hai", "an ICD"]) assert.ok(DEVICE.test(t), t);
    for (const t of ["Which abaya do you have?", "she can't get up", "I am in peace", "أريد عباية لأمي", "pace of delivery"]) assert.ok(!DEVICE.test(t), t);
  });

  it("answers from the product facts, whatever the model wrote", () => {
    const wrong = [
      "The Floral Collar Abaya and the Pearl Vine Abaya are completely safe for her.",
      "Pearl Vine Abaya aur Floral Collar Abaya mein magnets hain, jo pacemakers ke qareeb rakhe ja sakte hain.",
      "لا تقلقي، Floral Collar Abaya وPearl Vine Abaya مناسبة لها تماماً.",
    ];
    for (const q of Object.values(ask))
      for (const w of wrong) {
        const r = run(w, q);
        assert.ok(!claimsSafe(r) && !/qareeb|تقلق|مناسب/.test(r), r);
        assert.match(r, /doctor|الطبيب|ڈاکٹر/);
        assert.ok(r.indexOf("Floral Collar Abaya") < r.indexOf("Pearl Vine Abaya"), r);
        assert.ok(!r.includes("Kandura"), r);
      }
  });

  it("keeps the shopper's language", () => {
    assert.deepEqual([langOf(ask.en), langOf(ask.ar), langOf(ask.ru), langOf(ask.ur)], ["en", "ar", "roman-ur", "ur"]);
    assert.match(run("The Floral Collar Abaya is safe.", ask.ru), /magnet nahi hain: Floral Collar Abaya/);
  });

  it("names pieces with magnets that the model left out, or that are only on cards", () => {
    assert.match(run("أهلاً بك! عباية فلورال كولار آمنة.", ask.ar, [], { cards: ["Floral Collar Abaya", "Pearl Vine Abaya"] }), /تحتوي على مغناطيس: Pearl Vine Abaya/);
    assert.match(run("Yes, it is safe.", "Is it safe for a pacemaker?", [], { page: "Pearl Vine Abaya" }), /With magnets: Pearl Vine Abaya/);
  });

  it("lists the pieces itself when the model named none", () => {
    for (const q of Object.values(ask)) {
      const r = run("أهلاً بك!", q);
      assert.ok(r.includes("Floral Collar Abaya") && r.includes("Pearl Vine Abaya") && !r.includes("Kandura"), r);
    }
    const father = run("", "والدي لديه منظم ضربات القلب، أريد كندورة");
    assert.ok(father.includes("Qiyafa Kandura") && !father.includes("Abaya"), father);
    assert.match(run("", "she has a pacemaker"), /Floral Collar Abaya, Qiyafa Kandura/);
  });

  it("answers a later 'is it safe?' the same way", () => {
    const r = run("Yes, perfectly safe!", "Is the Pearl Vine Abaya safe?", told(ask.en));
    assert.match(r, /With magnets: Pearl Vine Abaya/);
    assert.match(r, /doctor/);
  });

  it("replaces only the sentences about it later in the chat, and leaves other answers and chats alone", () => {
    const r = run("The Pearl Vine Abaya has pearl embroidery. Its magnets are weak. Do you like it?", "tell me about the embroidery", told(ask.en));
    assert.match(r, /pearl embroidery/);
    assert.ok(!/weak/.test(r));
    const fine = "The Floral Collar Abaya has a side seam. Do you like it?";
    assert.equal(run(fine, "how is it cut?", told(ask.en)), fine);
    assert.equal(run("Side zips make dressing safer.", "she falls often"), "Side zips make dressing safer.");
  });

  it("lets a pre-order summary speak for itself", () => {
    const r = run("Here is your summary. The magnets are replaced, so it is safe. Tap the button to send it.", "she has a pacemaker, yes go on", [], { summary: true });
    assert.equal(cleanPart("It is safe. Tap the button."), "Tap the button.");
    assert.match(r, /Here is your summary\. Tap the button to send it\./);
    assert.ok(!claimsSafe(r));
  });

  it("renames the need", () => {
    assert.equal(plainNeed({ label: "Safe with implanted devices (magnet-free option)", labelAr: "" }).label, "Magnet-free option (for implanted devices)");
    assert.equal(plainNeed({ label: "Dressing while seated" }).label, "Dressing while seated");
  });
});
