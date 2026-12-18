import "./lib/env.js";
import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { env } from "./lib/env.js";
import { errorHandler } from "./lib/http.js";
import { requireAuth } from "./lib/auth.js";
import { auth } from "./routes/auth.js";
import { stores } from "./routes/stores.js";
import { generate } from "./routes/generate.js";
import { assets } from "./routes/assets.js";
import { training } from "./routes/training.js";
import { dashboard } from "./routes/dashboard.js";
import { chatbot } from "./routes/chatbot.js";
import { publicApi } from "./routes/public.js";
import { questions } from "./routes/questions.js";
import { feedback } from "./routes/feedback.js";
import { uploads } from "./routes/uploads.js";
import { knowledge } from "./routes/knowledge.js";
import { aiLogs } from "./routes/ailogs.js";
import { preorders } from "./routes/preorders.js";
import { cron } from "./routes/cron.js";
import { library } from "./routes/library.js";
import { needs } from "./routes/needs.js";
import { content } from "./routes/content.js";
import { adminLimiter, aiLimiter } from "./lib/limits.js";
import { generateLimiter, onlyStarts, uploadLimiter } from "./lib/quota.js";

const app = express();
app.set("trust proxy", 1);
app.use(helmet());
// Knowledge uploads send files up to 3 MB as base64, so that one route takes a larger body.
app.use("/api/knowledge/files", express.json({ limit: "5mb" }));
// Library uploads send raw bytes of any type (a .json file too), so the JSON parser skips that route.
const json = express.json({ limit: "1mb" });
app.use((req, res, next) => (req.path === "/api/library/direct" ? next() : json(req, res, next)));
app.use(cookieParser());

// Storefront widget API: no session, own CORS allow-list. Must sit before the CSRF guard.
app.use("/api/public", publicApi);

// Vercel Cron (secret-checked inside): daily store sync.
app.use("/api/cron", cron);

// CSRF guard: state-changing requests must come from the portal origin.
app.use((req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  if (origin && origin !== env.frontendOrigin) return res.status(403).json({ error: "Bad origin" });
  next();
});

app.get("/api/health", (_req, res) => res.json({ ok: true }));
app.use("/api/auth", auth);
// Everything below requires a valid super-admin session.
app.use("/api", requireAuth, adminLimiter);
// AI-spending endpoints get a tighter limit on top.
app.use(["/api/training/test", "/api/training/jobs", "/api/chatbot/store/:storeId/preview", "/api/knowledge/files"], (req, res, next) =>
  req.method === "POST" ? aiLimiter(req, res, next) : next(),
);
// Per user per minute on generation and uploads (daily caps are checked in the routes, lib/quota.ts).
// Status checks are polled, so they don't count.
app.use("/api/generate", onlyStarts(generateLimiter, /\/(status|refresh)$/));
app.use(["/api/uploads", "/api/library/direct", "/api/library/blob", "/api/library/register"], onlyStarts(uploadLimiter, /^$/));
app.use("/api/dashboard", dashboard);
app.use("/api/stores", stores);
app.use("/api/generate", generate);
app.use("/api/assets", assets);
app.use("/api/training", training);
app.use("/api/chatbot", chatbot);
app.use("/api/questions", questions);
app.use("/api/feedback", feedback);
app.use("/api/uploads", uploads);
app.use("/api/knowledge", knowledge);
app.use("/api/ai-logs", aiLogs);
app.use("/api/preorders", preorders);
app.use("/api/library", library);
app.use("/api/needs", needs);
app.use("/api/content", content);
app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
app.use(errorHandler);

export default app;
