import "./lib/env.js";
import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { env } from "./lib/env.js";
import { errorHandler } from "./lib/http.js";
import { requireAuth } from "./lib/auth.js";
import { auth } from "./routes/auth.js";
import { publicApi } from "./routes/public.js";
import { cron } from "./routes/cron.js";
import { api } from "./api.js";
import { adminLimiter } from "./lib/limits.js";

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
// Everything below needs a valid session; each route then checks its permission.
app.use("/api", requireAuth, adminLimiter, api);
app.use(errorHandler);

export default app;
