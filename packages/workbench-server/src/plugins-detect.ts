import { accessSync, constants, existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

/** Plugins the app knows how to offer when what they need is on this machine. Nothing is loaded by detecting. */
const KNOWN = [
  {
    id: "claude-code",
    name: "Claude Code",
    /** The program the plugin drives; the plugin does nothing without it. */
    program: "claude",
    /** The Pi package that adds Claude models, looked up where Pi installs packages. */
    package: "@vanillagreen/pi-claude-bridge",
  },
] as const;

export interface DetectEnv {
  env: Readonly<Record<string, string | undefined>>;
  home?: string;
}

const onPath = (program: string, env: DetectEnv["env"]): boolean =>
  (env.PATH ?? "").split(delimiter).some((dir) => {
    if (!dir) return false;
    try {
      accessSync(join(dir, program), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });

/** Where Pi installs packages: its agent directory's `npm` folder. Only these folders are looked in. */
const packageRoots = ({ env, home = homedir() }: DetectEnv): string[] => [
  ...(env.PI_CODING_AGENT_DIR ? [join(env.PI_CODING_AGENT_DIR, "npm")] : []),
  join(home, ".pi", "agent", "npm"),
  join(home, ".gentle-shell", "agent", "npm"),
];

export function detectPlugins(detect: DetectEnv) {
  return KNOWN.map((known) => {
    const hasProgram = onPath(known.program, detect.env);
    const found = packageRoots(detect)
      .map((root) => join(root, "node_modules", known.package))
      .find((dir) => existsSync(join(dir, "package.json")));
    const path = found ? realpathSync(found) : undefined;
    const state: "ready" | "missing_program" | "missing_package" = !hasProgram
      ? "missing_program"
      : path
        ? "ready"
        : "missing_package";
    return {
      id: known.id,
      name: known.name,
      state,
      ...(path && hasProgram ? { path } : {}),
    };
  });
}
