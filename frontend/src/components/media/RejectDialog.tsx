"use client";
// The one reject box for the whole portal. It asks what is wrong, rejects the item, then the AI
// rewrites the prompt from that comment and shows it here to read or change. No image is made.
//   const reject = useRejectBox();
//   const item = await reject(asset); // the rejected item, or null when cancelled
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Asset } from "@/lib/types";
import { useCan } from "@/lib/useAuth";
import { fileUrl, noun } from "@/lib/media";

const REASONS = ["Garment changed", "Embroidery wrong", "Hands or body wrong", "Closure wrong", "Bad background", "Other"];
type Open = { asset: Asset; comment: string; resolve: (a: Asset | null) => void };

const Ctx = createContext<(a: Asset, comment?: string) => Promise<Asset | null>>(async () => null);
export const useRejectBox = () => useContext(Ctx);

export function RejectProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);
  const ask = useCallback((asset: Asset, comment = "") => new Promise<Asset | null>((resolve) => setOpen({ asset, comment, resolve })), []);
  return (
    <Ctx.Provider value={ask}>
      {children}
      {open && (
        <RejectBox
          key={open.asset.id}
          asset={open.asset}
          initial={open.comment}
          onDone={(a) => {
            setOpen(null);
            open.resolve(a);
          }}
        />
      )}
    </Ctx.Provider>
  );
}

const post = (path: string, json: unknown = {}) => api<Asset>(path, { method: "POST", json });

function RejectBox({ asset, initial, onDone }: { asset: Asset; initial: string; onDone: (a: Asset | null) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [reasons, setReasons] = useState<string[]>([]);
  const [comment, setComment] = useState(initial);
  /** Set once the item is rejected: the box then shows the improved prompt. */
  const [rejected, setRejected] = useState<Asset | null>(null);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState<"" | "reject" | "improve" | "save">("");
  const [error, setError] = useState("");
  const canEdit = useCan()("media.edit");

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const other = reasons.includes("Other");
  const text = comment.trim();
  const ready = other ? !!text : !!(text || reasons.length);
  const note = [reasons.filter((r) => r !== "Other").join(", "), text].filter(Boolean).join(". ");

  async function step(name: typeof busy, fn: () => Promise<unknown>) {
    setBusy(name);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  const improve = (a: Asset) =>
    step("improve", async () => {
      const out = await post(`/assets/${a.id}/improve-prompt`);
      setRejected(out);
      setPrompt(out.nextPrompt ?? "");
    });

  async function reject() {
    let done: Asset | null = null;
    await step("reject", async () => {
      done = await post(`/assets/${asset.id}/reject`, { note });
      setRejected(done);
      setPrompt(done.nextPrompt ?? "");
    });
    if (done) await improve(done);
  }

  const changed = !!rejected && prompt.trim() !== (rejected.nextPrompt ?? "");
  async function finish() {
    if (!rejected || !changed || !canEdit) return onDone(rejected);
    await step("save", async () => onDone(await api<Asset>(`/assets/${rejected.id}`, { method: "PATCH", json: { nextPrompt: prompt.trim() } })));
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="reject-title"
      className="m-auto w-[min(94vw,34rem)] rounded-2xl p-0 shadow-xl backdrop:bg-slate-900/50"
      onCancel={(e) => {
        e.preventDefault();
        // Once rejected, unsaved prompt changes are only left with the buttons.
        if (!busy && !changed) onDone(rejected);
      }}
    >
      <div className="max-h-[75vh] space-y-4 overflow-y-auto p-5">
        <div className="flex items-start gap-3">
          {asset.kind === "IMAGE" && asset.filePath && <img src={fileUrl(asset)} alt="" className="h-16 w-14 shrink-0 rounded-lg object-cover object-top" />}
          <div className="min-w-0">
            <h2 id="reject-title" className="text-base font-semibold">{!rejected ? "What is wrong with it?" : busy !== "improve" && rejected.nextPrompt && !error ? "Rejected. Here is the improved prompt" : "Rejected"}</h2>
            <p className="truncate text-sm text-slate-500">{[asset.product?.title, asset.need?.label].filter(Boolean).join(" · ") || asset.title}</p>
          </div>
        </div>

        {!rejected ? (
          <>
            <div role="group" aria-label="Reasons" className="flex flex-wrap gap-2">
              {REASONS.map((r) => {
                const on = reasons.includes(r);
                return (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={on}
                    disabled={!!busy}
                    onClick={() => setReasons((all) => (all.includes(r) ? all.filter((x) => x !== r) : [...all, r]))}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-brand ${on ? "border-brand bg-brand/10 text-brand" : "border-slate-300 text-slate-700 hover:bg-slate-50"}`}
                  >
                    {on && "✓ "}{r}
                  </button>
                );
              })}
            </div>
            <div>
              <label htmlFor="reject-comment" className="label">Comment{other ? "" : " (optional if you picked a reason)"}</label>
              <textarea id="reject-comment" autoFocus rows={3} maxLength={800} className="input text-sm" placeholder="Say what should be different, in any language" value={comment} disabled={!!busy} onChange={(e) => setComment(e.target.value)} />
              <p className="mt-1 text-xs text-slate-500">The AI uses this to improve the prompt. It does not make a new {noun(asset)}.</p>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-slate-600"><span className="font-medium">Your comment:</span> {rejected.reviewNote}</p>
            {busy === "improve" ? (
              <div role="status" className="space-y-2">
                <p className="text-sm text-slate-600">Writing a better prompt from your comment…</p>
                <div className="skeleton h-40" />
              </div>
            ) : prompt || rejected.nextPrompt ? (
              <div>
                <label htmlFor="reject-prompt" className="label">Prompt for the next version</label>
                <textarea id="reject-prompt" rows={9} maxLength={4000} className="input text-sm" readOnly={!canEdit} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
                <p className="mt-1 text-xs text-slate-500">Saved with this {noun(asset)} in the Rejected tab. Open it there to make a new version when you want.</p>
              </div>
            ) : null}
          </>
        )}
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{rejected && busy !== "save" && !changed ? `It is rejected and your comment is saved, but: ${error}` : error}</p>}
      </div>

      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
        {!rejected ? (
          <>
            <button className="btn-ghost" disabled={!!busy} onClick={() => onDone(null)}>Cancel</button>
            <button className="btn-primary" disabled={!ready || !!busy} onClick={reject}>{busy === "reject" ? "Rejecting…" : "Reject and improve prompt"}</button>
          </>
        ) : (
          <>
            {!busy && error && <button className="btn-ghost" onClick={() => improve(rejected)}>Try again</button>}
            <button className="btn-primary" disabled={!!busy} onClick={finish}>{busy === "save" ? "Saving…" : changed && canEdit ? "Save and close" : "Done"}</button>
          </>
        )}
      </div>
    </dialog>
  );
}
