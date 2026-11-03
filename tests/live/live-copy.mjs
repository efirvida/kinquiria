// The throwaway copy the live runs work on: a project of the person's, plus the setup the app keeps in its own two
// folders (keys and connections from the configuration folder, libraries from the data folder), laid out in one
// folder so that `KINQUIRIA_HOME=<copy>/user-data` isolates the run. Nothing of the original is touched.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The project the live runs use unless `KINQUIRIA_LIVE_PROJECT` names another: ~/gs-demo/project. */
export const liveProject = () => process.env.KINQUIRIA_LIVE_PROJECT ?? join(homedir(), "gs-demo", "project");

export async function copyLiveSetup(repo, project, copy) {
  const { appConfigHome, appDataHome } = await import(pathToFileURL(join(repo, "packages/harness/dist/index.js")).href);
  const config = appConfigHome();
  const data = appDataHome();
  mkdirSync(copy, { recursive: true });
  execFileSync("cp", ["-a", project, join(copy, "project")]);
  const userData = join(copy, "user-data");
  mkdirSync(userData, { recursive: true });
  for (const [from, entries] of [
    [config, ["secrets", "providers.json", "settings.json", "plugins.json", "pi"]],
    [data, ["libraries", "libraries.json", "projects.json"]],
  ]) {
    for (const entry of entries) {
      if (existsSync(join(from, entry))) execFileSync("cp", ["-a", join(from, entry), join(userData, entry)]);
    }
  }
  // The copied files name absolute paths of the original: point them at the copy.
  for (const f of ["project/project.yaml", "project/libraries.json", "user-data/libraries.json", "user-data/projects.json", "project/.workbench/settings.json"]) {
    const p = join(copy, f);
    if (!existsSync(p)) continue;
    let text = readFileSync(p, "utf8");
    text = text.replaceAll(join(data, "libraries"), join(userData, "libraries")).replaceAll(project, join(copy, "project"));
    writeFileSync(p, text);
  }
  return { project: join(copy, "project"), userData };
}
