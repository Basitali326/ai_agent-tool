// The virus scan function on Vercel (api/scan.js). It is separate from the main API because ClamAV needs
// about 1 GB of memory and 140 MB of files. Files never leave this Vercel project.
//   Only the main API calls it, with a key derived from ENCRYPTION_KEY (see lib/scanner.ts).
//   Body: the raw bytes, or JSON { "url": "<Vercel Blob URL>" } for files over the 4.5 MB request limit.
//   Answers { status: "CLEAN" } or { status: "INFECTED", virus }; any other outcome is an error.
// clamd starts with the first scan of a new instance (10 to 30 s) and stays up for the next ones.
import { spawn, type ChildProcess } from "node:child_process";
import { chmod, copyFile, mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { clamdScan } from "./lib/clamd.js";
import { isScanUrl, validScanKey } from "./lib/scanner.js";

// Next to dist/. Not from the working directory: on Vercel that is a level above this folder.
const BUNDLE = process.env.CLAMAV_DIR || fileURLToPath(new URL("../clamav", import.meta.url));
const RUN = process.env.CLAMAV_RUN_DIR || "/tmp/clamav";
const SOCKET = path.join(RUN, "clamd.sock");
const START_TIMEOUT = 90_000;
const env = { ...process.env, LD_LIBRARY_PATH: [path.join(BUNDLE, "lib"), process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") };

/** Newer signatures than the deployment has. Best effort: on any failure the deployed ones are used. */
async function updateSignatures(bin: string, db: string) {
  const conf = path.join(RUN, "freshclam.conf");
  await writeFile(conf, [
    `DatabaseDirectory ${db}`,
    ...(process.env.CLAMAV_MIRROR ? [`PrivateMirror ${process.env.CLAMAV_MIRROR}`] : ["DatabaseMirror database.clamav.net"]),
    "TestDatabases no", "MaxAttempts 1", "ConnectTimeout 5", "ReceiveTimeout 20", "",
  ].join("\n"));
  const user = process.getuid?.() === 0 ? ["--user=root"] : [];
  const p = spawn(bin, [`--config-file=${conf}`, `--cvdcertsdir=${path.join(BUNDLE, "certs")}`, "--stdout", ...user], { env, stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 });
  let log = "";
  p.stdout.on("data", (d) => (log += d));
  p.stderr.on("data", (d) => (log += d));
  const code = await new Promise((resolve) => p.on("error", resolve).on("close", resolve));
  if (code !== 0) console.warn("Virus signatures not updated, using the deployed ones:", String(code), log.slice(-500));
}

async function startClamd(): Promise<ChildProcess> {
  const db = path.join(RUN, "db");
  const tmp = path.join(RUN, "tmp");
  await mkdir(db, { recursive: true });
  await mkdir(tmp, { recursive: true });
  // The bundle is read-only and may lose its execute bits, so the programs run from /tmp.
  for (const name of ["clamd", "freshclam"]) {
    await copyFile(path.join(BUNDLE, "bin", name), path.join(RUN, name));
    await chmod(path.join(RUN, name), 0o755);
  }
  // Links: freshclam replaces a link with a new file when there is an update.
  for (const f of await readdir(path.join(BUNDLE, "db")))
    if (/\.(c[vl]d|sign)$/.test(f)) await symlink(path.join(BUNDLE, "db", f), path.join(db, f)).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "EEXIST") throw e;
    });
  await updateSignatures(path.join(RUN, "freshclam"), db);

  const conf = path.join(RUN, "clamd.conf");
  await writeFile(conf, [
    `LocalSocket ${SOCKET}`, "FixStaleSocket yes", `DatabaseDirectory ${db}`, `CVDCertsDirectory ${path.join(BUNDLE, "certs")}`,
    `TemporaryDirectory ${tmp}`, "Foreground yes", "SelfCheck 0", "MaxThreads 2", "ConcurrentDatabaseReload no",
    // The Library accepts files up to 200 MB. Anything ClamAV could not scan in full counts as a hit, not as clean.
    "StreamMaxLength 210M", "MaxFileSize 210M", "MaxScanSize 420M", "MaxScanTime 200000", "AlertExceedsMax yes", "",
  ].join("\n"));
  const p = spawn(path.join(RUN, "clamd"), [`--config-file=${conf}`], { env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  const keep = (d: Buffer) => (log = (log + d).slice(-2000));
  p.stdout!.on("data", keep);
  p.stderr!.on("data", keep);
  let failed = "";
  p.on("error", (e) => (failed = e.message));
  p.on("exit", (code, signal) => {
    failed ||= `clamd stopped (${signal ?? code})`;
    console.error(failed, log);
    daemon = undefined; // the next scan starts a new one
  });
  for (const until = Date.now() + START_TIMEOUT; Date.now() < until; await sleep(200)) {
    if (failed) throw new Error(failed);
    // An empty scan answers only once the signatures are loaded.
    if (await clamdScan({ path: SOCKET }, [], 5000).then(() => true, () => false)) return p;
  }
  p.kill("SIGKILL");
  throw new Error("clamd did not start in time");
}

let daemon: Promise<ChildProcess> | undefined;
const ready = () => {
  daemon ??= startClamd().catch((e) => {
    daemon = undefined;
    throw e;
  });
  return daemon;
};

async function source(req: IncomingMessage): Promise<AsyncIterable<Uint8Array>> {
  if (!String(req.headers["content-type"]).startsWith("application/json")) return req;
  const parts: Buffer[] = [];
  for await (const c of req) parts.push(c as Buffer);
  const { url } = JSON.parse(Buffer.concat(parts).toString("utf8")) as { url?: string };
  if (!url || !isScanUrl(url)) throw new Error("Unexpected file URL");
  const res = await fetch(url, { redirect: "error" });
  if (!res.ok || !res.body) throw new Error(`Could not read the file (${res.status})`);
  return res.body as unknown as AsyncIterable<Uint8Array>;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const send = (status: number, body: object) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(body));
  };
  if (req.method !== "POST") return send(405, { error: "Method not allowed" });
  if (!validScanKey(req.headers.authorization)) return send(401, { error: "Not allowed" });
  try {
    await ready();
    send(200, await clamdScan({ path: SOCKET }, await source(req), 240_000));
  } catch (e) {
    console.error("Virus scan failed", e);
    send(503, { error: (e as Error).message });
  }
}
