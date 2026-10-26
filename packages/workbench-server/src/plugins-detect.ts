import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";

/** Plugins the app offers to install when the program they drive is on this machine. Detecting runs nothing. */
const KNOWN = [
  {
    id: "claude-code",
    name: "Claude Code",
    /** The program the plugin drives; the plugin does nothing without it. */
    program: "claude",
    /** The Pi package that adds Claude models. */
    package: "@vanillagreen/pi-claude-bridge",
  },
] as const;

const onPath = (program: string, env: Readonly<Record<string, string | undefined>>): boolean =>
  (env.PATH ?? "").split(delimiter).some((dir) => {
    if (!dir) return false;
    try {
      accessSync(join(dir, program), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });

/** `installed` are npm package names already in the app's own plugin list; they are not offered again. */
export function detectPlugins(
  env: Readonly<Record<string, string | undefined>>,
  installed: readonly string[],
) {
  return KNOWN.filter((k) => onPath(k.program, env) && !installed.includes(k.package)).map((k) => ({
    id: k.id,
    name: k.name,
    package: k.package,
  }));
}
