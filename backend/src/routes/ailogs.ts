// AI call log: every chatbot request to Gemini / Claude / OpenAI, newest first.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah } from "../lib/http.js";
import { can } from "../lib/permissions.js";

export const aiLogs = Router();

const PAGE_SIZE = 10;

aiLogs.get("/", can("ailogs.view"), ah(async (req, res) => {
  const q = z
    .object({
      storeId: z.string().optional(),
      status: z.enum(["ok", "error", ""]).optional(),
      page: z.coerce.number().int().min(1).default(1),
    })
    .parse(req.query);
  const where = {
    storeId: q.storeId || undefined,
    ok: q.status === "ok" ? true : q.status === "error" ? false : undefined,
  };
  const [rows, total, stores] = await Promise.all([
    db.aiLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    db.aiLog.count({ where }),
    db.store.findMany({ select: { id: true, name: true } }),
  ]);
  const names = new Map(stores.map((s) => [s.id, s.name]));
  const since = new Date(Date.now() - 24 * 3600_000);
  const last24 = await db.aiLog.groupBy({ by: ["ok", "provider"], where: { createdAt: { gte: since } }, _count: { _all: true } });
  const sum = (f: (g: (typeof last24)[number]) => boolean) => last24.filter(f).reduce((n, g) => n + g._count._all, 0);
  res.json({
    summary: {
      database: sum((g) => g.provider === "database"),
      ok: sum((g) => g.ok && g.provider !== "database"),
      failed: sum((g) => !g.ok),
    },
    page: q.page,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    total,
    rows: rows.map((r) => ({ ...r, storeName: r.storeId ? names.get(r.storeId) ?? "—" : "—" })),
  });
}));
