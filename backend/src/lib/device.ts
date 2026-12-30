// Pacemakers and other implanted devices: Noor may say whether a piece has magnets, never that it is safe.
// A model doesn't always follow that, and once even wrote that magnets may be kept near a pacemaker, so in such a
// chat every sentence about the device or magnets is written here, from the product data, never by the model.

/** The shopper speaks of an implanted device: English (with common misspellings), Arabic, Urdu and Roman Urdu. */
export const DEVICE = new RegExp(
  [
    "p(ea|a|e)ce?[\\s-]?mak\\w*", "defib\\w*", "\\bicd\\b", "\\bimplant\\w*", "neuro-?stimulat\\w*", "\\bshunt\\b",
    "(heart|cardiac)\\s+(device|battery|machine|monitor|implant)", "device\\s+in\\s+(her|his|my|the|their)\\s+(heart|chest)",
    "insulin pump", "dil\\s+(ki|ka|mein|me)\\s+(machine|battery|device|aala)",
    "منظم.{0,8}(ضربات|القلب|قلب)", "بطاري[ةه].{0,4}(القلب|قلب)", "جهاز.{0,10}(القلب|قلب|مزروع)", "صادم", "بيس\\s?ميكر", "قوقع[ةه]",
    "پیس\\s?میکر", "دل\\s+(کی|کا|میں)\\s+(مشین|بیٹری|آلہ)",
  ].join("|"),
  "iu",
);

const CLAIM = [
  // English and Roman Urdu
  /\b(un)?safe(ly|r|st|ty)?\b|\bharmless\b|\b(no|without( any)?|zero|free of) (risks?|danger|worry|worries)\b|\brisk[- ]free\b|\bworry[- ]free\b|\bpeace of mind\b/i,
  /\b(won'?t|will not|doesn'?t|does not|do not|don'?t|cannot|can'?t|never) (affect|interfere|harm|disturb|bother)\b/i,
  /\b(pace-?maker|device|implant)[- ]friendly\b|\b(suitable|fine|ok|okay|good|perfect|ideal) (for|with) (\w+ ){0,3}(pace-?maker|implant\w*|device)/i,
  /\bme?a?h?f(oo|u)z\b|\bbe-?fik(a)?r\b|\b(koi )?(khatra|khatrah|nuqsaan|nuqsan) nah?in?\b/i,
  // Arabic
  /(?<!\p{L})(و|ف)?(ب|ل|ال|بال|لل)?(آمن|امن|أمن|أمان|امان|سلام[ةه]|سلامت)(ة|ه|ها|هما|ا|اً|ًا|ين|ون|ات|ك|كم)?(?!\p{L})/u,
  /(لا|لن|دون|بدون)\s+(أي\s+)?(يؤثر|تؤثر|يضر|تضر|خطر|خطورة|ضرر|قلق)|مناسب[ةه]?\s+(ل|لل)\S*\s?(منظم|جهاز)|(?<!\p{L})(ب)?(اطمئنان|طمأنينة)/u,
  // Urdu
  /محفوظ|حفاظت|بے\s?فکر|(خطرہ|نقصان)\s+نہیں/u,
];

/** True when a text promises that something is safe. Strict on purpose: "not safe" and "safety" count too. */
export const claimsSafe = (text: string) => CLAIM.some((r) => r.test(text));

/** Softer promises. Everyday words elsewhere, so they only count when the talk is about the device or magnets. */
const SOFT = [
  /\b(don'?t|do not|no need to|needn'?t) (you )?worry\b|\bno (problem|issue)s?\b|\bwithout (any )?(problem|issue)s?\b|\bconfiden(t|ce|tly)\b|\bworry\b/i,
  /\b(suit(s|ed|able|ably)?|perfect(ly)?|ideal(ly)?) (for|to )?\s*(her|him|them|your|the wearer|someone|a |an )/i,
  /\bbina kisi (problem|masl[ae]|mushkil|pareshani)\b|\b(fik(a)?r|pareshan) (na|mat|nah?in?)\b|\bmunasib\b/i,
  /(لا|دون|بدون)\s+(أي\s+)?(تقلق|داعي للقلق|مشكل)|(?<!\p{L})(و|ف|ل)?(ال)?(مناسب|ملائم|تناسب|يناسب|تلائم|يلائم|الأنسب|أنسب)/u,
  /فکر\s+نہ|مناسب|موزوں/u,
];
const ABOUT = /magnet|مغناطيس|مقناطیس|\bheart\b|\bcardiac\b|قلب|\bdil\b|(?<!\p{L})دل(?!\p{L})/iu;

