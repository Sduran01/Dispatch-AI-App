import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run the real stack on separate ports, so the dev servers on
// 3000/8000 keep running:
// - API on 8001 against the test database (emptied at startup), see
//   backend/scripts/serve_e2e.py.
// - Next.js production build on 3001 (built into .next-e2e) proxying /api to 8001.
const API_PORT = 8001;
const WEB_PORT = 3001;
const WEB_ORIGIN = `http://localhost:${WEB_PORT}`;

export default defineConfig({
  testDir: "./e2e",
  // Tests share one database; run them one at a time.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: WEB_ORIGIN,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `uv --directory ../backend run python -m scripts.serve_e2e --port ${API_PORT} --origin ${WEB_ORIGIN}`,
      url: `http://127.0.0.1:${API_PORT}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npx next build && npx next start --port ${WEB_PORT}`,
      url: `${WEB_ORIGIN}/login`,
      env: { API_ORIGIN: `http://127.0.0.1:${API_PORT}`, NEXT_DIST_DIR: ".next-e2e" },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
