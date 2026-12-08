// Local dev / plain Node server. On Vercel, api/index.js serves the same app.
import app from "./app.js";
import { env } from "./lib/env.js";

app.listen(env.port, () => console.log(`API on http://localhost:${env.port}`));
