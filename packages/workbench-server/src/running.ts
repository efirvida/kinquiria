/** Whether a process of this computer runs: another window of the application may have the same project open. */
export function isRunning(pid: unknown): boolean {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // It is there, and it is of somebody else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
