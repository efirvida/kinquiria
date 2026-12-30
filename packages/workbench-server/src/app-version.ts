/**
 * Whether there is a newer version of the application: asked when the person presses the button and, by an installed
 * application, once a day. It says where the new one is. The application never replaces itself, because its packages are not
 * signed yet (#213).
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeWholeAsync } from "@kinquiria/core/write-file";
import type { Methods } from "./methods.js";

type Looked = Methods["app.versions.look"]["result"];
type Newest = Methods["app.versions.newest"]["result"];

/** The newest version that was published; a trial one is not. */
export const RELEASES = "https://api.github.com/repos/efirvida/kinquiria/releases/latest";
const WAIT_MS = 10_000;
/** Only a page of our own releases is opened: the address comes from outside. */
const PAGE = /^https:\/\/github\.com\/efirvida\/kinquiria\/releases\/(?:tag\/[\w.+-]+)?$/;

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

const DAY_MS = 24 * 60 * 60 * 1000;
interface Known {
  /** When it was last asked. */
  readonly asked: number;
  readonly newest?: { readonly version: string; readonly page: string; readonly at: number };
}

/** What was last found out, kept in a file: however many windows are opened, it is asked once a day. */
export function createDailyLook(options: {
  dataDir: string;
  releases?: string | undefined;
  now(): number;
}): (have: string) => Promise<Newest> {
  const file = join(options.dataDir, "newest-version.json");
  let looking: Promise<Known | undefined> | undefined;
  const read = async (): Promise<Known | undefined> => {
    try {
      const { asked, newest } = JSON.parse(await readFile(file, "utf8")) as Known;
      if (typeof asked !== "number") return undefined;
      const good =
        typeof newest?.version === "string" &&
        typeof newest.at === "number" &&
        PAGE.test(newest.page);
      return good ? { asked, newest } : { asked };
    } catch {
      return undefined;
    }
  };
  const look = async (have: string): Promise<Known | undefined> => {
    const before = await read();
    const now = options.now();
    if (before !== undefined && now >= before.asked && now - before.asked < DAY_MS) return before;
    const found = await lookForVersion(have, options.releases);
    // With no answer what was known stays, and the next one who asks tries again.
    if (found.state === "unanswered") return before;
    const { version, page } = found;
    const known: Known =
      version === undefined || page === undefined
        ? { asked: now }
        : {
            asked: now,
            newest:
              before?.newest?.version === version ? before.newest : { version, page, at: now },
          };
    await writeWholeAsync(file, `${JSON.stringify(known)}\n`).catch(() => undefined);
    return known;
  };
  return async (have) => {
    looking ??= look(have).finally(() => {
      looking = undefined;
    });
    const newest = (await looking)?.newest;
    // The person may have installed it since.
    return newest !== undefined && isNewer(newest.version, have) ? { newest } : {};
  };
}
