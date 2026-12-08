import type { NextConfig } from "next";

const API = process.env.API_URL ?? "http://localhost:4000";

// Same-origin proxy to the Express API so the httpOnly session cookie just works.
const config: NextConfig = {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API}/api/:path*` }];
  },
};
export default config;
