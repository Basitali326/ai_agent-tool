// Every signed-in portal route. app.ts puts the session check (requireAuth) in front of this router;
// each route below checks its own permission (lib/permissions.ts), and a test proves none is missing.
import { Router } from "express";
import { stores } from "./routes/stores.js";
import { generate } from "./routes/generate.js";
import { assets } from "./routes/assets.js";
import { training } from "./routes/training.js";
import { dashboard } from "./routes/dashboard.js";
import { chatbot } from "./routes/chatbot.js";
import { questions } from "./routes/questions.js";
import { feedback } from "./routes/feedback.js";
import { uploads } from "./routes/uploads.js";
import { knowledge } from "./routes/knowledge.js";
import { aiLogs } from "./routes/ailogs.js";
import { preorders } from "./routes/preorders.js";
import { library } from "./routes/library.js";
import { needs } from "./routes/needs.js";
import { content } from "./routes/content.js";
import { users, roles } from "./routes/users.js";
import { aiLimiter } from "./lib/limits.js";
import { generateLimiter, onlyStarts, uploadLimiter } from "./lib/quota.js";

export const api = Router();

// AI-spending endpoints get a tighter limit on top.
api.use(["/training/test", "/training/jobs", "/chatbot/store/:storeId/preview", "/knowledge/files"], (req, res, next) =>
  req.method === "POST" ? aiLimiter(req, res, next) : next(),
);
// Per user per minute on generation and uploads (daily caps are checked in the routes, lib/quota.ts).
// Status checks are polled, so they don't count.
api.use("/generate", onlyStarts(generateLimiter, /\/(status|refresh)$/));
api.use(["/uploads", "/library/direct", "/library/blob", "/library/register"], onlyStarts(uploadLimiter, /^$/));

export const API_ROUTERS = {
  "/dashboard": dashboard,
  "/stores": stores,
  "/generate": generate,
  "/assets": assets,
  "/training": training,
  "/chatbot": chatbot,
  "/questions": questions,
  "/feedback": feedback,
  "/uploads": uploads,
  "/knowledge": knowledge,
  "/ai-logs": aiLogs,
  "/preorders": preorders,
  "/library": library,
  "/needs": needs,
  "/content": content,
  "/users": users,
  "/roles": roles,
};
for (const [path, router] of Object.entries(API_ROUTERS)) api.use(path, router);
api.use((_req, res) => res.status(404).json({ error: "Not found" }));
