// Vercel Cron: daily sync of every store. Vercel sends "Authorization: Bearer $CRON_SECRET".
import { Router } from "express";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { syncStore } from "../lib/knowledge.js";

export const cron = Router();

cron.get("/sync", ah(async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.get("authorization") !== `Bearer ${secret}`) throw new HttpError(401, "Unauthorized");
  const stores = await db.store.findMany({ select: { id: true, name: true } });
  const results = [];
  for (const s of stores) {
    try {
      results.push({ store: s.name, ...(await syncStore(s.id)) });
    } catch (e) {
      results.push({ store: s.name, error: (e as Error).message });
    }
  }
  console.log("cron sync", JSON.stringify(results));
  res.json({ results });
}));
