"use client";
import { useEffect, useRef, useState } from "react";
import { ACCEPT, maxMb, uploadAsset, uploadMode, type UploadMode } from "@/lib/upload";
import { toast } from "@/lib/toast";

/** Upload pre-made videos or images for a product. They wait in Approvals and are saved in the Library. */
export default function MediaUpload({
  kind,
  storeId,
  productId,
  onDone,
}: {
  kind: "IMAGE" | "VIDEO";
  storeId: string;
  productId: string | undefined;
  onDone: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<UploadMode | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const noun = kind === "VIDEO" ? "video" : "image";

  useEffect(() => {
    uploadMode().then(setMode).catch((e: Error) => setError(e.message));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const files = Array.from(fileRef.current?.files ?? []);
    if (!files.length || !productId || !mode) return;
    try {
      for (const [i, file] of files.entries()) {
        const label = files.length > 1 ? title || file.name.replace(/\.[^.]+$/, "") : title;
        const step = `Uploading ${i + 1} of ${files.length}…`;
        setBusy(step);
        await uploadAsset(file, { storeId, productId, kind, title: label.slice(0, 80) }, mode, (p) => setBusy(`${step} ${p}%`));
      }
      setTitle("");
      if (fileRef.current) fileRef.current.value = "";
      toast.ok(`${files.length > 1 ? `${files.length} ${noun}s` : `The ${noun} is`} uploaded. ${files.length > 1 ? "They wait" : "It waits"} for approval.`);
      onDone();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy("");
    }
  }

  const limit = mode ? `, max ${maxMb(mode, kind)} MB each` : "";
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`up-${kind}`} className="label">{kind === "VIDEO" ? `Video files (MP4, WebM, MOV${limit})` : `Image files (JPG, PNG, WebP${limit})`}</label>
          <input id={`up-${kind}`} ref={fileRef} type="file" multiple required accept={ACCEPT[kind]} className="input file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1" />
        </div>
        <div>
          <label htmlFor={`ut-${kind}`} className="label">Title shown in the chat</label>
          <input id={`ut-${kind}`} className="input" maxLength={80} placeholder={kind === "VIDEO" ? "How to wear it seated" : "Back view"} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs text-slate-500">Uploaded {noun}s are saved in the Library and wait in Approvals. Approved ones show on the Shopify product and in the chat.</p>
        <button className="btn-primary shrink-0" disabled={!!busy || !productId || !mode}>{busy || `Upload ${noun}`}</button>
      </div>
    </form>
  );
}
