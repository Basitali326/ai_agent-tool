import { Router } from "express";
import { db } from "../lib/db.js";
import { ah } from "../lib/http.js";

export const dashboard = Router();

dashboard.get("/", ah(async (_req, res) => {
  const [stores, products, pending, approved, generating, examples, activeModel] = await Promise.all([
    db.store.count(),
    db.product.count(),
    db.asset.count({ where: { status: "PENDING" } }),
    db.asset.count({ where: { status: "APPROVED" } }),
    db.asset.count({ where: { status: "GENERATING" } }),
    db.trainingExample.count(),
    db.fineTuneJob.findFirst({ where: { active: true }, select: { fineTunedModel: true } }),
  ]);
  res.json({ stores, products, pending, approved, generating, examples, activeModel: activeModel?.fineTunedModel ?? null });
}));
