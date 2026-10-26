import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./src",
  globalSetup: "./src/global-setup.ts",
  testMatch: "**/*.spec.ts",
  snapshotPathTemplate: "{testDir}/../aria/{projectName}/{arg}{ext}",
  outputDir: "./test-results",
  fullyParallel: false,
  workers: 2,
  retries: 0,
  timeout: 120_000,
  reporter: [["list"], ["json", { outputFile: "./test-results/report.json" }]],
  use: {
    browserName: "chromium",
    viewport: { width: 1440, height: 900 },
    contextOptions: { reducedMotion: "reduce" },
    serviceWorkers: "block",
    // No screenshots or traces (which may contain screenshots) in this unit.
    screenshot: "off",
    trace: "off",
  },
  projects: [
    { name: "light", use: { colorScheme: "light" } },
    { name: "dark", use: { colorScheme: "dark" } },
  ],
});
