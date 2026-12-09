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

const app = express();
app.set("trust proxy", 1);
app.use(helmet());
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

// Storefront widget API: no session, own CORS allow-list. Must sit before the CSRF guard.
app.use("/api/public", publicApi);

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
app.use("/api", requireAuth);
app.use("/api/dashboard", dashboard);
app.use("/api/stores", stores);
app.use("/api/generate", generate);
app.use("/api/assets", assets);
app.use("/api/training", training);
app.use("/api/chatbot", chatbot);
app.use("/api/questions", questions);
app.use("/api/feedback", feedback);
app.use("/api/uploads", uploads);
app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
app.use(errorHandler);

export default app;
