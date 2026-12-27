import { realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { serveTrash } from "@kinquiria/workbench-server/trash";
import { MessageChannelMain, shell } from "electron";

/** Gives the server the trash of the system: one more port, that takes only what is inside its project. */
export function connectTrash(server: Electron.UtilityProcess, projectDir: string): void {
  const { port1, port2 } = new MessageChannelMain();
  server.postMessage({ kind: "trash" }, [port1]);
  serveTrash(
    {
      postMessage: (message) => port2.postMessage(message),
      onMessage: (callback) => port2.on("message", (event) => callback(event.data)),
    },
    async (path) => {
      // A link is thrown away itself, never the file it leads to.
      const target = join(await realpath(dirname(path)), basename(path));
      const inside = relative(await realpath(projectDir), target);
      if (inside === "" || inside.startsWith("..") || isAbsolute(inside))
        throw new Error("outside the project");
      await shell.trashItem(target);
    },
  );
  port2.start();
}
