import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

// No test reads or writes the settings, keys or libraries of the person who runs it. The workers inherit the folder.
if (process.env.TEST_WORKER_INDEX === undefined)
  process.env.KINQUIRIA_HOME = mkdtempSync(join(tmpdir(), "wb-home-"));

export default defineConfig({
  testDir: "./src",
  globalSetup: "./src/global-setup.ts",
  globalTeardown: "./src/global-teardown.ts",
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
