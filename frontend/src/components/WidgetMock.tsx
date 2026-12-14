"use client";
import type { Design } from "@/lib/types";

const FONTS = { theme: "Georgia, 'Times New Roman', serif", serif: "Georgia, 'Times New Roman', serif", sans: "system-ui, sans-serif" } as const;

const onColor = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const l = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.6 ? "#1d1b19" : "#ffffff";
};

/** Static picture of the storefront widget with the current design, for the Chatbot page. */
export default function WidgetMock({
  design: d,
  color,
  name,
  greeting,
  lang,
}: {
  design: Design;
  color: string;
  name: string;
  greeting: string;
  lang: "en" | "ar";
}) {
  const ar = lang === "ar";
  const pick = (en: string, arv: string) => (ar && arv ? arv : en);
  const on = onColor(color);
  const chips = ar ? ["اعثر على مقاسي", "هل يمكن ارتداؤها جالسة؟", "القماش والعناية"] : ["Find my size", "Can I wear it seated?", "Fabric & care"];
  return (
    <div className="rounded-2xl bg-[repeating-linear-gradient(45deg,#f1f5f9_0_12px,#e2e8f0_12px_24px)] p-4" aria-label="Widget design preview">
      <div
        dir={ar ? "rtl" : "ltr"}
        className={`flex flex-col overflow-hidden border border-black/5 shadow-xl ${d.position === "left" ? "mr-auto" : "ml-auto"}`}
        style={{ width: Math.min(d.width, 360), borderRadius: d.radius, background: d.background, color: d.text, fontFamily: FONTS[d.font] }}
      >
        <div className="flex items-center gap-2 px-4 py-3" style={{ background: color, color: on }}>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold">{pick(name, d.nameAr)}</p>
            {pick(d.subtitle, d.subtitleAr) && <p className="text-[11px] opacity-85">{pick(d.subtitle, d.subtitleAr)}</p>}
          </div>
          {d.arabic && <span className="rounded-full border px-2.5 py-0.5 text-xs" style={{ borderColor: on }}>{ar ? "English" : "العربية"}</span>}
          <span aria-hidden="true">✕</span>
        </div>
        <div className="flex items-center gap-3 border-b border-black/5 px-4 py-2.5" style={{ background: d.surface }}>
          <div className="h-12 w-10 rounded bg-stone-300" style={{ borderRadius: d.radius / 2 }} />
          <div className="text-xs">
            <p className="uppercase tracking-widest opacity-60">{ar ? "تشاهد الآن" : "You're viewing"}</p>
            <p className="text-sm font-semibold">Linen Belted Abaya Set</p>
            <p className="opacity-80">54 · <b style={{ color }}>AED 690.00</b></p>
          </div>
        </div>
        <div className="space-y-2.5 p-4 text-sm">
          <div className="max-w-[86%] border border-black/5 px-3 py-2" style={{ background: d.surface, borderRadius: d.radius }}>{pick(greeting, d.greetingAr)}</div>
          {d.showQuestions && (
            <div className="flex flex-wrap gap-1.5">
              {chips.map((c) => (
                <span key={c} className="rounded-full border px-3 py-1 text-xs" style={{ borderColor: color, color }}>{c}</span>
              ))}
            </div>
          )}
          {d.showMedia && (
            <>
              <p className="text-[10px] uppercase tracking-widest opacity-60">{pick(d.mediaHeading, d.mediaHeadingAr)}</p>
              <div className="flex gap-2">
                {[0, 1].map((i) => (
                  <div key={i} className="relative h-24 w-20 bg-stone-300" style={{ borderRadius: d.radius }}>
                    {i === 0 && <span className="absolute inset-0 m-auto grid size-8 place-items-center rounded-full bg-white/90 text-xs" style={{ color }}>▶</span>}
                  </div>
                ))}
              </div>
            </>
          )}
          {d.showFeedback && <p className="text-xs opacity-60">👍 👎 under replies · ❤️ 👍 😐 👎 on videos</p>}
        </div>
        <div className="flex gap-2 border-t border-black/5 p-3" style={{ background: d.surface }}>
          <div className="flex-1 rounded-full border border-black/15 px-3 py-2 text-xs opacity-60">{pick(d.placeholder, d.placeholderAr)}</div>
          <div className="size-8 rounded-full" style={{ background: color }} />
        </div>
      </div>
      {d.launcher !== "hidden" && (
        <div className={`mt-3 flex ${d.position === "left" ? "justify-start" : "justify-end"}`}>
          <span
            className={`inline-flex items-center gap-2 rounded-full text-xs uppercase tracking-widest shadow-lg ${d.launcher === "icon" || d.launcher === "orb" ? "size-12 justify-center" : "px-4 py-3"}`}
            style={
              d.launcher === "orb"
                ? { background: "radial-gradient(circle at 35% 30%,#3a3340,#121014 70%)", color: "#fff", boxShadow: "0 0 22px 4px rgba(181,64,106,.35)" }
                : { background: color, color: on }
            }
          >
            ✦{d.launcher === "label" && <span>{d.launcherLabel}</span>}
          </span>
        </div>
      )}
      {d.launcher === "hidden" && <p className="mt-3 text-center text-xs text-slate-600">No floating button: the chat opens from your own &quot;Ask AI&quot; button.</p>}
    </div>
  );
}
