import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Exec } from "../../../packages/workbench-server/src/environments.ts";
import { writeFakePython } from "./fake-python.ts";

/**
 * A pixi that makes what the real one makes (the manifest, the environment with its interpreter and the lock)
 * without the network, for the specs of the create-environment screen. `calls` says what it was asked.
 * `failAdd` makes the install fail with that message, as pixi does when a package does not exist; asking for
 * `nosuchpackage` fails the way the real solver does. A search finds the `CATALOG` names that contain the query.
 */
/** What the fake conda-forge has: the names a search finds, and the summaries its channeldata keeps. */
const CATALOG = [
  { name: "meshio", version: "5.3.5", summary: "I/O for many mesh formats" },
  { name: "meshio-gmsh", version: "0.4.1", summary: "Gmsh readers for meshio" },
  { name: "pygmsh", version: "7.1.17", summary: "Python frontend for Gmsh", also: "meshio" },
  { name: "numpy", version: "2.1.3", summary: "Array computing" },
  { name: "jupyterlab", version: "4.3.4", summary: "JupyterLab computational environment" },
  { name: "nosuchpackage", version: "1.0", summary: "Listed by a stale index, gone from the solver" },
];

/** What `fetchJson` answers for a package's page on api.anaconda.org: no network in the specs. */
export const fetchChanneldata = async (url: string): Promise<unknown> => ({
  summary: CATALOG.find((pkg) => url.endsWith(`/${pkg.name}`))?.summary,
});

export interface FakePixiOptions {
  failAdd?: string;
  failPack?: string;
  delayMs?: number;
}

