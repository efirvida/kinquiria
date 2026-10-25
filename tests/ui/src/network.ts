import type { BrowserContext } from "@playwright/test";

/** Intercept before navigation. No remote URL is ever continued or fulfilled. */
export async function guardNetwork(context: BrowserContext, origin: string, blocked: string[]) {
  await context.route("**/*", async (route) => {
    if (new URL(route.request().url()).origin === origin) await route.continue();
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
