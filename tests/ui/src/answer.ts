import type { Page } from "@playwright/test";

/**
 * The page is given these answers in the place of the server's, for what the tests of the server already make: `answer` says the
 * result of a call, or nothing when the server answers it. What it throws is a refusal, with its `code`.
 */
export async function answerWith(page: Page, answer: (method: string, params: Record<string, unknown>) => unknown): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const call = route.request().postDataJSON() as { id: string; method: string; params: Record<string, unknown> };
    let result: unknown;
    try {
      result = await answer(call.method, call.params);
    } catch (error) {
      const { code, message, ...more } = error as Error & { code?: string };
      if (code === undefined) throw error;
      return route.fulfill({ json: { id: call.id, ok: false, error: { ...more, code, message } } });
    }
    if (result === undefined) return route.fallback();
    const response = await route.fetch({ postData: JSON.stringify({ ...call, method: "app.info", params: {} }) });
    await route.fulfill({ response, json: { ...(await response.json()), result } });
  });
}

/** What the server says without being asked: from the next load of the page, `tellPage` says it in its place. */
export async function holdEvents(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const Native = window.EventSource;
    const open: EventSource[] = [];
    (window as unknown as { __events: EventSource[] }).__events = open;
    window.EventSource = class extends Native {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        open.push(this);
      }
    };
  });
}
export async function tellPage(page: Page, event: string, data: unknown): Promise<void> {
  await page.evaluate((said) => {
    for (const source of (window as unknown as { __events: EventSource[] }).__events) source.dispatchEvent(new MessageEvent("message", { data: said }));
  }, JSON.stringify({ event, data }));
}
