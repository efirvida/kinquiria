// The example study and the built window, served to any engine (ADR-0105). Prints the address to open.
import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const app = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "window-engines-"));
process.env.KINQUIRIA_HOME = join(dir, "home");
cpSync(app("example"), join(dir, "project"), { recursive: true });
const { createWorkbenchServer, serveHttp } = await import("@kinquiria/workbench-server");
const server = createWorkbenchServer({ projectDir: join(dir, "project") });
const { origin } = await serveHttp(server, { staticDir: app("dist/renderer"), token: "bench" });
console.log(`${origin}/index.html#token=bench`);
