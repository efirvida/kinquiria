import { spawnSync } from "node:child_process";
import { access } from "node:fs/promises";
import { root } from "./fixtures.ts";

export const rendererDir = `${root}packages/workbench-app/dist/renderer`;

/** Build the workbench app once per run; the app specs serve and launch the result. */
export default async function globalSetup() {
  const build = spawnSync("pnpm", ["--filter", "@kinquiria/workbench-app", "build"], {
    cwd: root,
    encoding: "utf8",
    // There `pnpm` is a script of the shell, not a program.
    shell: process.platform === "win32",
  });
  if (build.status !== 0) {
    throw new Error(
      `Building @kinquiria/workbench-app failed (exit ${build.status}). The app specs need ` +
        `packages/workbench-app/dist. Run \`pnpm --filter @kinquiria/workbench-app build\` ` +
        `from the repository root to see the full error.\n${build.stdout}\n${build.stderr}`,
    );
  }
  await access(`${rendererDir}/index.html`).catch(() => {
    throw new Error(`The build succeeded but ${rendererDir}/index.html is missing.`);
  });
}
