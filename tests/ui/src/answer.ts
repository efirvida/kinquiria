import type { Page } from "@playwright/test";

/**
 * The page is given these answers in the place of the server's, for what the tests of the server already make: `answer` says the
 * result of a call, or nothing when the server answers it.
 */
export async function answerWith(page: Page, answer: (method: string, params: Record<string, unknown>) => unknown): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const call = route.request().postDataJSON() as { method: string; params: Record<string, unknown> };
    const result = answer(call.method, call.params);
    if (result === undefined) return route.fallback();
    const response = await route.fetch({ postData: JSON.stringify({ ...call, method: "app.info", params: {} }) });
    await route.fulfill({ response, json: { ...(await response.json()), result } });
  });
}
