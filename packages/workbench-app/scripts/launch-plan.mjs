// What `pnpm ui` opens, decided from its arguments. The app starts on the Welcome screen unless a project is asked for.
import { basename, dirname, resolve } from "node:path";

/** @param {string[]} args */
export function launchPlan(args) {
  const value = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const valued = new Set(["--registry"].flatMap((n) => [n, value(n)]));
  const projectArg = args.find((a) => !a.startsWith("-") && !valued.has(a));
  if (projectArg) {
    // A project is named by its project.yaml; the folder that holds one is accepted too.
    const path = resolve(projectArg);
    return { kind: "project", project: basename(path) === "project.yaml" ? dirname(path) : path, registry: value("--registry") };
  }
  // No project asked for: the app opens on Welcome, with the recent projects, and loads nothing by itself.
  return { kind: "welcome", registry: value("--registry") };
}
