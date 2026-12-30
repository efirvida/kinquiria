import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

/**
 * `kinquiria mcp <folder>` (ADR-0083): another program starts the application to work with a project. There is no window: the
 * same executable runs the entry as a plain program, with the input and output it was given.
 */
export function outsideFolder(argv: readonly string[], packaged: boolean): string | undefined {
  // The launcher of the AppImage puts this before what it was given, where the system does not let the window be isolated.
  const given = argv.filter((one) => one !== "--no-sandbox");
  // Unpacked, the first argument is the folder of the application.
  const at = packaged ? 1 : 2;
  return given[at] === "mcp" ? (given[at + 1] ?? "") : undefined;
}

/** The program and the arguments that start it for a project. */
export function outsideCommand(
  project: string,
  { packaged, appPath, env }: { packaged: boolean; appPath: string; env: NodeJS.ProcessEnv },
): string[] {
  // An AppImage is mounted somewhere else each time: what lasts is the file itself.
  const program = env.APPIMAGE ?? process.execPath;
  return [program, ...(packaged ? [] : [appPath]), "mcp", project];
}

/** Resolves with its exit code when the other program lets go. */
export function serveOutside(folder: string): Promise<number> {
  const entry = fileURLToPath(import.meta.resolve("@kinquiria/workbench-server/mcp-entry"));
  const child = spawn(
    process.execPath,
    ["--no-warnings", entry, ...(folder === "" ? [] : [folder])],
    {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: "inherit",
    },
  );
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => child.kill(signal));
  return new Promise((resolve) => {
    child.on("error", () => resolve(1));
    child.on("exit", (code) => resolve(code ?? 0));
  });
}
