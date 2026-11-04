import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Exec } from "../../../packages/workbench-server/src/environments.ts";

/**
 * A pixi that makes what the real one makes (the manifest, the environment with its interpreter and the lock)
 * without the network, for the specs of the create-environment screen. `calls` says what it was asked.
 * `failAdd` makes the install fail with that message, as pixi does when a package does not exist.
 */
export function fakePixi(options: { failAdd?: string; delayMs?: number } = {}) {
  const calls: string[][] = [];
  const exec: Exec = async (_command, args, opts) => {
    calls.push([...args]);
    if (args[0] === "--version") return { code: 0, stdout: "pixi 0.84.0\n", stderr: "" };
    if (args[0] === "init") {
      const target = String(args.at(-1));
      mkdirSync(target, { recursive: true });
      writeFileSync(join(target, "pixi.toml"), "[workspace]\n");
      opts?.onLine?.("Created pixi.toml");
      return { code: 0, stdout: "", stderr: "" };
    }
    if (args[0] === "add") {
      opts?.onLine?.("Solving the environment");
      if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
      if (options.failAdd !== undefined) return { code: 1, stdout: "", stderr: options.failAdd };
      const root = dirname(String(args[args.indexOf("--manifest-path") + 1]));
      const prefix = join(root, ".pixi", "envs", "default");
      mkdirSync(join(prefix, "bin"), { recursive: true });
      mkdirSync(join(prefix, "conda-meta"), { recursive: true });
      writeFileSync(join(prefix, "bin", "python"), "");
      writeFileSync(join(prefix, "conda-meta", "python-3.12.4-h1234_0.json"), "{}");
      writeFileSync(join(root, "pixi.lock"), "version: 6\n");
      opts?.onLine?.("Installed python");
      return { code: 0, stdout: "", stderr: "" };
    }
    if (args[0] === "list")
      return {
        code: 0,
        stdout: JSON.stringify([
          { name: "numpy", version: "2.1.3", source: "conda-forge", kind: "conda", size_bytes: 31_000_000 },
          { name: "pyvista", version: "0.44.2", kind: "pypi", size_bytes: 8_900_000 },
          { name: "ipykernel", version: "6.29.5", source: "conda-forge", kind: "conda", size_bytes: 400_000 },
          ...Array.from({ length: 12 }, (_, i) => ({ name: `pkg-${String(i).padStart(2, "0")}`, version: `1.${i}`, source: "conda-forge", kind: "conda", size_bytes: 1_000 * (i + 1) })),
        ]),
        stderr: "",
      };
    return { code: 1, stdout: "", stderr: "unknown" };
  };
  return { exec, calls };
}
