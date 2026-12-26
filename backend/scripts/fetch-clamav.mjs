// Vercel build step: puts the ClamAV engine and its virus signatures in clamav/ for the api/scan.js function.
//   clamav/bin   clamd, freshclam      clamav/lib    their libraries
//   clamav/certs signature certificate clamav/db     main, daily and bytecode signatures
// Engine: the official release package, pinned by SHA-256. Signatures: freshclam (database.clamav.net),
// or the official ClamAV container image when that is not reachable. ClamAV checks the signatures' own
// digital signature when it loads them. A failure stops the build, so the previous deployment stays live.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const VERSION = "1.5.2";
const SHA256 = "e92b0f1e5529bbaa4d9534a429c4d1133dbfe477b760365a113e63b54c5dcd75";
const IMAGE = "https://mirror.gcr.io/v2/clamav/clamav";
const OUT = path.resolve("clamav");
const LIBS = [
  "libclamav.so.12", "libclammspack.so.0", "libfreshclam.so.4",
  "libclamunrar.so.12", "libclamunrar_iface.so.12", "libclamunrar_iface.so.12.1.0",
];

async function download(url, headers) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

function run(cmd, args, env) {
  const r = spawnSync(cmd, args, { stdio: "inherit", env: { ...process.env, ...env }, timeout: 180_000 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${path.basename(cmd)} exited with ${r.status ?? r.signal}`);
}

/** Reads one member of an ar archive (a .deb is an ar archive). */
function arMember(buf, wanted) {
  for (let at = 8; at + 60 <= buf.length; ) {
    const name = buf.toString("latin1", at, at + 16).trim().replace(/\/$/, "");
    const size = Number(buf.toString("latin1", at + 48, at + 58).trim());
    if (name === wanted) return buf.subarray(at + 60, at + 60 + size);
    at += 60 + size + (size % 2);
  }
  throw new Error(`${wanted} not found in the ClamAV package`);
}

async function engine(work) {
  const deb = await download(`https://github.com/Cisco-Talos/clamav/releases/download/clamav-${VERSION}/clamav-${VERSION}.linux.x86_64.deb`);
  const sum = createHash("sha256").update(deb).digest("hex");
  if (sum !== SHA256) throw new Error(`ClamAV package checksum is ${sum}, expected ${SHA256}`);
  const tgz = path.join(work, "data.tar.gz");
  writeFileSync(tgz, arMember(deb, "data.tar.gz"));
  run("tar", ["xzf", tgz, "-C", work]);
  const root = path.join(work, "usr/local");
  for (const d of ["bin", "lib", "certs", "db"]) mkdirSync(path.join(OUT, d), { recursive: true });
  for (const [from, name] of [["sbin/clamd", "clamd"], ["bin/freshclam", "freshclam"]]) {
    copyFileSync(path.join(root, from), path.join(OUT, "bin", name));
    chmodSync(path.join(OUT, "bin", name), 0o755);
  }
  // copyFile follows the package's symlinks, so each library is a real file under the name the loader asks for.
  for (const lib of LIBS) copyFileSync(path.join(root, "lib", lib), path.join(OUT, "lib", lib));
  // Not guaranteed in the function's runtime image; the build image is the same Linux.
  const gcc = ["/lib64/libgcc_s.so.1", "/usr/lib64/libgcc_s.so.1", "/lib/x86_64-linux-gnu/libgcc_s.so.1"].find(existsSync);
  if (gcc) copyFileSync(gcc, path.join(OUT, "lib/libgcc_s.so.1"));
  cpSync(path.join(root, "etc/certs"), path.join(OUT, "certs"), { recursive: true });
}

const DB = path.join(OUT, "db");
const hasSignatures = () => ["main", "daily"].every((n) => readdirSync(DB).some((f) => f === `${n}.cvd` || f === `${n}.cld`));

function fromFreshclam(work) {
  const conf = path.join(work, "freshclam.conf");
  writeFileSync(conf, [`DatabaseDirectory ${DB}`, "DatabaseMirror database.clamav.net", "TestDatabases no", "MaxAttempts 2", "ConnectTimeout 20", ""].join("\n"));
  const user = process.getuid?.() === 0 ? ["--user=root"] : [];
  run(path.join(OUT, "bin/freshclam"), [`--config-file=${conf}`, `--cvdcertsdir=${path.join(OUT, "certs")}`, "--stdout", ...user], { LD_LIBRARY_PATH: path.join(OUT, "lib") });
}

async function fromImage(work) {
  const accept = { Accept: "application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json" };
  const index = JSON.parse(await download(`${IMAGE}/manifests/latest`, accept));
  const amd = index.manifests?.find((m) => m.platform?.architecture === "amd64");
  const manifest = amd ? JSON.parse(await download(`${IMAGE}/manifests/${amd.digest}`, accept)) : index;
  // The signatures are the last and by far the largest layer.
  const layer = manifest.layers.reduce((a, b) => (b.size > a.size ? b : a));
  const data = await download(`${IMAGE}/blobs/${layer.digest}`);
  if (`sha256:${createHash("sha256").update(data).digest("hex")}` !== layer.digest) throw new Error("Signature layer checksum mismatch");
  const tgz = path.join(work, "db.tar.gz");
  writeFileSync(tgz, data);
  run("tar", ["xzf", tgz, "-C", work, "var/lib/clamav"]);
  cpSync(path.join(work, "var/lib/clamav"), DB, { recursive: true });
}

const work = mkdtempSync(path.join(tmpdir(), "clamav-"));
try {
  rmSync(OUT, { recursive: true, force: true });
  await engine(work);
  try {
    fromFreshclam(work);
  } catch (e) {
    console.warn(`freshclam could not download the signatures (${e.message}); using the ClamAV container image`);
  }
  if (!hasSignatures()) await fromImage(work);
  if (!hasSignatures()) throw new Error("No virus signatures were downloaded");
  const head = (f) => readFileSync(path.join(DB, f)).toString("latin1", 0, 60).split(":").slice(1, 3).join(", version ");
  for (const f of readdirSync(DB).filter((x) => /\.c[vl]d$/.test(x))) console.log(`ClamAV signatures: ${f} (${head(f)})`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