/** A sentence of the model that may not be sent in a chat about an implanted device. */
const touches = (s: string) => DEVICE.test(s) || ABOUT.test(s) || claimsSafe(s) || SOFT.some((r) => r.test(s)) || DOCTOR.test(s);


const DOCTOR = /\bdoctors?\b|\bcardiologist\b|\bdaa?ktar\b|طبيب|الطبي[بة]|دكتور|ڈاکٹر/iu;

export type Lang = "en" | "ar" | "ur" | "roman-ur";

/** Language for the fixed sentences below. */
export function langOf(message: string, chosen?: "en" | "ar"): Lang {
  if (/[\u0679\u067E\u0686\u0688\u0691\u06A9\u06AF\u06BA\u06BE\u06C1\u06CC\u06D2]/.test(message)) return "ur";
  if (/[\u0600-\u06FF]/.test(message)) return "ar";
  const roman = message.toLowerCase().match(/\b(hai|hain|hoon|mujhe|meri|mera|mere|ammi|abbu|ke|ki|ka|ko|liye|chahiye|dikhao|kaun|konsi|kaunsi|kya|aur|nahi|nahin|wali|wala|sakti|sakta)\b/g);
  if (new Set(roman ?? []).size >= 2) return "roman-ur";
  return chosen === "ar" ? "ar" : "en";
}

type Piece = { title: string; productType: string; magnets: boolean };

const SAY: Record<Lang, { free: (t: string) => string; magnetic: (t: string) => string; none: string; doctor: string; which: string; swap: string; more: string; summary: string }> = {
  en: {
    free: (t) => `Without magnets, going by our product details: ${t}.`,
    magnetic: (t) => `With magnets: ${t}. Our team can use snaps or a zip instead of magnets.`,
    none: "I can tell you which of our pieces have magnets.",
    doctor: "I can't give medical advice, so please check with the doctor before choosing a piece.",
    which: "Which piece would you like to see?", swap: "Would you like it made without magnets?", more: "Would you like to see more about this one?",
    summary: "Please check the summary on the card.",
  },
  ar: {
    free: (t) => `بدون مغناطيس، حسب بيانات منتجاتنا: ${t}.`,
    magnetic: (t) => `تحتوي على مغناطيس: ${t}. يمكن لفريقنا استخدام كباسات أو سحاب بدلاً من المغناطيس.`,
    none: "يمكنني إخبارك أي القطع تحتوي على مغناطيس.",
    doctor: "لا أستطيع تقديم نصيحة طبية، لذا يرجى استشارة الطبيب قبل اختيار القطعة.",
    which: "أي قطعة تود رؤيتها؟", swap: "هل ترغب في تنفيذها بدون مغناطيس؟", more: "هل ترغب في معرفة المزيد عن هذه القطعة؟",
    summary: "يرجى مراجعة الملخص في البطاقة.",
  },
  ur: {
    free: (t) => `ہماری مصنوعات کی تفصیل کے مطابق ان میں مقناطیس نہیں: ${t}۔`,
    magnetic: (t) => `ان میں مقناطیس ہیں: ${t}۔ ہماری ٹیم مقناطیس کی جگہ اسنیپ یا زپ لگا سکتی ہے۔`,
    none: "میں بتا سکتی ہوں کہ ہمارے کن کپڑوں میں مقناطیس ہیں۔",
    doctor: "میں طبی مشورہ نہیں دے سکتی، اس لیے انتخاب سے پہلے ڈاکٹر سے ضرور پوچھ لیں۔",
    which: "آپ کون سا دیکھنا چاہیں گے؟", swap: "کیا آپ اسے مقناطیس کے بغیر بنوانا چاہیں گے؟", more: "کیا آپ اس کے بارے میں مزید دیکھنا چاہیں گے؟",
    summary: "براہِ کرم کارڈ پر خلاصہ دیکھ لیں۔",
  },
  "roman-ur": {
    free: (t) => `Hamari product details ke mutabiq in mein magnet nahi hain: ${t}.`,
    magnetic: (t) => `In mein magnet hain: ${t}. Hamari team magnet ki jagah snaps ya zip laga sakti hai.`,
    none: "Main bata sakti hoon ke hamare kin kapron mein magnet hain.",
    doctor: "Main medical mashwara nahi de sakti, is liye chunne se pehle doctor se zaroor pooch lein.",
    which: "Aap kaunsa dekhna chahenge?", swap: "Kya aap ise magnet ke baghair banwana chahenge?", more: "Kya aap is ke baare mein mazeed dekhna chahenge?",
    summary: "Baraye meharbani card par summary dekh lein.",
  },
};

