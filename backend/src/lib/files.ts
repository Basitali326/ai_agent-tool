// Generated media storage: Vercel Blob in production, local uploads/ folder in dev without a Blob token.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { put } from "@vercel/blob";

export const UPLOAD_DIR = path.resolve("uploads");
const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
export const isRemote = (p: string) => /^https?:\/\//.test(p);

/** Saves a file and returns what to store in Asset.filePath (a Blob URL or a relative local path). */
export async function saveFile(sub: "images" | "videos", name: string, data: Buffer, contentType: string) {
  if (useBlob()) {
    // Random suffix makes the public URL unguessable.
    const blob = await put(`${sub}/${name}`, data, { access: "public", addRandomSuffix: true, contentType });
    return blob.url;
  }
  await mkdir(path.join(UPLOAD_DIR, sub), { recursive: true });
  const rel = `${sub}/${name}`;
  await writeFile(path.join(UPLOAD_DIR, rel), data);
  return rel;
}

export async function readUpload(p: string) {
  if (!isRemote(p)) return readFile(path.join(UPLOAD_DIR, p));
  const res = await fetch(p);
  if (!res.ok) throw new Error(`Could not read stored file (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/** Express helper: redirect to Blob, or stream the local file. */
export function sendStored(res: import("express").Response, p: string, cache: string) {
  if (isRemote(p)) return res.redirect(302, p);
  res.sendFile(path.join(UPLOAD_DIR, p), { headers: { "Cache-Control": cache } });
}
