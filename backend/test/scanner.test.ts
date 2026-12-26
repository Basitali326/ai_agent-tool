// Virus scan tests with a stand-in for clamd and for the scan function. No ClamAV or database needed.
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { virusScan } from "../src/lib/ingest.js";
import { isScanUrl, scannerName, validScanKey } from "../src/lib/scanner.js";
import scanFunction from "../src/scan.js";

const VIRUS = "stand-in virus";
const status = (code: number) => (e: unknown) => (e as { status?: number }).status === code;

/** Minimal clamd: reads one INSTREAM command and answers like clamd does. */
const clamd = net.createServer((sock) => {
  let buf = Buffer.alloc(0);
  sock.on("error", () => undefined);
  sock.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    let at = 10; // "zINSTREAM\0"
    const parts: Buffer[] = [];
    while (buf.length >= at + 4) {
      const len = buf.readUInt32BE(at);
      if (!len) {
        const file = Buffer.concat(parts);
        const answer = file.includes("broken") ? "INSTREAM size limit exceeded. ERROR" : file.includes(VIRUS) ? "stream: Test.Virus FOUND" : "stream: OK";
        return void sock.end(`${answer}\0`);
      }
      if (buf.length < at + 4 + len) return;
      parts.push(buf.subarray(at + 4, at + 4 + len));
      at += 4 + len;
    }
  });
});

/** Stand-in for the deployed scan function. */
let answer = { code: 200, body: JSON.stringify({ status: "CLEAN" }) };
let seen: { key?: string; type?: string; bytes: number } = { bytes: 0 };
const fn = http.createServer(async (req, res) => {
  let bytes = 0;
  for await (const c of req) bytes += (c as Buffer).length;
  seen = { key: req.headers.authorization, type: req.headers["content-type"], bytes };
  res.writeHead(answer.code).end(answer.body);
});

const port = (s: net.Server) => (s.address() as AddressInfo).port;
const ENV = ["CLAMAV_HOST", "VERCEL", "SCAN_URL", "ENCRYPTION_KEY"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));

before(async () => {
  await Promise.all([clamd, fn].map((s) => new Promise<void>((r) => s.listen(0, "127.0.0.1", r))));
});
beforeEach(() => {
  for (const k of ENV) delete process.env[k];
  process.env.ENCRYPTION_KEY = "ab".repeat(32);
});
after(() => {
  clamd.close();
  fn.close();
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
});

describe("virus scan with a ClamAV daemon", () => {
  beforeEach(() => (process.env.CLAMAV_HOST = `127.0.0.1:${port(clamd)}`));
  it("passes a clean file, also one of several chunks", async () => {
    assert.equal(await virusScan(Buffer.from("hello")), "CLEAN");
    assert.equal(await virusScan(Buffer.alloc(3_000_000, 65)), "CLEAN");
  });
  it("refuses a virus", () => assert.rejects(virusScan(Buffer.from(VIRUS)), status(422)));
  it("refuses the file when the scanner gives an error", () => assert.rejects(virusScan(Buffer.from("broken")), status(503)));
  it("refuses the file when the scanner is down", () => {
    process.env.CLAMAV_HOST = "127.0.0.1:1";
    return assert.rejects(virusScan(Buffer.from("hello")), status(503));
  });
});

describe("virus scan on Vercel", () => {
  beforeEach(() => {
    process.env.VERCEL = "1";
    process.env.SCAN_URL = `http://127.0.0.1:${port(fn)}`;
  });
  it("sends the file with a valid key", async () => {
    answer = { code: 200, body: JSON.stringify({ status: "CLEAN" }) };
    assert.equal(await virusScan(Buffer.from("hello")), "CLEAN");
    assert.equal(seen.bytes, 5);
    assert.ok(validScanKey(seen.key));
  });
  it("sends the address of a large file, not its bytes", async () => {
    assert.equal(await virusScan(Buffer.alloc(5 * 1024 * 1024), "https://x.public.blob.vercel-storage.com/incoming/a.mp4"), "CLEAN");
    assert.equal(seen.type, "application/json");
    assert.ok(seen.bytes < 200);
  });
  it("refuses a virus, an error and an unclear answer", async () => {
    answer = { code: 200, body: JSON.stringify({ status: "INFECTED", virus: "Test.Virus" }) };
    await assert.rejects(virusScan(Buffer.from("x")), status(422));
    answer = { code: 503, body: "{}" };
    await assert.rejects(virusScan(Buffer.from("x")), status(503));
    answer = { code: 200, body: "{}" };
    await assert.rejects(virusScan(Buffer.from("x")), status(503));
  });
});

describe("virus scan setup", () => {
  it("marks files as not scanned when there is no scanner", async () => {
    assert.equal(scannerName(), null);
    assert.equal(await virusScan(Buffer.from("hello")), "SKIPPED");
  });
  it("only accepts Vercel Blob addresses", () => {
    assert.ok(isScanUrl("https://x.public.blob.vercel-storage.com/a"));
    for (const u of ["http://x.public.blob.vercel-storage.com/a", "https://evil.com/.blob.vercel-storage.com", "https://blob.vercel-storage.com.evil.com/a", "nope"]) assert.ok(!isScanUrl(u), u);
  });
  it("the scan function refuses callers without the key", async () => {
    const s = http.createServer(scanFunction);
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
    try {
      const url = `http://127.0.0.1:${port(s)}`;
      assert.equal((await fetch(url, { method: "POST", body: "x" })).status, 401);
      assert.equal((await fetch(url, { method: "POST", body: "x", headers: { Authorization: "Bearer wrong" } })).status, 401);
      assert.equal((await fetch(url)).status, 405);
    } finally {
      s.close();
    }
  });
});
