/**
 * What a person deletes goes to the trash of the system. The server has no trash of its own: Electron's main process
 * does, and is asked over a port. Without one (the server in a browser) deleting is for good, and the interface says so.
 */
import { rm } from "node:fs/promises";
import type { PortSide } from "./browser.js";
import { refusal } from "./errors.js";

/** Moves an absolute path to the trash; it rejects when the system did not take it. */
export type Trash = (path: string) => Promise<void>;

/**
 * How long the trash is waited for. The system looks at every disk before it takes something, and one that is mounted from
 * another computer and does not answer keeps it waiting with no end.
 */
const WAIT_MS = 20_000;

/** Deletes a file, or a folder with what it has: to the trash when there is one, unless the person said for good. */
export const discardTo =
  (trash: Trash | undefined, waitMs = WAIT_MS) =>
  async (path: string, forGood = false): Promise<void> => {
    if (trash === undefined || forGood) return rm(path, { recursive: true });
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(resolve, waitMs, "late");
    });
    let ended: "late" | undefined;
    try {
      ended = (await Promise.race([trash(path), late])) ?? undefined;
    } catch {
      throw refusal(
        "no_trash",
        "The trash of this computer did not take it, so nothing was deleted.",
      );
    } finally {
      clearTimeout(timer);
    }
    if (ended === "late")
      throw refusal(
        "no_trash",
        "The trash of this computer does not answer, so nothing was deleted. A folder or a disk of another computer that is connected and does not respond can be the cause.",
      );
  };
export type Discard = ReturnType<typeof discardTo>;

interface Asked {
  readonly id: number;
  readonly path: string;
}
interface Answered {
  readonly id: number;
  readonly ok: boolean;
}

/** The server's side: the port arrives after the server is made, and what is asked before waits for it. */
export function trashOverPort(): { readonly trash: Trash; attach(port: PortSide): void } {
  let port: PortSide | undefined;
  let counter = 0;
  const queued: Asked[] = [];
  const waiting = new Map<number, (ok: boolean) => void>();
  return {
    trash: async (path) => {
      const asked = { id: ++counter, path };
      const ok = await new Promise<boolean>((resolve) => {
        waiting.set(asked.id, resolve);
        if (port) port.postMessage(asked);
        else queued.push(asked);
      });
      if (!ok) throw new Error("the trash did not take it");
    },
    attach(side) {
      port = side;
      side.onMessage((message) => {
        const { id, ok } = message as Answered;
        waiting.get(id)?.(ok);
        waiting.delete(id);
      });
      for (const asked of queued.splice(0)) side.postMessage(asked);
    },
  };
}

/** Main's side. */
export function serveTrash(port: PortSide, trash: Trash): void {
  port.onMessage((message) => {
    const { id, path } = message as Asked;
    void trash(path).then(
      () => port.postMessage({ id, ok: true }),
      () => port.postMessage({ id, ok: false }),
    );
  });
}
