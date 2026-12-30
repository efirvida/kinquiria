import type { BrowserContext } from "@playwright/test";

/** Intercept before navigation. No remote URL is ever continued or fulfilled. */
export async function guardNetwork(context: BrowserContext, origin: string, blocked: string[]) {
  await context.route("**/*", async (route) => {
    if (new URL(route.request().url()).origin === origin)
      // A test that ended while an answer was held has its request taken from it.
      await route.continue().catch((error: Error) => {
        if (!error.message.includes("already handled")) throw error;
      });
    else {
      blocked.push(route.request().url());
      await route.abort("blockedbyclient");
    }
  });
  await context.routeWebSocket("**/*", (socket) => {
    blocked.push(socket.url());
    socket.close({ code: 1008, reason: "Static mockups do not use WebSockets" });
  });
}
