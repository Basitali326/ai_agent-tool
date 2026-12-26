// Talks to a ClamAV daemon (clamd) with its INSTREAM command, over TCP or a Unix socket.
import net from "node:net";

export type ClamTarget = { host: string; port: number } | { path: string };
export type ScanResult = { status: "CLEAN" } | { status: "INFECTED"; virus: string };

const CHUNK = 64 * 1024;

/** Streams the bytes to clamd. Throws when the scanner is down or gives no clear answer. */
export async function clamdScan(target: ClamTarget, data: Iterable<Uint8Array> | AsyncIterable<Uint8Array>, timeoutMs = 60_000): Promise<ScanResult> {
  const sock = net.connect(target);
  let out = "";
  const reply = new Promise<string>((resolve, reject) => {
    sock.setTimeout(timeoutMs, () => sock.destroy(new Error("Virus scanner timed out")));
    sock.on("error", reject);
    sock.on("data", (d) => (out += d.toString()));
    // clamd may answer and close before it has read everything (file over its size limit).
    sock.on("close", () => (out ? resolve(out) : reject(new Error("Virus scanner closed the connection"))));
  });
  reply.catch(() => undefined); // handled below, also when writing fails first
  const write = (b: Uint8Array) =>
    new Promise<void>((resolve) => {
      if (sock.destroyed || !sock.writable || sock.write(b)) return resolve();
      const done = () => {
        sock.off("drain", done);
        sock.off("close", done);
        resolve();
      };
      sock.on("drain", done);
      sock.on("close", done);
    });
  try {
    await write(Buffer.from("zINSTREAM\0"));
    for await (const part of data) {
      for (let i = 0; i < part.length; i += CHUNK) {
        const chunk = part.subarray(i, i + CHUNK);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(chunk.length);
        await write(len);
        await write(chunk);
      }
    }
    if (sock.writable) sock.end(Buffer.alloc(4)); // zero-length chunk ends the stream
  } catch (e) {
    sock.destroy();
    throw e; // the file itself could not be read
  }
  const text = (await reply).replace(/\0/g, "").trim();
  if (/ FOUND$/.test(text)) return { status: "INFECTED", virus: text.replace(/^stream:\s*/, "").replace(/\s*FOUND$/, "") };
  if (/: OK$/.test(text)) return { status: "CLEAN" };
  throw new Error(text || "no answer");
}
