import { spawn } from "node:child_process";

const windows = process.platform === "win32";

/** How to start a program that may start others: it leads a group of its own, to be ended with it, and opens no window. */
export const OWN_GROUP = { detached: !windows, windowsHide: true } as const;

/** End at once a program started with `OWN_GROUP`, and what it started. One that has ended is left alone. */
export function endTree(pid: number | undefined): void {
  if (pid === undefined) return;
  if (windows) {
    // Windows has no groups to signal: its own program follows the children.
    spawn("taskkill", ["/PID", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    }).on("error", () => undefined);
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // Already gone.
  }
}
