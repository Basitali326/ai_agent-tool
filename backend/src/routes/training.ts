// Fine-tuning: Q&A examples -> JSONL -> OpenAI fine-tune job -> activate model.
import { Router } from "express";
import { z } from "zod";
import { toFile } from "openai";
import { db } from "../lib/db.js";
import { pageQuery, paged, skipTake } from "../lib/paging.js";
import { env } from "../lib/env.js";
import { ah, HttpError } from "../lib/http.js";
import { openai } from "../lib/openai.js";
import { BASE_SYSTEM } from "../lib/chat.js";
import { can } from "../lib/permissions.js";

export const training = Router();

const SYSTEM = BASE_SYSTEM;
const MIN_EXAMPLES = 10; // OpenAI requires at least 10 examples

training.get("/examples", can("training.view"), ah(async (req, res) => {
  const p = pageQuery.parse(req.query);
  const [items, total] = await Promise.all([
    db.trainingExample.findMany({ orderBy: { createdAt: "desc" }, ...skipTake(p) }),
    db.trainingExample.count(),
  ]);
  res.json(paged(items, total, p));
}));

training.post("/examples", can("training.edit"), ah(async (req, res) => {
  const b = z.object({ question: z.string().trim().min(2), answer: z.string().trim().min(2) }).parse(req.body);
  res.status(201).json(await db.trainingExample.create({ data: b }));
}));

training.delete("/examples/:id", can("training.edit"), ah(async (req, res) => {
  await db.trainingExample.delete({ where: { id: String(req.params.id) } });
  res.json({ ok: true });
}));

training.get("/jobs", can("training.view"), ah(async (req, res) => {
  const p = pageQuery.parse(req.query);
  const [items, total] = await Promise.all([
    db.fineTuneJob.findMany({ orderBy: { createdAt: "desc" }, ...skipTake(p) }),
    db.fineTuneJob.count(),
  ]);
  res.json(paged(items, total, p));
}));

training.post("/jobs", can("training.run"), ah(async (_req, res) => {
  const examples = await db.trainingExample.findMany();
  if (examples.length < MIN_EXAMPLES) throw new HttpError(400, `Add at least ${MIN_EXAMPLES} examples (you have ${examples.length})`);
  const jsonl = examples
    .map((e) =>
      JSON.stringify({
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: e.question },
          { role: "assistant", content: e.answer },
        ],
      }),
    )
    .join("\n");
  const ai = openai();
  const file = await ai.files.create({ file: await toFile(Buffer.from(jsonl), "training.jsonl"), purpose: "fine-tune" });
  const job = await ai.fineTuning.jobs.create({ training_file: file.id, model: env.fineTuneBase });
  res.status(201).json(
    await db.fineTuneJob.create({
      data: { openaiJobId: job.id, baseModel: env.fineTuneBase, status: job.status, exampleCount: examples.length },
    }),
  );
}));

training.post("/jobs/:id/refresh", can("training.run"), ah(async (req, res) => {
  const j = await db.fineTuneJob.findUnique({ where: { id: String(req.params.id) } });
  if (!j) throw new HttpError(404, "Job not found");
  const job = await openai().fineTuning.jobs.retrieve(j.openaiJobId);
  res.json(
    await db.fineTuneJob.update({
      where: { id: j.id },
      data: { status: job.status, fineTunedModel: job.fine_tuned_model, error: job.error?.message ?? null },
    }),
  );
}));

training.post("/jobs/:id/activate", can("training.run"), ah(async (req, res) => {
  const j = await db.fineTuneJob.findUnique({ where: { id: String(req.params.id) } });
  if (!j?.fineTunedModel) throw new HttpError(409, "Job has no finished model yet");
  await db.$transaction([
    db.fineTuneJob.updateMany({ data: { active: false } }),
    db.fineTuneJob.update({ where: { id: j.id }, data: { active: true } }),
  ]);
  res.json({ ok: true });
}));

/** Try the active fine-tuned model before using it anywhere. */
training.post("/test", can("training.run"), ah(async (req, res) => {
  const { message } = z.object({ message: z.string().trim().min(1).max(2000) }).parse(req.body);
  const active = await db.fineTuneJob.findFirst({ where: { active: true } });
  if (!active?.fineTunedModel) throw new HttpError(409, "No active model; activate a finished job first");
  const r = await openai().chat.completions.create({
    model: active.fineTunedModel,
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: message },
    ],
  });
  res.json({ model: active.fineTunedModel, reply: r.choices[0]?.message.content ?? "" });
}));
