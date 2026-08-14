import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  use: {
    trace: "on-first-retry"
  },
  projects: [
    // The capture projects are excluded here so an ordinary test run never
    // rewrites a published asset as a side effect.
    { name: "e2e", testIgnore: [/store-screenshots\.spec\.ts/, /demo\.spec\.ts/] },
    { name: "capture", testMatch: /store-screenshots\.spec\.ts/, timeout: 180_000 },
    { name: "demo", testMatch: /demo\.spec\.ts/, timeout: 120_000 }
  ]
});
