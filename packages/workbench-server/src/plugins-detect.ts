import { findOnPath } from "./manuscript-build.js";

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

/** `installed` are npm package names already in the app's own plugin list; they are not offered again. */
export function detectPlugins(
  env: Readonly<Record<string, string | undefined>>,
  installed: readonly string[],
) {
  return KNOWN.filter(
    (k) => findOnPath(k.program, env.PATH) !== undefined && !installed.includes(k.package),
  ).map((k) => ({
    id: k.id,
    name: k.name,
    package: k.package,
  }));
}
