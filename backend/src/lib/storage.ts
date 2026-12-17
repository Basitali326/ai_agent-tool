// Storage interface for every stored file. Swap the backend with STORAGE_DRIVER without touching callers.
//   local: files go to backend/uploads/<key> on this machine (dev, or a server with a real disk)
//   blob:  Vercel Blob (needs BLOB_READ_WRITE_TOKEN)
// Default: blob when a Blob token is set, otherwise local. A later S3/R2 bucket is one more driver here.
// A stored "location" is what the driver returns from put(): a relative path (local) or an https URL (bucket).
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { del, put } from "@vercel/blob";

export const UPLOAD_DIR = path.resolve("uploads");
export const isRemote = (p: string) => /^https?:\/\//.test(p);

export type DriverName = "local" | "blob";

export interface StorageDriver {
  name: DriverName;
  /** Saves bytes under key (e.g. "library/2026/12/abc-photo.jpg") and returns the location to store in the DB. */
  put(key: string, data: Buffer, contentType: string): Promise<string>;
}

/** Resolves a local location inside uploads/, refusing anything that escapes it. */
export function localPath(location: string) {
  const full = path.resolve(UPLOAD_DIR, location);
  if (full !== UPLOAD_DIR && !full.startsWith(UPLOAD_DIR + path.sep)) throw new Error("Bad file path");
  return full;
}

const local: StorageDriver = {
  name: "local",
  async put(key, data) {
    const full = localPath(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data);
    return key.split(path.sep).join("/");
  },
};

const blob: StorageDriver = {
  name: "blob",
  async put(key, data, contentType) {
    // Random suffix makes the public URL unguessable.
    const r = await put(key, data, { access: "public", addRandomSuffix: true, contentType });
    return r.url;
  },
};

export function driverName(): DriverName {
  const want = (process.env.STORAGE_DRIVER ?? "").trim().toLowerCase();
  if (want === "local" || want === "blob") return want;
  return process.env.BLOB_READ_WRITE_TOKEN ? "blob" : "local";
}

export const storage = (): StorageDriver => (driverName() === "blob" ? blob : local);

/** Reads a stored file from wherever it lives (works for old locations after a driver switch). */
export async function readStored(location: string) {
  if (!isRemote(location)) return readFile(localPath(location));
  const res = await fetch(location);
  if (!res.ok) throw new Error(`Could not read stored file (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/** Deletes a stored file. Missing files are ignored. */
export async function removeStored(location: string) {
  if (isRemote(location)) {
    if (new URL(location).hostname.endsWith(".blob.vercel-storage.com") && process.env.BLOB_READ_WRITE_TOKEN) await del(location);
    return;
  }
  await unlink(localPath(location)).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
  });
}

/** Express helper: redirect to the bucket URL, or stream the local file. */
export function sendStored(
  res: import("express").Response,
  location: string,
  cache: string,
  opts: { downloadName?: string; contentType?: string } = {},
) {
  if (isRemote(location)) return res.redirect(302, location);
  if (opts.downloadName) res.attachment(opts.downloadName);
  if (opts.contentType) res.type(opts.contentType);
  res.sendFile(localPath(location), { headers: { "Cache-Control": cache } });
}
