import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.mjs",
  workers: 1,
  timeout: 120000,
  outputDir: ".local/playwright",
  use: {
    baseURL: "http://127.0.0.1:4285",
    channel: process.env.XP_CHROMIUM === "1" ? undefined : "chrome",
    locale: "zh-CN",
    trace: "off",
    screenshot: "off",
  },
});
