// Functional needs (need -> solution map). Each need can have several images and videos per product.
import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { needsChanged } from "../lib/needs.js";
import { openRequests } from "../lib/needMedia.js";
import { can } from "../lib/permissions.js";

export const needs = Router();

// Any change to a need clears the cached list of active needs (Content pages, Noor).
needs.use((req, res, next) => {
  if (req.method !== "GET") res.on("finish", needsChanged);
  next();
});

const body = z.object({
  label: z.string().trim().min(2).max(80),
  labelAr: z.string().trim().max(80).default(""),
  helpsWith: z.string().trim().max(200).default(""),
  category: z.string().trim().max(120).default(""),
  tasks: z.string().trim().max(200).default(""),
  prompt: z.string().trim().max(1500).default(""),
  imagePrompt: z.string().trim().max(3000).default(""),
  videoPrompt: z.string().trim().max(3000).default(""),
  keywords: z.string().trim().max(500).default(""),
  sortOrder: z.number().int().min(0).max(10000).default(0),
  active: z.boolean().default(true),
});

const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

const withCounts = async () => {
  const [rows, counts] = await Promise.all([
    db.need.findMany({ orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
    db.asset.groupBy({ by: ["needId", "status"], where: { needId: { not: null } }, _count: { _all: true } }),
  ]);
  return rows.map((n) => ({
    ...n,
    media: Object.fromEntries(counts.filter((c) => c.needId === n.id).map((c) => [c.status, c._count._all])),
  }));
};

/** What shoppers asked Noor to see that has no approved media yet. */
needs.get("/requests", can("needs.view", "content.view", "media.view"), ah(async (_req, res) => res.json(await openRequests())));

/** Hides a request from the list (the row stays, so its count is kept). */
needs.post("/requests/:id/dismiss", can("needs.edit"), ah(async (req, res) => {
  const r = await db.mediaRequest.updateMany({ where: { id: String(req.params.id) }, data: { dismissedAt: new Date() } });
  if (!r.count) throw new HttpError(404, "Request not found");
  res.json({ ok: true });
}));

needs.get("/", can("needs.view", "content.view", "media.view"), ah(async (_req, res) => res.json(await withCounts())));

const taken = (e: unknown): never => {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new HttpError(409, "A need with this name already exists");
  throw e;
};

needs.post("/", can("needs.create"), ah(async (req, res) => {
  const b = body.parse(req.body);
  const { code: wanted } = z.object({ code: z.string().trim().max(60).optional() }).parse(req.body);
  // The Need ID from the Functional Needs List when given, else made from the name.
  const code = slug(wanted || b.label);
  if (!code) throw new HttpError(400, "Use letters or numbers in the name");
  res.status(201).json(await db.need.create({ data: { ...b, code } }).catch(taken));
}));

/** The code is fixed once made, because it is part of every media keyword. */
needs.patch("/:id", can("needs.edit"), ah(async (req, res) => {
  const b = body.partial().parse(req.body);
  const n = await db.need.findUnique({ where: { id: String(req.params.id) } });
  if (!n) throw new HttpError(404, "Need not found");
  res.json(await db.need.update({ where: { id: n.id }, data: b }));
}));

needs.delete("/:id", can("needs.delete"), ah(async (req, res) => {
  const id = String(req.params.id);
  if (await db.asset.count({ where: { needId: id } })) throw new HttpError(409, "This need has images or videos. Turn it off instead of deleting it.");
  await db.need.delete({ where: { id } }).catch(() => {
    throw new HttpError(404, "Need not found");
  });
  res.json({ ok: true });
}));
