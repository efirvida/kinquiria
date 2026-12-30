/** `kinquiria mcp <folder of a project>`: the Model Context Protocol over this program's own input and output (ADR-0083). */
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { applicationFolders } from "./application.js";
import { createOutsideProgram } from "./outside-program.js";

const given = process.argv[2];
if (given === undefined) {
  process.stderr.write("Use: kinquiria mcp <folder of the project>\n");
  process.exit(2);
}
const projectDir = resolve(given);
process.chdir(projectDir);
// The output is for the protocol only: whatever a part of the application writes goes with the errors.
const say = process.stdout.write.bind(process.stdout);
process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write;

// The same folders as the application, also when a test gives it others.
const own = process.env.WORKBENCH_REGISTRY;
const folders = applicationFolders(own === undefined ? {} : { dataDir: dirname(resolve(own)) });
const program = createOutsideProgram({
  configDir: folders.configDir,
  projectDir,
  say: (line) => void say(`${line}\n`),
  async open() {
    const { createWorkbenchServer } = await import("./server.js");
    return createWorkbenchServer({
      projectDir,
      unattended: true,
      watch: false,
      keepSessions: true,
      registry: own ?? join(folders.dataDir, "libraries.json"),
      configDir: folders.configDir,
    });
  },
});
const input = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });
input.on("line", (line) => void program.receive(line));
input.on("close", () => {
  void program.close().finally(() => process.exit(0));
});