export function factsOnly(lang: Lang, pieces: Piece[]) {
  const t = SAY[lang];
  const names = (magnets: boolean) => pieces.filter((p) => p.magnets === magnets).map((p) => p.title).join(", ");
  return [names(false) && t.free(names(false)), names(true) && t.magnetic(names(true))].filter(Boolean).join("\n\n") || t.none;
}

/** The model's sentences that say nothing about the device, magnets or safety. */
export const cleanPart = (reply: string) =>
  reply
    .split("\n")
    .map((line) => (line.match(/[^.!?؟۔]+[.!?؟۔]*[\s)*"”]*/gu) ?? [line]).filter((s) => !touches(s)).join("").trimEnd())
    .filter(Boolean)
    .join("\n\n")
    .trim();

const KINDS: [RegExp, RegExp][] = [
  [/abaya|عبا[يیء]/i, /abaya/i],
  [/k[ae]nd[uo]o?ra|dishdash|thobe|كندور|دشداش|ثوب|کندور/i, /kandura/i],
];

function ofKind(pieces: Piece[], message: string) {
  const wanted = KINDS.filter(([said]) => said.test(message)).map(([, piece]) => piece);
  const found = pieces.filter((p) => wanted.some((w) => w.test(`${p.productType} ${p.title}`)));
  return found.length ? found : pieces;
}

/**
 * Makes a reply fit to send when an implanted device is part of the chat. A message about the device, or asking
 * whether something is safe, gets a fixed answer: which pieces have magnets, the doctor, one question.
 * Later in that chat, only the model's sentences that touch the subject are replaced by the facts.
 */
export function guardDevice(opts: {
  reply: string;
  message: string;
  past: { role: string; content: string }[];
  chosen?: "en" | "ar";
  pieces: Piece[];
  /** Titles on the cards of this reply, and of the piece on the page. */
  cards: string[];
  page?: string | null;
  /** A pre-order summary is on a card: it lists the changes itself. */
  summary?: boolean;
}) {
  const { reply, message, pieces } = opts;
  const before = opts.past.some((m) => m.role === "user" && DEVICE.test(m.content));
  const asked = DEVICE.test(message) || (before && (claimsSafe(message) || ABOUT.test(message)));
  if (!asked && !before && !DEVICE.test(reply)) return reply;
  if (!asked && !touches(reply)) return reply;
  const lang = langOf(message, opts.chosen);
  const t = SAY[lang];
  const rest = cleanPart(reply);
  if (opts.summary) return [rest || t.summary, t.doctor].join("\n\n");

  const named = (text: string) => pieces.filter((p) => text.toLowerCase().includes(p.title.toLowerCase()));
  let about = named(message);
  if (!about.length) {
    about = named(reply);
    if (!about.length) about = pieces.filter((p) => opts.cards.includes(p.title));
    if (!about.length) about = pieces.filter((p) => p.title === opts.page);
    // Nothing named anywhere: list the kind the shopper spoke of, or everything, rather than no piece at all.
    if (asked && !about.length) about = ofKind(pieces, message);
    // More than one: every piece of that kind, so none with magnets is left out silently.
    if (asked && about.length > 1) about = pieces.filter((p) => about.some((a) => a.productType === p.productType));
  }
  const facts = factsOnly(lang, about);
  if (!asked) return [facts, rest, t.doctor].filter(Boolean).join("\n\n");
  const question = about.length !== 1 ? t.which : about[0].magnets ? t.swap : t.more;
  return [facts, t.doctor, question].join("\n\n");
}

/** The need is called "Safe with implanted devices" in our list. A shopper, and the model, only see the plain fact. */
export const plainNeed = <N extends { label: string; labelAr?: string }>(n: N): N =>
  claimsSafe(n.label) || claimsSafe(n.labelAr ?? "")
    ? { ...n, label: "Magnet-free option (for implanted devices)", ...(n.labelAr === undefined ? {} : { labelAr: "خيار بدون مغناطيس (للأجهزة المزروعة)" }) }
    : n;
