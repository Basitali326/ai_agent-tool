"use client";
// The review popup for one item: the image (or video), the prompt it was made with, and approve or
// reject. Everything else (chat title, review note, file, delete) is under "More options".
import { useEffect, useRef, useState } from "react";
import type { Asset } from "@/lib/types";
import { fileUrl, isMaking, noun, promptOf, useVideoOn, type AssetActions } from "@/lib/media";
import { useCan } from "@/lib/useAuth";
import StatusBadge from "./StatusBadge";

export default function MediaPopup({ asset, act, onClose }: { asset: Asset; act: AssetActions; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [a, setA] = useState(asset);
  const [title, setTitle] = useState(asset.title);
  const [prompt, setPrompt] = useState(promptOf(asset));
  const [note, setNote] = useState(asset.reviewNote ?? "");

  useEffect(() => {
    ref.current?.showModal();
  }, []);
  // Follow outside updates (polling) of the same item.
  useEffect(() => setA(asset), [asset]);
  // A reject or an improve changes the saved prompt and note: show them.
  const saved = promptOf(a);
  useEffect(() => setPrompt(saved), [saved]);
  useEffect(() => setNote(a.reviewNote ?? ""), [a.reviewNote]);

  const can = useCan();
  const canEdit = can("media.edit");
  const canApprove = can("media.approve");
  const busy = act.busy === a.id;
  const ai = a.source === "AI";
  const rejected = a.status === "REJECTED";
  const promptEdited = prompt !== saved;
  const detailsEdited = title !== a.title || note !== (a.reviewNote ?? "");
  // Images (AI or uploaded) are edited into a new version; videos are made again from the prompt.
  const videoOn = useVideoOn();
  const canRemake = can("media.generate") && (a.kind === "IMAGE" ? !!a.filePath : ai && videoOn);
  const keep = (out: Asset | null) => out && setA((cur) => ({ ...cur, ...out }));
  const saveEdits = async () => keep(await act.save(a, { title, reviewNote: note, ...(promptEdited && { nextPrompt: ai && prompt.trim() === a.prompt ? "" : prompt.trim() }) }));

  return (
    <dialog
      ref={ref}
      aria-labelledby="media-popup-title"
      onClose={onClose}
      className="m-auto max-h-[92vh] w-[min(96vw,64rem)] overflow-hidden rounded-2xl p-0 shadow-2xl backdrop:bg-slate-900/60"
    >
      <div className="grid max-h-[92vh] md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="grid min-h-64 place-items-center bg-slate-950">
          {!a.filePath ? (
            <p className="p-6 text-sm text-slate-300">{isMaking(a) ? "Still being made…" : a.error ?? "No file"}</p>
          ) : a.kind === "VIDEO" ? (
            <video key={a.id} src={fileUrl(a)} controls autoPlay playsInline className="max-h-[92vh] w-full" />
          ) : (
            <img src={fileUrl(a)} alt={a.title || a.need?.label || a.product?.title || ""} className="max-h-[92vh] w-full object-contain" />
          )}
        </div>

        <div className="flex max-h-[92vh] flex-col overflow-y-auto">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-4">
            <div className="min-w-0 space-y-1">
              <h2 id="media-popup-title" className="truncate text-base font-semibold">
                {a.need?.label ?? a.product?.title ?? `Untitled ${noun(a)}`}
              </h2>
              <StatusBadge s={a.status} />
            </div>
            <button className="btn-ghost px-2.5 py-1" aria-label="Close" onClick={() => ref.current?.close()}>✕</button>
          </div>

          <div className="flex-1 space-y-4 p-4">
            {rejected && a.reviewNote && (
              <div className="rounded-lg bg-slate-100 p-3 text-sm text-slate-700">
                <p className="font-medium">Why it was rejected</p>
                <p className="mt-0.5 break-words">{a.reviewNote}</p>
              </div>
            )}
            <div>
              <label htmlFor="mp-prompt" className="label">{rejected && a.nextPrompt ? "Improved prompt" : ai && !a.nextPrompt ? "Prompt" : "Prompt for the next version"}</label>
              {!ai && <p className="mb-2 text-xs text-slate-500">This {noun(a)} was uploaded, so it was not made from a prompt.</p>}
              <textarea
                id="mp-prompt"
                rows={8}
                className="input text-sm"
                maxLength={4000}
                placeholder={ai ? undefined : "Write what the next version should show"}
                readOnly={!canEdit && !canRemake}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
              {promptEdited && canEdit && (
                <button className="btn-ghost mt-2 w-full" disabled={busy} onClick={saveEdits}>Save prompt</button>
              )}
              {rejected && canApprove && a.reviewNote && !a.nextPrompt && (
                <button className="btn-ghost mt-2 w-full" disabled={busy} onClick={async () => keep(await act.improve(a))}>
                  {busy ? "Working…" : "✦ Improve the prompt from the comment"}
                </button>
              )}
              {canRemake && (
                <button className="btn-ghost mt-2 w-full" disabled={busy || prompt.trim().length < 3} onClick={() => act.regenerate(a, prompt.trim())}>
                  ↻ Make a new version{promptEdited || a.nextPrompt ? " with this prompt" : ""}
                </button>
              )}
              {ai && a.nextPrompt && (
                <details className="mt-3 text-xs text-slate-600">
                  <summary className="cursor-pointer font-medium">Prompt this {noun(a)} was made with</summary>
                  <p className="mt-1 whitespace-pre-wrap break-words">{a.prompt}</p>
                </details>
              )}
            </div>
            <details className="border-t border-slate-100 pt-3">
              <summary className="cursor-pointer text-sm font-medium text-slate-600">More options</summary>
              <div className="mt-3 space-y-4">
                <div>
                  <label htmlFor="mp-title" className="label">Title shown in the chat</label>
                  <input id="mp-title" className="input" maxLength={80} readOnly={!canEdit} value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="mp-note" className="label">Review note</label>
                  <textarea id="mp-note" rows={2} className="input text-sm" maxLength={1000} placeholder="What is good or wrong with it" readOnly={!canEdit && !canApprove} value={note} onChange={(e) => setNote(e.target.value)} />
                </div>
                <p className="break-words text-xs text-slate-500">
                  {a.isMain && "★ Main · "}{ai ? `AI · ${a.model}` : "Uploaded"}{a.previewAt && a.status === "PENDING" && " · Shoppers see it now as an AI preview"} · {new Date(a.createdAt).toLocaleString()}
                  {a.keyword && <code className="block text-[11px]">{a.keyword}</code>}
                </p>
                <div className="flex flex-wrap gap-2">
                  {a.filePath && <a className="btn-ghost" href={fileUrl(a)} target="_blank" rel="noreferrer">Open file</a>}
                  {can("media.delete") && !isMaking(a) && !a.shopifyMediaId && (
                    <button
                      className="btn-ghost text-red-700"
                      disabled={busy}
                      onClick={async () => {
                        if (await act.remove(a)) ref.current?.close();
                      }}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </details>
            {a.error && !isMaking(a) && <p className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{a.error}</p>}
            {act.message.text && (
              <p role={act.message.ok ? "status" : "alert"} className={`rounded-lg p-2 text-xs ${act.message.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
                {act.message.text}
              </p>
            )}
          </div>

          <div className="sticky bottom-0 flex flex-wrap gap-2 border-t border-slate-100 bg-white p-4 empty:hidden">
            {canApprove && (a.status === "PENDING" || a.status === "REJECTED") && (
              <button className="btn-primary flex-1" disabled={busy} onClick={async () => keep(await act.approve(a, note))}>
                {a.status === "REJECTED" ? "Approve anyway" : "Approve"}
              </button>
            )}
            {canApprove && a.status === "PENDING" && (
              <button className="btn-ghost flex-1" disabled={busy} onClick={async () => keep(await act.reject(a, note))}>Reject</button>
            )}
            {canApprove && a.status === "APPROVED" && a.needId && !a.isMain && (
              <button className="btn-primary flex-1" disabled={busy} onClick={async () => keep(await act.makeMain(a))}>★ Make main</button>
            )}
            {canApprove && a.status === "APPROVED" && (
              <button className="btn-ghost" disabled={busy} onClick={async () => keep(await act.unpublish(a))}>Unpublish</button>
            )}
            {detailsEdited && canEdit && <button className="btn-ghost" disabled={busy} onClick={saveEdits}>Save changes</button>}
          </div>
        </div>
      </div>
    </dialog>
  );
}