export function fakePixi(options: FakePixiOptions = {}) {
  const calls: string[][] = [];
  /** The packages added to an environment that already existed: `pixi list` shows them from then on. */
  const added: { name: string; version: string }[] = [];
  /** What `add --no-install` added to a copy of a manifest: `pixi list` of that copy shows it. */
  const solved = new Map<string, { name: string; version: string }[]>();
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
    if (args[0] === "search") {
      const needle = String(args.at(-1)).replaceAll("*", "");
      const matching = CATALOG.filter((pkg) => `${pkg.name} ${"also" in pkg ? pkg.also : ""}`.includes(needle));
      return {
        code: 0,
        stdout: JSON.stringify({
          noarch: matching.map((pkg, i) => ({ name: pkg.name, version: pkg.version, timestamp: 1000 + i, subdir: "noarch" })),
        }),
        stderr: "Using channels: conda-forge\n",
      };
    }
    // An environment a project brings: its lock is there already, or the nearest versions are worked out.
    if (args[0] === "install") {
      const root = dirname(String(args[args.indexOf("--manifest-path") + 1]));
      const prefix = join(root, ".pixi", "envs", "default");
      if (options.failAdd !== undefined) return { code: 1, stdout: "", stderr: options.failAdd };
      mkdirSync(join(prefix, "bin"), { recursive: true });
      mkdirSync(join(prefix, "conda-meta"), { recursive: true });
      writeFakePython(join(prefix, "bin", "python"));
      writeFileSync(join(prefix, "conda-meta", "python-3.12.4-h1234_0.json"), "{}");
      if (!existsSync(join(root, "pixi.lock"))) writeFileSync(join(root, "pixi.lock"), "version: 7\n");
      return { code: 0, stdout: "", stderr: "" };
    }
    // The platform of another computer, added to a copy of the manifest.
    if (args.includes("platform")) return { code: 0, stdout: "", stderr: "" };
    // `pixi-pack`: what unpacks itself into the folder it is given. Its Python is the one of there, and says that it is this one.
    if (args[0] === "exec") {
      if (options.failPack !== undefined) return { code: 1, stdout: "", stderr: options.failPack };
      writeFileSync(
        String(args[args.indexOf("--output-file") + 1]),
        `at="\${@: -1}"; mkdir -p "$at/env/bin"
printf '#!/bin/sh\\nKQ_SENT=yes exec python3 "$@"\\n' > "$at/env/bin/python"; chmod +x "$at/env/bin/python"
: > "$at/activate.sh"\n`,
      );
      return { code: 0, stdout: "", stderr: "" };
    }
    if (args[0] === "add") {
      opts?.onLine?.("Solving the environment");
      const manifest = String(args[args.indexOf("--manifest-path") + 1]);
      if (args.some((arg) => arg.startsWith("nosuchpackage")))
        return { code: 1, stdout: "", stderr: "Cannot solve the request because of: No candidates were found for nosuchpackage *." };
      if (options.delayMs)
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, options.delayMs);
          // Cancelled: pixi stops where it was.
          opts?.signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
        });
      if (options.failAdd !== undefined) return { code: 1, stdout: "", stderr: options.failAdd };
      // A change that is only worked out: the manifest gains its lines, nothing is installed.
      const names = (text: string) => args.slice(args.indexOf("--manifest-path") + 2).map((spec) => spec.split(/[<>=!~]/)[0]!).filter((name) => !text.includes(`\n${name} = `));
      if (args.includes("--no-install")) {
        const text = readFileSync(manifest, "utf8");
        const more = names(text);
        appendFileSync(manifest, `${text.includes("[dependencies]") ? "" : "\n[dependencies]\n"}${more.map((name) => `${name} = "*"\n`).join("")}`);
        solved.set(manifest, more.map((name) => ({ name, version: CATALOG.find((pkg) => pkg.name === name)?.version ?? "1.0" })));
        return { code: 0, stdout: "", stderr: "" };
      }
      const root = dirname(String(args[args.indexOf("--manifest-path") + 1]));
      const prefix = join(root, ".pixi", "envs", "default");
      mkdirSync(join(prefix, "bin"), { recursive: true });
      mkdirSync(join(prefix, "conda-meta"), { recursive: true });
      writeFakePython(join(prefix, "bin", "python"));
      writeFileSync(join(prefix, "conda-meta", "python-3.12.4-h1234_0.json"), "{}");
      // R's kernel says itself in the environment's own folder of kernels; JupyterLab is a program of it.
      if (args.includes("r-irkernel")) {
        const kernel = join(prefix, "share", "jupyter", "kernels", "ir");
        mkdirSync(kernel, { recursive: true });
        writeFileSync(join(kernel, "kernel.json"), JSON.stringify({ argv: ["R"], display_name: "R", language: "R" }));
        writeFileSync(join(prefix, "conda-meta", "r-base-4.4.2-h1234_0.json"), "{}");
      }
      if (args.includes("jupyterlab")) writeFileSync(join(prefix, "bin", "jupyter-lab"), "");
      // The manifest gains one line per package, as pixi writes it: `name = "constraint"`.
      const existing = existsSync(join(root, "pixi.lock"));
      const text = readFileSync(manifest, "utf8");
      if (!text.includes("[dependencies]")) appendFileSync(manifest, "\n[dependencies]\n");
      for (const spec of args.slice(args.indexOf("--manifest-path") + 2)) {
        const [, name = spec, constraint = "*"] = spec.match(/^([A-Za-z0-9._-]+)=?(.*)$/) ?? [];
        appendFileSync(manifest, `${name} = "${constraint === "" ? "*" : constraint}"\n`);
        if (existing) added.push({ name, version: CATALOG.find((pkg) => pkg.name === name)?.version ?? "1.0" });
      }
      writeFileSync(join(root, "pixi.lock"), `version: 6\n# ${args.join(" ")}\n`);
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
          ...[...added, ...(solved.get(String(args[args.indexOf("--manifest-path") + 1])) ?? [])].map((pkg) => ({ ...pkg, source: "conda-forge", kind: "conda", size_bytes: 500_000 })),
          ...Array.from({ length: 12 }, (_, i) => ({ name: `pkg-${String(i).padStart(2, "0")}`, version: `1.${i}`, source: "conda-forge", kind: "conda", size_bytes: 1_000 * (i + 1) })),
        ]),
        stderr: "",
      };
    return { code: 1, stdout: "", stderr: "unknown" };
  };
  return { exec, calls };
}
