// Approving media keeps it in the portal and for Noor: nothing is ever sent to Shopify.
// No database needed: the few calls the route makes are stubbed.
import { after, before, beforeEach, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { assets } from "../src/routes/assets.js";
import { db } from "../src/lib/db.js";
import { errorHandler } from "../src/lib/http.js";
import { ALL_PERMISSIONS } from "../src/lib/permissions.js";

const table = db.asset as unknown as Record<string, unknown>;
const names = ["findUnique", "findUniqueOrThrow", "findMany", "update", "updateMany"];
const saved = { fetch: globalThis.fetch, table: names.map((n) => table[n]) };
let item: Record<string, unknown>;
let outside: string[] = [];
let server: Server;
let base = "";

before(async () => {
  const read = async () => item;
  Object.assign(table, {
    findUnique: read,
    findUniqueOrThrow: read,
    findMany: async () => [item],
    update: async ({ data }: { data: object }) => Object.assign(item, data),
    updateMany: async () => ({ count: 0 }),
  });
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (String(url).startsWith(base)) return saved.fetch(url, init);
    outside.push(String(url));
    throw new Error("no request may leave");
  }) as typeof fetch;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { user: object }).user = { id: "u1", role: "ADMIN", permissions: ALL_PERMISSIONS };
    next();
  });
  app.use("/assets", assets);
  app.use(errorHandler);
  await new Promise<void>((done) => (server = app.listen(0, done)));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
after(() => {
  globalThis.fetch = saved.fetch;
  names.forEach((n, i) => (table[n] = saved.table[i]));
  server.close();
});
beforeEach(() => (outside = []));

for (const kind of ["IMAGE", "VIDEO"])
  for (const needId of [null, "need1"])
    it(`approving ${needId ? "need" : "general"} media (${kind}) adds nothing to Shopify`, async () => {
      item = { id: "a1", storeId: "s1", productId: "p1", needId, kind, status: "PENDING", filePath: "/uploads/a1.png", shopifyMediaId: null, isMain: true, title: "", prompt: "p" };
      const res = await fetch(`${base}/assets/a1/approve`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      assert.equal(res.status, 200, await res.text());
      assert.equal(item.status, "APPROVED");
      assert.equal(item.shopifyMediaId, null);
      assert.deepEqual(outside, []);
    });
