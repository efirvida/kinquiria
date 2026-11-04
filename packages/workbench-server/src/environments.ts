/**
 * The environments notebooks run in (ADR-0048, ADR-0050): a conda environment the person creates with pixi, from
 * packages they choose, in the app's data folder. Nothing is created without a request, and with no default
 * environment there is no kernel: no fallback to the host's Python.
 *
 * Each environment is a pixi project under `<data>/environments/<name>/` (`pixi.toml`, `pixi.lock` and the
 * environment itself in `.pixi/envs/default`) with a small `meta.json` of what the person asked for. The default
 * of a project is `<project>/.workbench/environment.json`. Every command runs with an argument list, never a shell.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { condaPlatform, pythonPath } from "@kinquiria/compute";
import { MethodError } from "./errors.js";

/** The result of one command: its output lines are for the person, its exit for the service. */
export interface ExecResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type Exec = (
  command: string,
  args: readonly string[],
  options?: { readonly cwd?: string; readonly onLine?: (line: string) => void },
) => Promise<ExecResult>;

/** Runs a program with an argument list; each output line is passed on as it arrives. */
export const run: Exec = (command, args, options = {}) =>
  new Promise((resolve) => {
    const child = spawn(command, [...args], {
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const lines = (stream: "stdout" | "stderr") => {
      let pending = "";
      return (chunk: Buffer) => {
        const text = chunk.toString("utf8");
        if (stream === "stdout") stdout += text;
        else stderr += text;
        pending += text;
        const parts = pending.split(/\r?\n|\r/);
        pending = parts.pop() ?? "";
        for (const line of parts) if (line.trim() !== "") options.onLine?.(line.trim());
      };
    };
    child.stdout.on("data", lines("stdout"));
    child.stderr.on("data", lines("stderr"));
    child.on("error", (error) =>
      resolve({ code: null, stdout, stderr: `${stderr}${error.message}` }),
    );
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });

export interface PixiInfo {
  readonly found: boolean;
  readonly path?: string;
  readonly version?: string;
  readonly reason?: string;
}

export interface EnvironmentSummary {
  readonly name: string;
  /** The environment exists and has its interpreter. */
  readonly ready: boolean;
  readonly isDefault: boolean;
  readonly python?: string;
  readonly pythonVersion?: string;
  /** The first 8 characters of the sha256 of `pixi.lock`. */
  readonly lockDigest?: string;
  readonly createdAt?: string;
  readonly sizeBytes?: number;
  /** What the person asked for, as they typed it. */
  readonly requested: readonly string[];
}

export interface EnvironmentPackage {
  readonly name: string;
  readonly version: string;
  readonly channel?: string;
  readonly sizeBytes?: number;
}

export interface Creation {
  readonly name: string;
  readonly phase: "preparing" | "installing" | "finishing";
  /** The last lines pixi printed, for the person who waits. */
  readonly lines: readonly string[];
}

export interface EnvironmentsOptions {
  /** The app's data folder: the environments live under `<dataDir>/environments`. */
  readonly dataDir: string;
  readonly projectDir: string;
  readonly platform?: string;
  readonly arch?: string;
  readonly home?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly exec?: Exec;
  readonly now?: () => Date;
  /** Called when the state a view shows changed (a creation began, advanced or ended). */
  readonly changed?: () => void;
}

const NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/;
/** `numpy`, `numpy=2.1` or `numpy>=2,<3`: a name, then an optional version constraint. */
const PACKAGE = /^[A-Za-z0-9][A-Za-z0-9._-]*([<>=!~][A-Za-z0-9.*<>=!~, _-]*)?$/;
/** The interpreter the cells need. Always installed, whatever else the person picked. */
export const REQUIRED_PACKAGES = ["ipykernel"] as const;

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");
const sha8 = (text: string | Buffer) => createHash("sha256").update(text).digest("hex").slice(0, 8);

export function createEnvironments(options: EnvironmentsOptions) {
  const platform = options.platform ?? process.platform;
  const exec = options.exec ?? run;
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const now = options.now ?? (() => new Date());
  const root = join(options.dataDir, "environments");
  const defaultFile = join(options.projectDir, ".workbench", "environment.json");
  let creating: Creation | undefined;
  let pixiInfo: PixiInfo | undefined;

  const dirOf = (name: string) => join(root, name);
  const prefixOf = (name: string) => join(dirOf(name), ".pixi", "envs", "default");
  const interpreterOf = (name: string) => pythonPath(prefixOf(name), platform);
  const pixiBinary = platform === "win32" ? "pixi.exe" : "pixi";

  /** Where pixi is: `KINQUIRIA_PIXI`, the folder pixi's own installer uses, then the PATH. */
  async function locatePixi(force = false): Promise<PixiInfo> {
    if (pixiInfo?.found === true && !force) return pixiInfo;
    const candidates = [
      env.KINQUIRIA_PIXI,
      join(home, ".pixi", "bin", pixiBinary),
      ...(env.PATH ?? "").split(delimiter).map((dir) => (dir === "" ? "" : join(dir, pixiBinary))),
    ].filter((path): path is string => path !== undefined && path !== "" && existsSync(path));
    for (const path of candidates) {
      const answer = await exec(path, ["--version"]);
      if (answer.code === 0) {
        const version = answer.stdout.trim().replace(/^pixi\s+/, "");
        pixiInfo = { found: true, path, ...(version === "" ? {} : { version }) };
        return pixiInfo;
      }
    }
    pixiInfo = {
      found: false,
      reason: "pixi was not found: install it, then check again",
    };
    return pixiInfo;
  }

  const readMeta = (name: string): { createdAt?: string; requested?: string[] } => {
    try {
      return JSON.parse(readFileSync(join(dirOf(name), "meta.json"), "utf8")) as {
        createdAt?: string;
        requested?: string[];
      };
    } catch {
      return {};
    }
  };

  function defaultName(): string | undefined {
    try {
      const value = (JSON.parse(readFileSync(defaultFile, "utf8")) as { default?: unknown })
        .default;
      return typeof value === "string" && NAME.test(value) ? value : undefined;
    } catch {
      return undefined;
    }
  }

  function sizeOf(path: string): number {
    let total = 0;
    const walk = (dir: string) => {
      let entries: import("node:fs").Dirent[];
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile()) {
          try {
            total += statSync(full).size;
          } catch {
            /* gone while counting */
          }
        }
      }
    };
    walk(path);
    return total;
  }

  function summary(name: string, withSize: boolean): EnvironmentSummary {
    const python = interpreterOf(name);
    const ready = existsSync(python);
    const meta = readMeta(name);
    let lockDigest: string | undefined;
    try {
      lockDigest = sha8(readFileSync(join(dirOf(name), "pixi.lock")));
    } catch {
      lockDigest = undefined;
    }
    const pythonVersion = pythonVersionOf(name);
    return {
      name,
      ready,
      isDefault: defaultName() === name,
      ...(ready ? { python } : {}),
      ...(pythonVersion === undefined ? {} : { pythonVersion }),
      ...(lockDigest === undefined ? {} : { lockDigest }),
      ...(meta.createdAt === undefined ? {} : { createdAt: meta.createdAt }),
      ...(withSize && ready ? { sizeBytes: sizeOf(dirOf(name)) } : {}),
      requested: meta.requested ?? [],
    };
  }

  /** The interpreter's version, read from the environment's own metadata and not by starting it. */
  function pythonVersionOf(name: string): string | undefined {
    try {
      const meta = join(prefixOf(name), "conda-meta");
      const file = readdirSync(meta).find((entry) => /^python-\d.*\.json$/.test(entry));
      const match = file?.match(/^python-(\d+(?:\.\d+)*)-/);
      return match?.[1];
    } catch {
      return undefined;
    }
  }

  function list(withSize = true): EnvironmentSummary[] {
    let names: string[] = [];
    try {
      names = readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && NAME.test(entry.name))
        .map((entry) => entry.name)
        .sort();
    } catch {
      names = [];
    }
    return names.map((name) => summary(name, withSize));
  }

  async function status() {
    const pixi = await locatePixi();
    const environments = list();
    const chosen = defaultName();
    return {
      pixi,
      platform: (() => {
        try {
          return condaPlatform(platform, options.arch ?? process.arch);
        } catch {
          return `${platform}/${options.arch ?? process.arch}`;
        }
      })(),
      environments,
      ...(chosen !== undefined && environments.some((e) => e.name === chosen && e.ready)
        ? { default: chosen }
        : {}),
      ...(creating === undefined ? {} : { creating }),
    };
  }

  /** The environment notebooks run in, when there is one that is ready. */
  function defaultEnvironment(): EnvironmentSummary | undefined {
    const chosen = defaultName();
    if (chosen === undefined) return undefined;
    const found = summary(chosen, false);
    return found.ready ? found : undefined;
  }

  async function setDefault(name: string): Promise<void> {
    if (!NAME.test(name) || !existsSync(interpreterOf(name)))
      throw new MethodError("not_found", "no such environment");
    await mkdir(join(options.projectDir, ".workbench"), { recursive: true });
    const temporary = `${defaultFile}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify({ default: name }, null, 2)}\n`);
    await rename(temporary, defaultFile);
    options.changed?.();
  }

  async function create(input: {
    readonly name: string;
    readonly packages: readonly string[];
    readonly makeDefault: boolean;
  }): Promise<void> {
    const { name } = input;
    if (!NAME.test(name))
      throw new MethodError(
        "rejected",
        "an environment name has lower-case letters, digits, - and _, and starts with a letter or digit",
      );
    const asked = [...new Set(input.packages.map((p) => p.trim()).filter((p) => p !== ""))];
    for (const pkg of asked)
      if (!PACKAGE.test(pkg)) throw new MethodError("rejected", `not a package: ${pkg}`);
    if (creating !== undefined)
      throw new MethodError("conflict", `an environment is being created: ${creating.name}`);
    if (existsSync(dirOf(name))) throw new MethodError("conflict", `${name} already exists`);
    const pixi = await locatePixi();
    if (!pixi.found || pixi.path === undefined)
      throw new MethodError("rejected", pixi.reason ?? "pixi was not found");
    const packages = [
      ...REQUIRED_PACKAGES.filter((req) => !asked.some((a) => a.split(/[<>=!~]/)[0] === req)),
      ...asked,
    ];
    const lines: string[] = [];
    const advance = (phase: Creation["phase"], line?: string) => {
      if (line !== undefined) lines.push(line);
      creating = { name, phase, lines: lines.slice(-6) };
      options.changed?.();
    };
    advance("preparing");
    const directory = dirOf(name);
    try {
      await mkdir(directory, { recursive: true });
      const init = await exec(pixi.path, ["init", "--channel", "conda-forge", directory], {
        onLine: (line) => advance("preparing", line),
      });
      if (init.code !== 0) throw new Error(tail(init));
      advance("installing");
      const add = await exec(
        pixi.path,
        ["add", "--manifest-path", join(directory, "pixi.toml"), ...packages],
        { onLine: (line) => advance("installing", line) },
      );
      if (add.code !== 0) throw new Error(tail(add));
      advance("finishing");
      if (!existsSync(interpreterOf(name)))
        throw new Error("the environment was created without an interpreter");
      await writeFile(
        join(directory, "meta.json"),
        `${JSON.stringify({ createdAt: now().toISOString(), requested: packages }, null, 2)}\n`,
      );
      if (input.makeDefault || defaultName() === undefined) await setDefault(name);
    } catch (error) {
      // Nothing half made is left behind.
      await rm(directory, { recursive: true, force: true });
      throw new MethodError("rejected", error instanceof Error ? error.message : String(error));
    } finally {
      creating = undefined;
      options.changed?.();
    }
  }

  /** The last lines of a failed command, which is where pixi says why. */
  function tail(result: ExecResult): string {
    const text = `${result.stderr}\n${result.stdout}`
      .split(/\r?\n/)
      .map((line) => line.replace(ANSI, "").trim())
      .filter((line) => line !== "");
    return text.slice(-4).join(" · ") || "pixi failed";
  }

  async function packages(name: string): Promise<EnvironmentPackage[]> {
    if (!NAME.test(name) || !existsSync(dirOf(name)))
      throw new MethodError("not_found", "no such environment");
    const pixi = await locatePixi();
    if (!pixi.found || pixi.path === undefined) return [];
    const answer = await exec(pixi.path, [
      "list",
      "--manifest-path",
      join(dirOf(name), "pixi.toml"),
      "--json",
    ]);
    if (answer.code !== 0) return [];
    try {
      const rows = JSON.parse(answer.stdout) as {
        name?: string;
        version?: string;
        source?: string;
        kind?: string;
        size_bytes?: number;
      }[];
      return rows
        .filter((row) => typeof row.name === "string" && typeof row.version === "string")
        .map((row) => ({
          name: row.name as string,
          version: row.version as string,
          ...(row.kind === "pypi"
            ? { channel: "pypi" }
            : row.source
              ? { channel: "conda-forge" }
              : {}),
          ...(typeof row.size_bytes === "number" ? { sizeBytes: row.size_bytes } : {}),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return [];
    }
  }

  return {
    locatePixi,
    status,
    list,
    defaultEnvironment,
    setDefault,
    create,
    packages,
    /** For tests: the folder an environment's pixi project is in. */
    directoryOf: dirOf,
  };
}

export type Environments = ReturnType<typeof createEnvironments>;
