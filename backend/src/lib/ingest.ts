// Upload checks for every file that enters the Library: real file type, virus scan, image optimisation.
//   1. Type check: the first bytes must match the type the browser claimed (a renamed .exe is refused).
//   2. Virus scan with ClamAV (see lib/scanner.ts): the scan function on Vercel, or the daemon in CLAMAV_HOST.
//      A scanner that is down refuses the upload (fail closed). With no scanner files are marked SKIPPED.
//   3. Optimise images: fix rotation, max 2048 px, WebP, EXIF/GPS removed, plus a 400 px thumbnail.
//      IMAGE_OPTIMIZE=off keeps images as uploaded (thumbnails are still made).
import sharp from "sharp";
import { HttpError } from "./http.js";
import { scan } from "./scanner.js";

const MAX_SIDE = 2048;
const THUMB_SIDE = 400;

const startsWith = (b: Buffer, bytes: number[], at = 0) => bytes.every((x, i) => b[at + i] === x);
const ascii = (b: Buffer, from: number, to: number) => b.subarray(from, to).toString("latin1");

/** The type the bytes actually are, or null when they match no known signature. */
export function sniffType(b: Buffer): string | null {
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (ascii(b, 0, 6) === "GIF87a" || ascii(b, 0, 6) === "GIF89a") return "image/gif";
  if (ascii(b, 0, 4) === "RIFF") {
    const sub = ascii(b, 8, 12);
    if (sub === "WEBP") return "image/webp";
    if (sub === "WAVE") return "audio/wav";
  }
  if (ascii(b, 4, 8) === "ftyp") {
    const brand = ascii(b, 8, 12);
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (brand === "qt  ") return "video/quicktime";
    if (brand.startsWith("M4A")) return "audio/mp4";
    return "video/mp4";
  }
  if (startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])) return "video/webm"; // also audio/webm
  if (ascii(b, 0, 5) === "%PDF-") return "application/pdf";
  if (ascii(b, 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  if (ascii(b, 0, 4) === "OggS") return "audio/ogg";
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06])) return "application/zip"; // docx/xlsx/pptx too
  if (startsWith(b, [0xd0, 0xcf, 0x11, 0xe0])) return "application/x-ole"; // old .doc/.xls/.ppt
  return null;
}

const TEXT_TYPES = new Set(["text/plain", "text/csv", "application/json"]);
const OLE_TYPES = new Set(["application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint"]);
const ZIP_TYPES = new Set([
  "application/zip", "application/x-zip-compressed",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);
const AAC = (b: Buffer) => b[0] === 0xff && (b[1] & 0xf6) === 0xf0;

/** Refuses a file whose bytes don't match the claimed type. */
export function checkType(data: Buffer, claimed: string) {
  if (TEXT_TYPES.has(claimed)) {
    // Text must be text: no NUL bytes, and no HTML/script that a browser could run.
    const head = data.subarray(0, 8192);
    if (head.includes(0)) throw new HttpError(415, "This file is not plain text");
    if (/<\s*(script|html|iframe)\b/i.test(head.toString("utf8"))) throw new HttpError(415, "Text files with HTML or scripts are not allowed");
    return;
  }
  const real = sniffType(data);
  const ok =
    real === claimed ||
    (real === "application/zip" && ZIP_TYPES.has(claimed)) ||
    (real === "application/x-ole" && OLE_TYPES.has(claimed)) ||
    (real === "video/webm" && claimed === "audio/webm") ||
    (real === "video/mp4" && (claimed === "audio/mp4" || claimed === "video/quicktime")) ||
    (real === "audio/wav" && claimed === "audio/x-wav") ||
    (claimed === "audio/aac" && AAC(data));
  if (!ok) throw new HttpError(415, `The file content does not match its type (${claimed}). It may be renamed or damaged.`);
}

/** "CLEAN" when the scan passed, "SKIPPED" when no scanner is set up. Throws HttpError on a virus or a scanner that is down. */
export async function virusScan(data: Buffer, url?: string): Promise<"CLEAN" | "SKIPPED"> {
  const r = await scan(data, url).catch((e: Error) => {
    console.error("Virus scan failed", e);
    throw new HttpError(503, "The virus scanner is not answering, so the file was not saved. Please try again in a minute.");
  });
  if (!r) return "SKIPPED";
  if (r.status === "INFECTED") throw new HttpError(422, `Virus found (${r.virus}). The file was not saved.`);
  return "CLEAN";
}

const OPTIMIZABLE = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const THUMBABLE = new Set([...OPTIMIZABLE, "image/gif"]);

export type Ingested = {
  data: Buffer;
  mimeType: string;
  name: string;
  width?: number;
  height?: number;
  thumb?: Buffer;
  scanStatus: "CLEAN" | "SKIPPED";
};

const withExt = (name: string, ext: string) => (/\.[a-z0-9]{1,5}$/i.test(name) ? name.replace(/\.[a-z0-9]{1,5}$/i, ext) : name + ext);

/** Runs every check and returns the bytes to store. Throws HttpError when the file is refused. */
export async function ingest(data: Buffer, mimeType: string, name: string, opts: { optimize?: boolean; url?: string } = {}): Promise<Ingested> {
  checkType(data, mimeType);
  const scanStatus = await virusScan(data, opts.url);
  const out: Ingested = { data, mimeType, name, scanStatus };
  if (!THUMBABLE.has(mimeType)) return out;
  try {
    const optimize = opts.optimize !== false && process.env.IMAGE_OPTIMIZE !== "off" && OPTIMIZABLE.has(mimeType);
    if (optimize) {
      const { data: webp, info } = await sharp(data)
        .rotate()
        .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });
      Object.assign(out, { data: webp, mimeType: "image/webp", name: withExt(name, ".webp"), width: info.width, height: info.height });
    } else {
      const meta = await sharp(data).metadata();
      Object.assign(out, { width: meta.width, height: meta.height });
    }
    out.thumb = await sharp(out.data, { animated: false })
      .rotate()
      .resize({ width: THUMB_SIDE, height: THUMB_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 72 })
      .toBuffer();
  } catch {
    // sharp could not read it: a broken image is refused rather than stored.
    throw new HttpError(415, "This image could not be read. It may be damaged.");
  }
  return out;
}

/** Thumbnail only (for AI images and Content uploads, whose original file is kept as is). Never throws. */
export async function makeThumb(data: Buffer, mimeType: string) {
  if (!THUMBABLE.has(mimeType)) return undefined;
  try {
    const img = sharp(data, { animated: false }).rotate();
    const meta = await sharp(data).metadata();
    const thumb = await img.resize({ width: THUMB_SIDE, height: THUMB_SIDE, fit: "inside", withoutEnlargement: true }).webp({ quality: 72 }).toBuffer();
    return { thumb, width: meta.width, height: meta.height };
  } catch {
    return undefined;
  }
}
