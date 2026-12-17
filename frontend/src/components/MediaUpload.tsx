"use client";
import { useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import { api } from "@/lib/api";
import type { Asset } from "@/lib/types";

type Mode = { blob: boolean; maxVideoMb: number; maxImageMb: number };

const ACCEPT = { VIDEO: "video/mp4,video/webm,video/quicktime", IMAGE: "image/jpeg,image/png,image/webp" } as const;

/** Upload pre-made videos or images into the library. They wait in Approvals like generated media. */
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
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const noun = kind === "VIDEO" ? "video" : "image";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const files = Array.from(fileRef.current?.files ?? []);
    if (!files.length || !productId) return;
    setError("");
    try {
      const mode = await api<Mode>("/uploads/mode");
      const max = (kind === "VIDEO" ? mode.maxVideoMb : mode.maxImageMb) * 1048576;
      for (const [i, file] of files.entries()) {
        if (file.size > max) throw new Error(`${file.name} is larger than ${max / 1048576} MB`);
        const label = files.length > 1 ? `${title || file.name.replace(/\.[^.]+$/, "")}` : title;
        const meta = { storeId, productId, kind, title: label.slice(0, 80) };
        setBusy(`Uploading ${i + 1} of ${files.length}…`);
        if (mode.blob) {
          const blob = await upload(`${kind === "VIDEO" ? "videos" : "images"}/${file.name}`, file, {
            access: "public",
            handleUploadUrl: "/api/uploads/blob",
            clientPayload: JSON.stringify(meta),
            multipart: file.size > 50 * 1048576,
            onUploadProgress: (p) => setBusy(`Uploading ${i + 1} of ${files.length}… ${Math.round(p.percentage)}%`),
          });
          await api<Asset>("/uploads/register", { method: "POST", json: { ...meta, url: blob.url, fileName: file.name, mimeType: file.type, size: file.size } });
        } else {
          const q = new URLSearchParams(meta);
          await api<Asset>(`/uploads/direct?${q}`, {
            method: "POST",
            body: file,
            headers: { "Content-Type": file.type, "X-File-Name": encodeURIComponent(file.name) },
          });
        }
      }
      setTitle("");
      if (fileRef.current) fileRef.current.value = "";
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`up-${kind}`} className="label">{kind === "VIDEO" ? "Video files (MP4, WebM, MOV)" : "Image files (JPG, PNG, WebP)"}</label>
          <input id={`up-${kind}`} ref={fileRef} type="file" multiple required accept={ACCEPT[kind]} className="input file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1" />
        </div>
        <div>
          <label htmlFor={`ut-${kind}`} className="label">Title shown in the chat</label>
          <input id={`ut-${kind}`} className="input" maxLength={80} placeholder={kind === "VIDEO" ? "How to wear it seated" : "Back view"} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs text-slate-500">Uploaded {noun}s wait in Approvals. Approved ones show on the Shopify product and in the chat.</p>
        <button className="btn-primary shrink-0" disabled={!!busy || !productId}>{busy || `Upload ${noun}`}</button>
      </div>
    </form>
  );
}
