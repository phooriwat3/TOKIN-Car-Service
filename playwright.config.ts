import { defineConfig, devices } from "@playwright/test";

const localUrl = "http://127.0.0.1:3100";
const targetUrl = process.env.BASE_URL;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: targetUrl || localUrl,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], channel: "chromium" },
    },
  ],
  webServer: targetUrl
    ? undefined
    : {
        command: "npm run dev -- --hostname 127.0.0.1 --port 3100",
        url: `${localUrl}/request/car-service`,
        reuseExistingServer: false,
        timeout: 120 * 1000,
        env: {
          CAR_SERVICE_BACKEND: process.env.E2E_SQL_MODE ? "sqlserver" : "supabase",
          CAR_SERVICE_API_URL: process.env.E2E_SQL_MODE ? "http://127.0.0.1:19999" : "",
          NEXT_PUBLIC_ENABLE_DEMO_MODE: "true",
          NEXT_PUBLIC_SUPABASE_URL: process.env.E2E_DIRECTORY_FIXTURES ? "https://directory.example.test" : "",
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.E2E_DIRECTORY_FIXTURES ? "test-key" : "",
        },
      },
});
