// "Welcome back" and "last time" are only for a shopper with notes from an earlier visit.
// The model copied them from an example in its instructions even in a first chat, so they are also checked here.
import { langOf, type Lang } from "./device.js";

/** Notes this fresh belong to the same visit: each product page has its own chat, and they share the notes. */
export const SAME_VISIT_MS = 60 * 60 * 1000;

/** True when the shopper's notes were started in a visit before this chat. */
export const cameBefore = (notes: { facts: string[]; since: Date | null }, chatStart: Date) =>
  !!notes.facts.length && !!notes.since && chatStart.getTime() - notes.since.getTime() > SAME_VISIT_MS;

const BACK: [RegExp, string][] = [
  [/\bwelcome\s+back\b/gi, "Welcome"],
  [/\b(good|great|nice|lovely|happy) to (see|have) you (back|again)\b/gi, "Happy to help"],
  [/(أهلاً|اهلا|أهلا|مرحباً|مرحبا)(\s+(بك|بكِ|بكم))?(\s+وسهلاً)?\s+(بعودتك[ِمَ]?|من جديد|مجدداً|مجددا|مرة أخرى)/gu, "أهلاً بك"],
  [/(سعداء|سعيدة|يسعدنا|يسعدني)\s+(ب)?(عودتك[ِمَ]?|رؤيتك[ِمَ]? (مجدداً|مرة أخرى|من جديد))/gu, "يسعدني مساعدتك"],
  [/\b(dobara|phir se|wapsi par)\s+khush\s*-?\s*a+md[ei]+d\b|\bkhush\s*-?\s*a+md[ei]+d\s+(dobara|phir se)\b/gi, "Khush amdeed"],
  [/(دوبارہ|پھر سے|واپسی پر)\s+خوش\s*آمدید/gu, "خوش آمدید"],
];

/** The model sometimes answers with only a word or two ("Abaya"). A shopper can do nothing with that. */
export const isStub = (reply: string) => (reply.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu) ?? []).length < 5;

/** Sentences about an earlier visit. */
const EARLIER =
  /\b(last time|last visit|previous(ly)? (visit|chat|time)|earlier (visit|chat)|when you (last|were last)|you were (last )?looking for)\b|\bfor (him|her|them|(your|the) \w+) again\b|\bstill looking for\b|آخر (مرة|زيارة)|(المرة|الزيارة) (الماضية|السابقة|الأخيرة)|(لوالد|لأم|لأب|له|لها)\S* (مجدداً|مرة أخرى|من جديد) اليوم|\b(pichl[ie]|akhri) (baar|bar|dafa|martaba)\b|(پچھلی|آخری) (بار|دفعہ|مرتبہ)/iu;

const ASK: Record<Lang, string> = {
  en: "What would you like to see today?",
  ar: "ما الذي تود رؤيته اليوم؟",
  ur: "آج آپ کیا دیکھنا چاہیں گے؟",
  "roman-ur": "Aaj aap kya dekhna chahenge?",
};

/**
 * Takes a wrong "welcome back" out of a reply. A returning shopper is welcomed back once, in the first reply of a
 * chat; "last time" stays allowed for them. A shopper who spoke of an earlier visit themselves is not corrected.
 */
export function guardGreeting(opts: { reply: string; message: string; returning: boolean; firstReply: boolean; chosen?: "en" | "ar" }) {
  if (opts.returning && opts.firstReply) return opts.reply;
  let reply = opts.reply;
  for (const [said, instead] of BACK) reply = reply.replace(said, instead);
  if (opts.returning || EARLIER.test(opts.message)) return reply;
  if (!EARLIER.test(reply)) return reply;
  const kept = reply
    .split("\n")
    .map((line) => (line.match(/[^.!?؟۔]+[.!?؟۔]*[\s)*"”]*/gu) ?? [line]).filter((s) => !EARLIER.test(s)).join("").trimEnd())
    .filter(Boolean)
    .join("\n\n")
    .trim();
  return /[?؟]/.test(kept) ? kept : [kept, ASK[langOf(opts.message, opts.chosen)]].filter(Boolean).join(" ");
}
