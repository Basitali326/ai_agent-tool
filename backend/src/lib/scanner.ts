// Picks the virus scanner for a file:
//   CLAMAV_HOST set: that ClamAV daemon (own computer or server), e.g. "127.0.0.1:3310".
//   On Vercel:       the api/scan.js function of this same project, which runs ClamAV itself.
//   Otherwise:       none, and files are marked as not scanned.
import { createHmac, timingSafeEqual } from "node:crypto";
import { del, put } from "@vercel/blob";
import { clamdScan, type ScanResult } from "./clamd.js";

/** Vercel refuses request bodies over 4.5 MB; larger files are passed by their Blob URL. */
const MAX_BODY = 4 * 1024 * 1024;

export const scannerName = (): "clamd" | "function" | null =>
  process.env.CLAMAV_HOST?.trim() ? "clamd" : process.env.VERCEL ? "function" : null;

const scanKey = () => {
  if (!process.env.ENCRYPTION_KEY) throw new Error("ENCRYPTION_KEY is not set");
  return createHmac("sha256", process.env.ENCRYPTION_KEY).update("virus-scan").digest("hex");
};

export function validScanKey(header: string | undefined) {
  const want = Buffer.from(`Bearer ${scanKey()}`);
  const got = Buffer.from(header ?? "");
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Only files in Vercel Blob are fetched for scanning. */
export function isScanUrl(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.endsWith(".blob.vercel-storage.com");
  } catch {
    return false;
  }
}

function scanEndpoint() {
  if (process.env.SCAN_URL) return process.env.SCAN_URL;
  const host = process.env.VERCEL_ENV === "production" ? process.env.VERCEL_PROJECT_PRODUCTION_URL : process.env.VERCEL_URL;
  const base = host ? `https://${host}` : process.env.PUBLIC_API_URL?.replace(/\/+$/, "");
  if (!base) throw new Error("the scanner's address is unknown");
  return `${base}/api/scan`;
}

async function callFunction(data: Buffer, url?: string): Promise<ScanResult> {
  let temp: string | undefined;
  try {
    if (!(url && isScanUrl(url)) && data.length > MAX_BODY) {
      temp = (await put("incoming/scan", data, { access: "public", addRandomSuffix: true, contentType: "application/octet-stream" })).url;
      url = temp;
    }
    const byUrl = data.length > MAX_BODY;
    const res = await fetch(scanEndpoint(), {
      method: "POST",
      headers: { Authorization: `Bearer ${scanKey()}`, "Content-Type": byUrl ? "application/json" : "application/octet-stream" },
      body: byUrl ? JSON.stringify({ url }) : new Uint8Array(data),
      redirect: "error",
      signal: AbortSignal.timeout(240_000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`answer ${res.status}: ${text.slice(0, 200)}`);
    const r = JSON.parse(text) as ScanResult;
    if (r.status === "INFECTED" || r.status === "CLEAN") return r;
    throw new Error("no clear answer");
  } finally {
    if (temp) await del(temp).catch((e) => console.error("Virus scan: could not remove temporary copy", e));
  }
}

/** Scans the bytes; null when no scanner is set up. `url` is where the same bytes already are in Vercel Blob. */
export async function scan(data: Buffer, url?: string): Promise<ScanResult | null> {
  const name = scannerName();
  if (!name) return null;
  if (name === "function") return callFunction(data, url);
  const [host, port = "3310"] = process.env.CLAMAV_HOST!.trim().split(":");
  return clamdScan({ host, port: Number(port) }, [data]);
}
