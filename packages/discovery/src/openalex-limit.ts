/**
 * When OpenAlex gives no more answers today. It answers without a key too, from a small daily amount that everybody on
 * the same network shares (1,000 requests on 2026-12-30), and says in its headers what is left of it.
 */
import type { HttpResponse } from "./http.js";

const FREE = {
  text: "OpenAlex gives no more free answers today to this network. A key of your own, added in Settings, Library and sources, gives more.",
};
const KEYED = { text: "OpenAlex gives no more answers to your key today." };

/** Why asking again is of no use until tomorrow, for the person; nothing when it is. */
export function openAlexUsedUp(response: HttpResponse, keyed: boolean): string | undefined {
  const left = Number(response.headers["x-ratelimit-remaining"] ?? Number.NaN);
  const usedUp = response.status === 429 && left <= 0;
  // Before it had free answers it refused every request without a key in these ways.
  const refused = !keyed && [401, 403, 409].includes(response.status);
  return usedUp || refused ? (keyed ? KEYED : FREE).text : undefined;
}
