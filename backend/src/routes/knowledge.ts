// Store knowledge for the chatbot: Shopify policies/pages sync, uploaded files and pasted text.
import { Router } from "express";
import { z } from "zod";
import { extractText, getDocumentProxy } from "unpdf";
import { db } from "../lib/db.js";
import { pageQuery, skipTake } from "../lib/paging.js";
import { ah, HttpError } from "../lib/http.js";
import { clearCache, htmlToText, newFileId, saveDoc, syncKnowledge } from "../lib/knowledge.js";
import { can } from "../lib/permissions.js";

export const knowledge = Router();

const storeQ = z.object({ storeId: z.string().min(1) });
export const MAX_FILE_BYTES = 3 * 1024 * 1024; // Vercel caps request bodies at 4.5 MB

knowledge.get("/", can("knowledge.view"), ah(async (req, res) => {
  const { storeId, ...p } = storeQ.and(pageQuery).parse(req.query);
  const [docs, total, cached] = await Promise.all([
    db.knowledgeDoc.findMany({
      where: { storeId },
      orderBy: [{ kind: "asc" }, { title: "asc" }],
      include: { _count: { select: { chunks: true } } },
      ...skipTake(p),
    }),
    db.knowledgeDoc.count({ where: { storeId } }),
    db.answerCache.count({ where: { storeId } }),
  ]);
  res.json({
    cachedAnswers: cached,
    total,
    page: p.page,
    pageSize: p.pageSize,
    docs: docs.map((d) => ({ id: d.id, kind: d.kind, title: d.title, url: d.url, chars: d.chars, sections: d._count.chunks, updatedAt: d.updatedAt })),
  });
}));

knowledge.get("/:id", can("knowledge.view"), ah(async (req, res) => {
  const doc = await db.knowledgeDoc.findUnique({
    where: { id: String(req.params.id) },
    include: { chunks: { select: { id: true, text: true } } },
  });
  if (!doc) throw new HttpError(404, "Not found");
  res.json(doc);
}));

knowledge.post("/sync", can("knowledge.create"), ah(async (req, res) => {
  const { storeId } = storeQ.parse(req.body);
  res.json(await syncKnowledge(storeId));
}));

/** A file (base64) or pasted text becomes one knowledge doc. */
knowledge.post("/files", can("knowledge.create"), ah(async (req, res) => {
  const b = z
    .object({
      storeId: z.string().min(1),
      title: z.string().trim().min(1).max(200),
      data: z.string().optional(), // base64 file contents
      text: z.string().max(500_000).optional(),
    })
    .refine((v) => v.data || v.text, "Send a file or some text")
    .parse(req.body);
  if (!(await db.store.findUnique({ where: { id: b.storeId } }))) throw new HttpError(404, "Store not found");

  let text = b.text ?? "";
  if (b.data) {
    const buf = Buffer.from(b.data, "base64");
    if (buf.length > MAX_FILE_BYTES) throw new HttpError(413, "File is larger than 3 MB");
    const name = b.title.toLowerCase();
    if (name.endsWith(".pdf")) {
      const pdf = await getDocumentProxy(new Uint8Array(buf));
      text = (await extractText(pdf, { mergePages: true })).text;
    } else if (/\.(txt|md|csv|json|html?)$/.test(name)) {
      text = buf.toString("utf8");
      if (/\.html?$/.test(name)) text = htmlToText(text);
    } else {
      throw new HttpError(400, "Use a .pdf, .txt, .md, .csv or .html file");
    }
  }
  text = text.replace(/\r\n/g, "\n").trim();
  if (text.length < 20) throw new HttpError(400, "No readable text found (scanned PDFs have no text layer)");

  const r = await saveDoc({ storeId: b.storeId, kind: "FILE", sourceId: newFileId(), title: b.title, text });
  await clearCache(b.storeId);
  res.status(201).json({ id: r.doc.id, sections: r.chunks });
}));

knowledge.delete("/cache", can("knowledge.delete"), ah(async (req, res) => {
  const { storeId } = storeQ.parse(req.query);
  res.json({ deleted: (await clearCache(storeId)).count });
}));

knowledge.delete("/:id", can("knowledge.delete"), ah(async (req, res) => {
  const doc = await db.knowledgeDoc.delete({ where: { id: String(req.params.id) } });
  await clearCache(doc.storeId);
  res.json({ ok: true });
}));
