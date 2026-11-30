import type { NextConfig } from "next";

// FastAPI backend. The browser only talks to this Next.js origin; /api/* is
// forwarded so the API and the app share one origin (no CORS, cookies scoped to
// /api just work). In production a load balancer routes /api/* the same way.
const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // The Playwright tests build into their own folder so they never disturb `next dev`.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  // Authenticated pages render in the browser (auth cookies are scoped to /api,
  // so the Next.js server never sees the session). Cache Components and Partial
  // Prefetching only help server-rendered data, so they are left off.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_ORIGIN}/api/:path*` }];
  },
};

export default nextConfig;
