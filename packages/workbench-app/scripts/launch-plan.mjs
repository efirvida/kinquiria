// What `pnpm ui` opens, decided from its arguments. The app starts on the Welcome screen unless a project is asked for.
import { resolve } from "node:path";

/** @param {string[]} args */
export function launchPlan(args) {
  const value = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const valued = new Set(["--registry"].flatMap((n) => [n, value(n)]));
  const projectArg = args.find((a) => !a.startsWith("-") && !valued.has(a));
  // A project is a folder (ADR-0067 d.2): the folder is named, not the descriptor inside it.
  if (projectArg) return { kind: "project", project: resolve(projectArg), registry: value("--registry") };
  // No project asked for: the app opens on Welcome, with the recent projects, and loads nothing by itself.
  return { kind: "welcome", registry: value("--registry") };
}
