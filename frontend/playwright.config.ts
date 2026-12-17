import { defineConfig } from "@playwright/test";

const python = process.platform === "win32" ? "..\\backend\\.venv\\Scripts\\python.exe" : "../backend/.venv/bin/python";

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:5174",
    // Uses the locally installed Chrome; set PW_CHANNEL="" to use Playwright's bundled Chromium.
    channel: process.env.PW_CHANNEL ?? "chrome",
    viewport: { width: 1366, height: 768 },
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: `${python} ../tests/e2e/serve_backend.py`,
      url: "http://127.0.0.1:8001/api/health/",
      timeout: 180_000,
      reuseExistingServer: false,
    },
    {
      command: "npx vite --host 127.0.0.1 --port 5174 --strictPort",
      url: "http://127.0.0.1:5174/login",
      env: { ...(process.env as Record<string, string>), VITE_BACKEND: "http://127.0.0.1:8001" },
      timeout: 60_000,
      reuseExistingServer: false,
    },
  ],
});
