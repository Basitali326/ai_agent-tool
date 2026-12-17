// Generated media storage for Images/Videos. Goes through the storage driver (see storage.ts).
import { readStored, sendStored as send, storage } from "./storage.js";

export { UPLOAD_DIR, isRemote } from "./storage.js";

/** Saves a file and returns what to store in Asset.filePath (a bucket URL or a relative local path). */
export async function saveFile(sub: "images" | "videos", name: string, data: Buffer, contentType: string) {
  return storage().put(`${sub}/${name}`, data, contentType);
}

export const readUpload = (p: string) => readStored(p);

/** Express helper: redirect to the bucket, or stream the local file. */
export function sendStored(res: import("express").Response, p: string, cache: string) {
  send(res, p, cache);
}
