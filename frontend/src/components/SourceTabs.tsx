"use client";

/** "Upload" / "Generate with AI" switch used by the image and video studios. */
export default function SourceTabs({ value, onChange }: { value: "upload" | "ai"; onChange: (v: "upload" | "ai") => void }) {
  return (
    <div role="tablist" aria-label="How to add" className="mb-4 inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
      {([["upload", "Upload"], ["ai", "Generate with AI"]] as const).map(([k, label]) => (
        <button
          key={k}
          role="tab"
          type="button"
          aria-selected={value === k}
          onClick={() => onChange(k)}
          className={`rounded-md px-4 py-1.5 text-sm font-medium ${value === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
