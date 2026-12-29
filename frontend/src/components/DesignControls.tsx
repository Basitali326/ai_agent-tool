"use client";
import type { Design } from "@/lib/types";

type Set = <K extends keyof Design>(k: K, v: Design[K]) => void;

function Color({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <div className="flex gap-2">
        <input id={id} type="color" className="input h-[38px] w-14 p-1" value={value} onChange={(e) => onChange(e.target.value)} />
        <input aria-label={`${label} hex`} className="input font-mono" value={value} maxLength={7} onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && onChange(e.target.value)} />
      </div>
    </div>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-3 text-sm">
      <input type="checkbox" className="mt-0.5 size-4" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
    </label>
  );
}

function Text({ id, label, value, max, onChange, dir }: { id: string; label: string; value: string; max: number; onChange: (v: string) => void; dir?: "rtl" }) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <input id={id} dir={dir} className="input" maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** Widget design settings, grouped. Values are saved with the chatbot settings. */
export default function DesignControls({ d, set }: { d: Design; set: Set }) {
  return (
    <div className="space-y-6">
      <fieldset className="space-y-4">
        <legend className="mb-2 text-sm font-semibold text-slate-900">Colours and style</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <Color id="d-bg" label="Chat background" value={d.background} onChange={(v) => set("background", v)} />
          <Color id="d-sf" label="Bubbles and cards" value={d.surface} onChange={(v) => set("surface", v)} />
          <Color id="d-tx" label="Text" value={d.text} onChange={(v) => set("text", v)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="d-font" className="label">Font</label>
            <select id="d-font" className="input" value={d.font} onChange={(e) => set("font", e.target.value as Design["font"])}>
              <option value="theme">Same as the store</option>
              <option value="serif">Store heading font (serif)</option>
              <option value="sans">Clean sans-serif</option>
            </select>
          </div>
          <div>
            <label htmlFor="d-r" className="label">Corner rounding: {d.radius}px</label>
            <input id="d-r" type="range" min={0} max={24} className="w-full" value={d.radius} onChange={(e) => set("radius", Number(e.target.value))} />
          </div>
          <div>
            <label htmlFor="d-w" className="label">Window width: {d.width}px</label>
            <input id="d-w" type="range" min={320} max={480} step={10} className="w-full" value={d.width} onChange={(e) => set("width", Number(e.target.value))} />
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-2 text-sm font-semibold text-slate-900">Button and placement</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="d-l" className="label">Floating button</label>
            <select id="d-l" className="input" value={d.launcher} onChange={(e) => set("launcher", e.target.value as Design["launcher"])}>
              <option value="label">Icon and label</option>
              <option value="icon">Icon only</option>
              <option value="orb">Noor orb</option>
              <option value="hidden">Hidden (use an on-page button)</option>
            </select>
          </div>
          <Text id="d-ll" label="Button label" value={d.launcherLabel} max={30} onChange={(v) => set("launcherLabel", v)} />
          <div>
            <label htmlFor="d-p" className="label">Position</label>
            <select id="d-p" className="input" value={d.position} onChange={(e) => set("position", e.target.value as Design["position"])}>
              <option value="right">Bottom right</option>
              <option value="left">Bottom left</option>
            </select>
          </div>
        </div>
        <Text id="d-logo" label="Logo image URL (square, https)" value={d.logoUrl ?? ""} max={500} onChange={(v) => set("logoUrl", v)} />
        <Toggle label="Only on product pages" hint="Hide the chat on the home page, collections and cart." checked={d.productPagesOnly} onChange={(v) => set("productPagesOnly", v)} />
        <Toggle label="Open by itself on the first visit" hint="Once per customer, a few seconds after they arrive and after the newsletter popup is closed." checked={d.autoOpen ?? true} onChange={(v) => set("autoOpen", v)} />
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-2 text-sm font-semibold text-slate-900">Text</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <Text id="d-sub" label="Subtitle under the name" value={d.subtitle} max={60} onChange={(v) => set("subtitle", v)} />
          <Text id="d-ph" label="Message box placeholder" value={d.placeholder} max={60} onChange={(v) => set("placeholder", v)} />
          <Text id="d-mh" label="Media heading" value={d.mediaHeading} max={40} onChange={(v) => set("mediaHeading", v)} />
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-2 text-sm font-semibold text-slate-900">Arabic</legend>
        <Toggle label="Show the English / Arabic switch" hint="The chat flips to right-to-left and the assistant replies in Arabic." checked={d.arabic} onChange={(v) => set("arabic", v)} />
        {d.arabic && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Text id="d-nar" dir="rtl" label="Name (Arabic)" value={d.nameAr} max={40} onChange={(v) => set("nameAr", v)} />
            <Text id="d-gar" dir="rtl" label="Greeting (Arabic)" value={d.greetingAr} max={300} onChange={(v) => set("greetingAr", v)} />
            <Text id="d-sar" dir="rtl" label="Subtitle (Arabic)" value={d.subtitleAr} max={60} onChange={(v) => set("subtitleAr", v)} />
            <Text id="d-par" dir="rtl" label="Placeholder (Arabic)" value={d.placeholderAr} max={60} onChange={(v) => set("placeholderAr", v)} />
            <Text id="d-mar" dir="rtl" label="Media heading (Arabic)" value={d.mediaHeadingAr} max={40} onChange={(v) => set("mediaHeadingAr", v)} />
          </div>
        )}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold text-slate-900">On product pages</legend>
        <Toggle label="Show chat questions" hint="Tap-to-ask buttons from each product's questions, or the defaults below." checked={d.showQuestions} onChange={(v) => set("showQuestions", v)} />
        <Toggle label="Show approved videos and images" hint="How-to-wear cards that play inside the chat." checked={d.showMedia} onChange={(v) => set("showMedia", v)} />
        <Toggle label="Ask shoppers for feedback" hint="👍 👎 under replies and ❤️ 👍 😐 👎 on videos. Results are on the Feedback page." checked={d.showFeedback} onChange={(v) => set("showFeedback", v)} />
      </fieldset>
    </div>
  );
}
