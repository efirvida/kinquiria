import { rm } from "node:fs/promises";

/** The application folder of the run (playwright.config.ts) goes with it. */
export default async function globalTeardown() {
  const home = process.env.KINQUIRIA_HOME;
  if (home?.includes("wb-home-")) await rm(home, { recursive: true, force: true });
}
