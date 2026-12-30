/**
 * Whether there is a newer version of the application. It asks only when the person presses the button, and it says where the
 * new one is: the application never replaces itself, because its packages are not signed yet (#213).
 */
import type { Methods } from "./methods.js";

type Looked = Methods["app.versions.look"]["result"];

/** The newest version that was published; a trial one is not. */
export const RELEASES = "https://api.github.com/repos/efirvida/kinquiria/releases/latest";
const WAIT_MS = 10_000;
/** Only a page of our own releases is opened: the address comes from outside. */
const PAGE = /^https:\/\/github\.com\/efirvida\/kinquiria\/releases\/[\w./-]+$/;

const numbers = (version: string): number[] | undefined => {
  const found = /^v?(\d+)\.(\d+)\.(\d+)(-[\w.]+)?$/.exec(version);
  // A trial version comes before the one it is a trial of.
  return found === null ? undefined : [+found[1]!, +found[2]!, +found[3]!, found[4] ? 0 : 1];
};
/** Whether `a` is newer than `b`; false when one of the two is not a version. */
export function isNewer(a: string, b: string): boolean {
  const [one, other] = [numbers(a), numbers(b)];
  if (one === undefined || other === undefined) return false;
  const at = one.findIndex((part, i) => part !== other[i]);
  return at >= 0 && one[at]! > other[at]!;
}

export async function lookForVersion(have: string, address = RELEASES): Promise<Looked> {
  try {
    const answer = await fetch(address, {
      headers: { accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(WAIT_MS),
    });
    // Nothing was published yet.
    if (answer.status === 404) return { state: "latest" };
    if (!answer.ok) return { state: "unanswered" };
    const { tag_name: tag, html_url: page } = (await answer.json()) as Record<string, unknown>;
    if (typeof tag !== "string" || typeof page !== "string" || !PAGE.test(page))
      return { state: "unanswered" };
    return isNewer(tag, have)
      ? { state: "newer", version: tag.replace(/^v/, ""), page }
      : { state: "latest" };
  } catch {
    return { state: "unanswered" };
  }
}
