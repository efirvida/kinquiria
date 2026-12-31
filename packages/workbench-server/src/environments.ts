/**
 * The environments notebooks run in (ADR-0048, ADR-0050): a conda environment the person creates with pixi, from
 * packages they choose, in the app's data folder. Nothing is created without a request, and with no default
 * environment there is no kernel: no fallback to the host's Python.
 *
 * Each environment is a pixi project under `<data>/environments/<name>/` (`pixi.toml`, `pixi.lock` and the
 * environment itself in `.pixi/envs/default`) with a small `meta.json` of what the person asked for. The default
 * of a project is the project's environment file (named by the layout). Every command runs with an argument list, never a shell.
 */

import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { condaPlatform, pythonPath } from "@kinquiria/compute";
import { layoutPath } from "@kinquiria/core";
import { jsonText, writeWholeAsync } from "@kinquiria/core/write-file";
import {
  type CommandEnvironment,
  explicitPackages,
  keepProjectEnvironment,
  manifestFor,
  ENVIRONMENT_NAME as NAME,
  PACKAGE_SPEC as PACKAGE,
  projectLockDigest,
  readProjectEnvironment,
  lockDigest as sha8,
} from "@kinquiria/harness";
import { InvalidParams, MethodError, refusal } from "./errors.js";
import { type EnvironmentKernel, languageVersion, readKernels } from "./kernelspecs.js";
import { safeEndpoint } from "./settings.js";

/** The result of one command: its output lines are for the person, its exit for the service. */
export interface ExecResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type Exec = (
  command: string,
  args: readonly string[],
  options?: {
    readonly cwd?: string;
    /** Added to the environment of this process. */
    readonly env?: Readonly<Record<string, string>>;
    readonly onLine?: (line: string) => void;
    /** Ends the program when it is raised. */
    readonly signal?: AbortSignal;
  },
) => Promise<ExecResult>;

/** Runs a program with an argument list; each output line is passed on as it arrives. */
export const run: Exec = (command, args, options = {}) =>
  new Promise((resolve) => {
    const child = spawn(command, [...args], {
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      ...(options.env === undefined ? {} : { env: { ...process.env, ...options.env } }),
      stdio: ["ignore", "pipe", "pipe"],
      ...(options.signal === undefined ? {} : { signal: options.signal }),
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
  /** The one the application downloaded and keeps, not one the person installed. */
  readonly managed?: boolean;
}

/**
 * Where pixi is: `KINQUIRIA_PIXI`, the folder pixi's own installer uses, the PATH, and last the one the application
 * keeps, so that a pixi the person installed is always the one used. Read-only: it asks the program found for its version
 * and nothing else, and downloads nothing.
 */
export async function findPixi(where: {
  readonly env: NodeJS.ProcessEnv;
  readonly home: string;
  readonly platform: NodeJS.Platform | string;
  readonly exec: Exec;
  /** Where the application keeps its own pixi, whether it is there or not. */
  readonly managed?: string;
}): Promise<PixiInfo> {
  const { env, home, platform, exec } = where;
  const binary = platform === "win32" ? "pixi.exe" : "pixi";
  const candidates = [
    env.KINQUIRIA_PIXI,
    join(home, ".pixi", "bin", binary),
    ...(env.PATH ?? "").split(delimiter).map((dir) => (dir === "" ? "" : join(dir, binary))),
    where.managed,
  ].filter((path): path is string => path !== undefined && path !== "" && existsSync(path));
  for (const path of candidates) {
    const answer = await exec(path, ["--version"]);
    if (answer.code === 0) {
      const version = answer.stdout.trim().replace(/^pixi\s+/, "");
      return {
        found: true,
        path,
        ...(version === "" ? {} : { version }),
        ...(path === where.managed ? { managed: true } : {}),
      };
    }
  }
  return { found: false, reason: "pixi was not found: install it, then check again" };
}

export interface EnvironmentSummary {
  readonly name: string;
  /** The environment exists and has its interpreter. */
  readonly ready: boolean;
  readonly isDefault: boolean;
  readonly python?: string;
  readonly pythonVersion?: string;
  /** The kernels it brings, by language; none when no package of it is one. */
  readonly kernels: readonly EnvironmentKernel[];
  /** JupyterLab is installed in it. */
  readonly jupyterLab: boolean;
  /** The first 8 characters of the sha256 of `pixi.lock`. */
  readonly lockDigest?: string;
  readonly createdAt?: string;
  /** When its exact versions last changed: the time of `pixi.lock`. */
  readonly changedAt?: string;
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

/** A package on conda-forge that matches a search: its latest version and, when conda-forge says it, its summary. */
export interface FoundPackage {
  readonly name: string;
  readonly version: string;
  readonly summary?: string;
}

export interface Creation {
  readonly name: string;
  readonly phase: "fetching" | "preparing" | "installing" | "finishing";
  /** The last lines pixi printed, for the person who waits. */
  readonly lines: readonly string[];
}

/** The environment a project brings, when this computer does not have it yet. */
export interface CarriedEnvironment {
  readonly name: string;
  readonly packages: readonly string[];
  /** The versions will be the same: the project has them for this system. */
  readonly exact: boolean;
  /** How many packages those are, with everything they need. */
  readonly total?: number;
  /** The systems the project has versions for. */
  readonly platforms: readonly string[];
  /** This computer has another environment of its name, with other versions. */
  readonly another: boolean;
}

export interface EnvironmentsOptions {
  /** The app's data folder: the environments live under `<dataDir>/environments`. */
  readonly dataDir: string;
  /** The project that chooses its default environment; absent when none is open. */
  readonly projectDir?: string;
  readonly platform?: string;
  readonly arch?: string;
  readonly home?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly exec?: Exec;
  readonly now?: () => Date;
  /** Where the application keeps its own pixi once the person has let it download one (`pixi-tool.ts`). */
  readonly managedPixi?: string;
  /**
   * Where that pixi keeps what it downloads. A pixi of the person's own keeps it where they decided, and other programs may
   * share it there.
   */
  readonly packageCache?: string;
  /** The person's mirror of the conda channels (`packages.mirror`), or nothing: the public server. */
  readonly mirror?: () => string | undefined;
  /** Reads JSON from a URL, for api.anaconda.org (the summaries); a test passes its own. Absent: the global `fetch`. */
  readonly fetchJson?: (url: string) => Promise<unknown>;
  /** Called when the state a view shows changed (a creation began, advanced or ended). */
  readonly changed?: () => void;
  /** Downloads the application's own pixi, once the person has agreed to it; it throws when it was not brought. */
  readonly fetchPixi?: (signal: AbortSignal) => Promise<void>;
}

/** The languages an environment can be made for. Julia's kernel is not on conda-forge, the only place packages come from. */
export type EnvironmentLanguage = "python" | "r";
/**
 * What the cells of a language need, always installed whatever else the person picked: its kernel, and for R the client the
 * application speaks to kernels with, which ipykernel brings by itself.
 */
export const REQUIRED_PACKAGES: Readonly<Record<EnvironmentLanguage, readonly string[]>> = {
  python: ["ipykernel"],
  r: ["r-irkernel", "jupyter_client"],
};

/** The packages an environment is made with: what its cells need, and what was asked for. */
const withRequired = (asked: readonly string[], language: EnvironmentLanguage = "python") => [
  ...REQUIRED_PACKAGES[language].filter((req) => !asked.some((one) => packageName(one) === req)),
  ...asked,
];
const packageName = (spec: string): string => spec.split(/[<>=!~]/)[0] ?? spec;

/** What a person may type to search conda-forge: a name or part of one, with `*` as a wildcard. */
const QUERY = /^[A-Za-z0-9*][A-Za-z0-9._*-]{0,59}$/;
/** How long a summary is waited for: it is a label, and the search answers without it. */
const SUMMARY_MS = 3000;
/** How long pixi may take to work out a change that nobody has accepted. */
const PREVIEW_MS = 90_000;
/** How long a mirror may take to answer a test. */
const MIRROR_MS = 10_000;

async function fetchJson(url: string): Promise<unknown> {
  const answer = await fetch(url, { signal: AbortSignal.timeout(SUMMARY_MS) });
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  return (await answer.json()) as unknown;
}

/** What the person reads when they stopped an installation themselves. */
const CANCELLED = "the installation was cancelled";
/** The most packages one search answers with. */
export const FOUND_LIMIT = 20;

/** The server every channel comes from, which a mirror stands for. */
const PUBLIC_SERVER = "https://conda.anaconda.org";

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");

export function createEnvironments(options: EnvironmentsOptions) {
  const platform = options.platform ?? process.platform;
  const exec = options.exec ?? run;
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const now = options.now ?? (() => new Date());
  const root = join(options.dataDir, "environments");
  const defaultFile =
    options.projectDir === undefined ? undefined : layoutPath(options.projectDir, "environment");
  let creating: Creation | undefined;
  /** Raised to stop the installation that is going on. */
  let stopping: AbortController | undefined;
  let pixiInfo: PixiInfo | undefined;

  const dirOf = (name: string) => join(root, name);
  const prefixOf = (name: string) => join(dirOf(name), ".pixi", "envs", "default");
  const interpreterOf = (name: string) => pythonPath(prefixOf(name), platform);

  async function locatePixi(force = false): Promise<PixiInfo> {
    // Looked for again when the program it found is not there any more.
    if (pixiInfo?.found === true && !force && existsSync(pixiInfo.path ?? "")) return pixiInfo;
    pixiInfo = await findPixi({
      env,
      home,
      platform,
      exec,
      ...(options.managedPixi === undefined ? {} : { managed: options.managedPixi }),
    });
    return pixiInfo;
  }

  /** Runs pixi. The application's own keeps its downloads in the application's folder. */
  const pixiRun = (pixi: PixiInfo, args: readonly string[], how: Parameters<Exec>[2] = {}) =>
    exec(pixi.path as string, args, {
      ...how,
      ...(pixi.managed === true && options.packageCache !== undefined
        ? { env: { PIXI_CACHE_DIR: options.packageCache } }
        : {}),
    });

  /**
   * Tells pixi, in the settings of one pixi project of ours, to take packages from the person's mirror; without one, that
   * file goes. The lock keeps the public addresses, so an environment is the same wherever its packages came from.
   */
  async function useMirror(directory: string): Promise<void> {
    const file = join(directory, ".pixi", "config.toml");
    const mirror = options.mirror?.();
    if (mirror === undefined) return void (await rm(file, { force: true }));
    await mkdir(dirname(file), { recursive: true });
    await writeFile(
      file,
      `[mirrors]\n"${PUBLIC_SERVER}" = [${JSON.stringify(mirror.replace(/\/+$/, ""))}]\n`,
    );
  }

  /**
   * `was`: the locks it had before the application changed it. `standsFor`: the lock of a project made on another system, for
   * which this one has the nearest versions.
   */
  interface Meta {
    createdAt?: string;
    requested?: string[];
    was?: string[];
    standsFor?: string;
  }
  const readMeta = (name: string): Meta => {
    try {
      return JSON.parse(readFileSync(join(dirOf(name), "meta.json"), "utf8")) as Meta;
    } catch {
      return {};
    }
  };

  function defaultName(): string | undefined {
    if (defaultFile === undefined) return undefined;
    try {
      const value = (JSON.parse(readFileSync(defaultFile, "utf8")) as { default?: unknown })
        .default;
      return typeof value === "string" && NAME.test(value) ? value : undefined;
    } catch {
      return undefined;
    }
  }

  const digestOf = (name: string): string | undefined => {
    try {
      return sha8(readFileSync(join(dirOf(name), "pixi.lock")));
    } catch {
      return undefined;
    }
  };

  const namesHere = (): string[] => {
    try {
      return readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && NAME.test(entry.name))
        .map((entry) => entry.name)
        .sort();
    } catch {
      return [];
    }
  };

  /**
   * The environment of this computer the project runs in. The project names it, and keeps its lock: an environment of the same
   * name with other versions, made for something else, is not it, and one with the same lock is, whatever its name.
   */
  function chosenName(): string | undefined {
    const named = defaultName();
    const lock =
      options.projectDir === undefined ? undefined : projectLockDigest(options.projectDir);
    if (lock === undefined) return named;
    const has = (name: string) => {
      const { was = [], standsFor } = readMeta(name);
      return digestOf(name) === lock || was.includes(lock) || standsFor === lock;
    };
    if (named !== undefined && has(named)) return named;
    return namesHere().find((name) => digestOf(name) === lock || readMeta(name).standsFor === lock);
  }

  /** Keeps with the project the manifest and the lock of the environment it uses. */
  function carry(name: string): void {
    if (options.projectDir === undefined) return;
    try {
      keepProjectEnvironment(options.projectDir, {
        manifest: readFileSync(join(dirOf(name), "pixi.toml"), "utf8"),
        lock: readFileSync(join(dirOf(name), "pixi.lock"), "utf8"),
      });
    } catch {
      /* no lock yet, or a project that cannot be written: it is kept the next time */
    }
  }

  /** What the project brings and this computer lacks. */
  function carried(): {
    carried?: CarriedEnvironment;
    carriedProblem?: "unreadable" | "elsewhere";
  } {
    if (options.projectDir === undefined) return {};
    const chosen = chosenName();
    if (chosen !== undefined && existsSync(interpreterOf(chosen))) return {};
    const kept = readProjectEnvironment(options.projectDir);
    if (kept === undefined) return {};
    if ("problem" in kept) return { carriedProblem: kept.problem };
    const total = kept.platforms[system()];
    return {
      carried: {
        name: kept.name,
        packages: kept.dependencies.map(({ name, spec }) =>
          spec === "*" ? name : `${name} ${spec}`,
        ),
        exact: total !== undefined,
        ...(total === undefined ? {} : { total }),
        platforms: Object.keys(kept.platforms),
        another: existsSync(interpreterOf(kept.name)),
      },
    };
  }

  /** The name conda gives this system. */
  function system(): string {
    try {
      return condaPlatform(platform, options.arch ?? process.arch);
    } catch {
      return `${platform}-${options.arch ?? process.arch}`;
    }
  }

  /** How much each environment takes on disk, with the state of it (its lock) that was measured. */
  const sizes = new Map<string, { readonly of: string; readonly bytes?: number }>();

  async function measure(dir: string): Promise<number> {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    let total = 0;
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) total += await measure(full);
      // A file that is gone while counting takes nothing.
      else if (entry.isFile())
        total += await stat(full).then(
          ({ size }) => size,
          () => 0,
        );
    }
    return total;
  }

  /**
   * The size of an environment, when it is known. An environment has tens of thousands of files: they are counted apart, so
   * that nobody waits for it, and `changed` says when the size is there.
   */
  function sizeOf(name: string, state: string): number | undefined {
    const known = sizes.get(name);
    if (known?.of === state) return known.bytes;
    sizes.set(name, { of: state });
    void measure(dirOf(name)).then((bytes) => {
      if (sizes.get(name)?.of !== state) return;
      sizes.set(name, { of: state, bytes });
      options.changed?.();
    });
    return undefined;
  }

  function summary(name: string, withSize: boolean): EnvironmentSummary {
    const python = interpreterOf(name);
    const ready = existsSync(python);
    const meta = readMeta(name);
    let lockDigest: string | undefined;
    let changedAt: string | undefined;
    try {
      const lock = join(dirOf(name), "pixi.lock");
      lockDigest = sha8(readFileSync(lock));
      changedAt = statSync(lock).mtime.toISOString();
    } catch {
      lockDigest = undefined;
    }
    const pythonVersion = languageVersion(prefixOf(name), "python");
    const sizeBytes =
      withSize && ready ? sizeOf(name, `${lockDigest ?? ""} ${changedAt ?? ""}`) : undefined;
    return {
      name,
      ready,
      isDefault: chosenName() === name,
      ...(ready ? { python } : {}),
      ...(pythonVersion === undefined ? {} : { pythonVersion }),
      kernels: ready ? readKernels(prefixOf(name)) : [],
      jupyterLab:
        ready &&
        existsSync(
          platform === "win32"
            ? join(prefixOf(name), "Scripts", "jupyter-lab.exe")
            : join(prefixOf(name), "bin", "jupyter-lab"),
        ),
      ...(lockDigest === undefined ? {} : { lockDigest }),
      ...(meta.createdAt === undefined ? {} : { createdAt: meta.createdAt }),
      ...(changedAt === undefined ? {} : { changedAt }),
      ...(sizeBytes === undefined ? {} : { sizeBytes }),
      requested: meta.requested ?? [],
    };
  }

  function list(withSize = true): EnvironmentSummary[] {
    return namesHere().map((name) => summary(name, withSize));
  }

  async function status() {
    const pixi = await locatePixi();
    const environments = list();
    const chosen = chosenName();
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
      ...carried(),
    };
  }

  /** The environment notebooks run in, when there is one that is ready. */
  function defaultEnvironment(): EnvironmentSummary | undefined {
    const chosen = chosenName();
    if (chosen === undefined) return undefined;
    const found = summary(chosen, false);
    return found.ready ? found : undefined;
  }

  /** What the commands of the agent run with: the environment of the project, and its exact packages. */
  function commandEnvironment(): CommandEnvironment | undefined {
    const found = defaultEnvironment();
    if (found === undefined) return undefined;
    try {
      const lock = explicitPackages(
        readFileSync(join(dirOf(found.name), "pixi.lock"), "utf8"),
        system(),
      );
      return lock === undefined
        ? undefined
        : { name: found.name, prefix: prefixOf(found.name), lock };
    } catch {
      return undefined;
    }
  }

  async function setDefault(name: string): Promise<void> {
    if (defaultFile === undefined) throw refusal("no_project", "Open or create a project first");
    if (!NAME.test(name) || !existsSync(interpreterOf(name)))
      throw refusal("not_found", "no such environment");
    await writeWholeAsync(defaultFile, jsonText({ default: name }));
    carry(name);
    options.changed?.();
  }

  async function create(input: {
    readonly name: string;
    readonly packages: readonly string[];
    readonly makeDefault: boolean;
    /** What it is for; Python when it is not said. */
    readonly language?: EnvironmentLanguage;
    /** The person agreed to download pixi first, when this computer has none. */
    readonly fetchPixi?: boolean;
  }): Promise<void> {
    const { name } = input;
    if (!NAME.test(name))
      throw refusal(
        "rejected",
        "an environment name has lower-case letters, digits, - and _, and starts with a letter or digit",
      );
    const asked = [...new Set(input.packages.map((p) => p.trim()).filter((p) => p !== ""))];
    for (const pkg of asked)
      if (!PACKAGE.test(pkg)) throw refusal("rejected", "not a package: {pkg}", { pkg });
    const packages = withRequired(asked, input.language);
    await making(name, input.fetchPixi, async ({ pixi, directory, advance, signal }) => {
      await mkdir(directory, { recursive: true });
      // What it says is where its file is, which is nothing to whoever waits.
      const init = await pixiRun(pixi, ["init", "--channel", "conda-forge", directory], { signal });
      if (signal.aborted) throw new Error(CANCELLED);
      if (init.code !== 0) throw new Error(tail(init));
      advance("installing");
      await useMirror(directory);
      const add = await pixiRun(
        pixi,
        ["add", "--manifest-path", join(directory, "pixi.toml"), ...packages],
        { onLine: (line) => advance("installing", line), signal },
      );
      if (signal.aborted) throw new Error(CANCELLED);
      if (add.code !== 0) throw new Error(tail(add));
      return { requested: packages };
    });
    const first = defaultName() === undefined && carried().carried === undefined;
    if (defaultFile !== undefined && (input.makeDefault || first)) await setDefault(name);
  }

  const notFound = ({ reason }: PixiInfo) =>
    reason === undefined
      ? refusal("rejected", "pixi was not found")
      : new MethodError("rejected", reason);

  /** Makes one environment at a time, and leaves nothing half made. `make` says what is written about it. */
  async function making(
    name: string,
    fetchPixi: boolean | undefined,
    make: (how: {
      readonly pixi: PixiInfo;
      readonly directory: string;
      readonly signal: AbortSignal;
      advance(phase: Creation["phase"], line?: string): void;
    }) => Promise<Meta>,
  ): Promise<void> {
    if (creating !== undefined)
      throw refusal("conflict", "an environment is being created: {name}", { name: creating.name });
    if (existsSync(dirOf(name))) throw refusal("conflict", "{name} already exists", { name });
    let pixi = await locatePixi();
    const fetching = !pixi.found && fetchPixi === true && options.fetchPixi !== undefined;
    if (!pixi.found && !fetching) throw notFound(pixi);
    const lines: string[] = [];
    const advance = (phase: Creation["phase"], line?: string) => {
      if (line !== undefined) lines.push(line);
      creating = { name, phase, lines: lines.slice(-6) };
      options.changed?.();
    };
    stopping = new AbortController();
    advance(fetching ? "fetching" : "preparing");
    const directory = dirOf(name);
    try {
      if (fetching) {
        await options.fetchPixi?.(stopping.signal);
        if (stopping.signal.aborted) throw new Error(CANCELLED);
        pixi = await locatePixi(true);
        if (!pixi.found) throw notFound(pixi);
        advance("preparing");
      }
      const meta = await make({ pixi, directory, signal: stopping.signal, advance });
      advance("finishing");
      if (!existsSync(interpreterOf(name)))
        throw new Error("the environment was created without an interpreter");
      await writeFile(
        join(directory, "meta.json"),
        jsonText({ createdAt: now().toISOString(), ...meta }),
      );
    } catch (error) {
      // Nothing half made is left behind.
      await rm(directory, { recursive: true, force: true });
      throw new MethodError("rejected", error instanceof Error ? error.message : String(error));
    } finally {
      creating = undefined;
      stopping = undefined;
      options.changed?.();
    }
  }

  /**
   * Makes on this computer the environment the project brings: with its exact versions when the project has them for this
   * system, and with the nearest ones otherwise. The manifest is written again from the names and the versions that were read,
   * so nothing else a received project says is run or downloaded.
   */
  async function restore(fetchPixi?: boolean): Promise<void> {
    const kept =
      options.projectDir === undefined ? undefined : readProjectEnvironment(options.projectDir);
    if (kept === undefined || defaultFile === undefined)
      throw refusal("not_found", "The project brings no environment.");
    if ("problem" in kept)
      throw kept.problem === "elsewhere"
        ? refusal(
            "rejected",
            "Its packages do not all come from conda-forge, so it is not made here.",
          )
        : refusal("rejected", "The files of the environment in the project cannot be read.");
    // One of its name with other versions stays as it is: other projects may use it.
    let name = kept.name;
    for (let n = 2; existsSync(dirOf(name)); n++) name = `${kept.name.slice(0, 36)}-${n}`;
    const exact = kept.platforms[system()] !== undefined;
    await making(name, fetchPixi, async ({ pixi, directory, advance, signal }) => {
      await mkdir(directory, { recursive: true });
      await writeFile(join(directory, "pixi.toml"), manifestFor(kept, name, system()));
      if (exact) await writeFile(join(directory, "pixi.lock"), kept.lock);
      await useMirror(directory);
      advance("installing");
      const installed = await pixiRun(
        pixi,
        [
          "install",
          ...(exact ? ["--frozen"] : []),
          "--manifest-path",
          join(directory, "pixi.toml"),
        ],
        { onLine: (line) => advance("installing", line), signal },
      );
      if (signal.aborted) throw new Error(CANCELLED);
      if (installed.code !== 0) throw new Error(tail(installed));
      return {
        requested: kept.dependencies.map(({ name, spec }) =>
          spec === "*" ? name : /^[<>=!~]/.test(spec) ? `${name}${spec}` : `${name}=${spec}`,
        ),
        ...(exact ? {} : { standsFor: kept.digest }),
      };
    });
    // The project goes on naming what it brings: nothing of it changes because it was opened here.
    options.changed?.();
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
      throw refusal("not_found", "no such environment");
    const pixi = await locatePixi();
    if (!pixi.found || pixi.path === undefined) return [];
    return await packagesOf(pixi, join(dirOf(name), "pixi.toml"));
  }

  /** What the lock of a manifest has, as pixi lists it. */
  async function packagesOf(
    pixi: PixiInfo,
    manifest: string,
    ...more: readonly string[]
  ): Promise<EnvironmentPackage[]> {
    const answer = await pixiRun(pixi, ["list", "--manifest-path", manifest, "--json", ...more]);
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

  /** Summaries by package name, kept for the session; only the ones that were read are kept. */
  const summaries = new Map<string, string>();
  /** The summary api.anaconda.org keeps for a package, or nothing when it cannot be had in time. */
  async function summaryOf(name: string): Promise<string | undefined> {
    // Who names a mirror has a network that does not reach the public server.
    if (options.mirror?.() !== undefined) return undefined;
    const cached = summaries.get(name);
    if (cached !== undefined) return cached;
    try {
      const body = (await Promise.race([
        (options.fetchJson ?? fetchJson)(
          `https://api.anaconda.org/package/conda-forge/${encodeURIComponent(name)}`,
        ),
        new Promise<undefined>((resolve) =>
          setTimeout(() => resolve(undefined), SUMMARY_MS).unref(),
        ),
      ])) as { summary?: unknown } | undefined;
      const text = typeof body?.summary === "string" ? body.summary.trim() : "";
      if (text === "") return undefined;
      summaries.set(name, text);
      return text;
    } catch {
      return undefined;
    }
  }

  /** The last line of `[dependencies]` in the manifest: what the diff of an addition shows above the new line. */
  function lastDependency(name: string): string | undefined {
    try {
      let inside = false;
      let last: string | undefined;
      for (const raw of readFileSync(join(dirOf(name), "pixi.toml"), "utf8").split(/\r?\n/)) {
        const line = raw.trim();
        if (line.startsWith("[")) inside = line === "[dependencies]";
        else if (inside && line !== "" && !line.startsWith("#")) last = line;
      }
      return last;
    } catch {
      return undefined;
    }
  }

  /** The packages on conda-forge that match a query, minus the ones the environment already has. */
  async function search(input: { readonly name?: string; readonly query: string }): Promise<{
    readonly packages: FoundPackage[];
    /** The manifest's last dependency line, when an environment was named. */
    readonly lastDependency?: string;
  }> {
    const query = input.query.trim();
    if (!QUERY.test(query))
      throw refusal(
        "rejected",
        "a search has letters, digits, - _ . and * (a wildcard), and at most 60 characters",
      );
    if (input.name !== undefined && (!NAME.test(input.name) || !existsSync(dirOf(input.name))))
      throw refusal("not_found", "no such environment");
    const pixi = await locatePixi();
    if (!pixi.found || pixi.path === undefined)
      throw pixi.reason === undefined
        ? refusal("rejected", "pixi was not found")
        : new MethodError("rejected", pixi.reason);
    const subdir = system();
    // pixi reads a mirror only from a project: a search has one of its own, with nothing in it.
    let cwd: string | undefined;
    if (options.mirror?.() !== undefined) {
      cwd = join(root, ".search");
      await mkdir(cwd, { recursive: true });
      await writeFile(
        join(cwd, "pixi.toml"),
        `[workspace]\nname = "search"\nchannels = ["conda-forge"]\nplatforms = ["${subdir}"]\n`,
      );
      await useMirror(cwd);
    }
    // The latest build of each name; the older ones and the other platforms only repeat it.
    const latest = new Map<string, { version: string; timestamp: number }>();
    const ask = async (pattern: string) => {
      const answer = await pixiRun(
        pixi,
        ["search", "--json", "--channel", "conda-forge", "--platform", subdir, pattern],
        cwd === undefined ? {} : { cwd },
      );
      if (answer.code !== 0) {
        const said = tail(answer);
        if (!/dns|connect|network|timed out|resolve|unreachable|error sending request/i.test(said))
          throw new MethodError("rejected", said);
        throw options.mirror?.() === undefined
          ? refusal(
              "rejected",
              "conda-forge could not be reached: check the network connection ({said})",
              { said },
            )
          : refusal(
              "rejected",
              "The mirror of Settings could not be reached: check its address and the network connection ({said})",
              { said },
            );
      }
      try {
        const start = answer.stdout.indexOf("{");
        const body = JSON.parse(start < 0 ? "{}" : answer.stdout.slice(start)) as Record<
          string,
          { name?: unknown; version?: unknown; timestamp?: unknown }[]
        >;
        for (const records of Object.values(body)) {
          if (!Array.isArray(records)) continue;
          for (const record of records) {
            if (typeof record.name !== "string" || typeof record.version !== "string") continue;
            const timestamp = typeof record.timestamp === "number" ? record.timestamp : 0;
            const seen = latest.get(record.name);
            if (seen === undefined || timestamp > seen.timestamp)
              latest.set(record.name, { version: record.version, timestamp });
          }
        }
      } catch {
        throw refusal("rejected", "pixi answered a search in a form this app cannot read");
      }
    };
    const installed = new Set(
      input.name === undefined ? [] : (await packages(input.name)).map((p) => p.name),
    );
    const wanted = () => [...latest.keys()].filter((name) => !installed.has(name)).length;
    // The name itself and what starts with it (`q*` holds `q`) first; anything containing it only to fill the cap.
    await ask(query.includes("*") ? query : `${query}*`);
    if (!query.includes("*") && wanted() < FOUND_LIMIT) await ask(`*${query}*`);
    const needle = query.replaceAll("*", "").toLowerCase();
    const rank = (name: string) => (name === needle ? 0 : name.startsWith(needle) ? 1 : 2);
    const found = [...latest.entries()]
      .filter(([name]) => !installed.has(name))
      .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
      .slice(0, FOUND_LIMIT);
    // Only the rows that are answered get a summary, all at once; a row without one has none.
    const offered = await Promise.all(
      found.map(async ([name, { version }]) => {
        const summary = await summaryOf(name);
        return { name, version, ...(summary === undefined ? {} : { summary }) };
      }),
    );
    const last = input.name === undefined ? undefined : lastDependency(input.name);
    return { packages: offered, ...(last === undefined ? {} : { lastDependency: last }) };
  }

  /**
   * Adds packages to an environment: pixi edits the manifest, solves again and writes a new `pixi.lock`. Only
   * one installation runs at a time. If pixi fails the manifest and the lock are put back as they were, so the
   * environment stays what it was (pixi itself leaves the manifest alone when the solve fails).
   */
  async function add(input: { readonly name: string; readonly packages: readonly string[] }) {
    const { name } = input;
    const asked = [...new Set(input.packages.map((p) => p.trim()).filter((p) => p !== ""))];
    if (!NAME.test(name) || !existsSync(interpreterOf(name)))
      throw refusal("not_found", "no such environment");
    if (asked.length === 0) throw refusal("rejected", "no package was asked for");
    for (const pkg of asked)
      if (!PACKAGE.test(pkg)) throw refusal("rejected", "not a package: {pkg}", { pkg });
    if (creating !== undefined)
      throw refusal(
        "conflict",
        "an environment is being installed: {name}; wait for it to finish",
        { name: creating.name },
      );
    const lines: string[] = [];
    const advance = (phase: Creation["phase"], line?: string) => {
      if (line !== undefined) lines.push(line);
      creating = { name, phase, lines: lines.slice(-6) };
      options.changed?.();
    };
    stopping = new AbortController();
    const { signal } = stopping;
    advance("preparing");
    const manifest = join(dirOf(name), "pixi.toml");
    const lock = join(dirOf(name), "pixi.lock");
    const mine = chosenName() === name;
    const before = {
      manifest: await readFile(manifest).catch(() => undefined),
      lock: await readFile(lock).catch(() => undefined),
    };
    try {
      const pixi = await locatePixi();
      if (!pixi.found || pixi.path === undefined)
        throw pixi.reason === undefined
          ? refusal("rejected", "pixi was not found")
          : new MethodError("rejected", pixi.reason);
      advance("installing");
      await useMirror(dirOf(name));
      const result = await pixiRun(pixi, ["add", "--manifest-path", manifest, ...asked], {
        onLine: (line) => advance("installing", line),
        signal,
      });
      if (signal.aborted) throw new Error(CANCELLED);
      if (result.code !== 0) throw new Error(tail(result));
      advance("finishing");
      const meta = readMeta(name);
      const had = before.lock === undefined ? undefined : sha8(before.lock);
      await writeFile(
        join(dirOf(name), "meta.json"),
        `${JSON.stringify(
          {
            createdAt: meta.createdAt ?? now().toISOString(),
            requested: [...new Set([...(meta.requested ?? []), ...asked])],
            was: [...new Set([...(meta.was ?? []), ...(had === undefined ? [] : [had])])],
          },
          null,
          2,
        )}\n`,
      );
      if (mine) carry(name);
    } catch (error) {
      if (before.manifest !== undefined) await writeFile(manifest, before.manifest);
      if (before.lock !== undefined) await writeFile(lock, before.lock);
      if (error instanceof MethodError) throw error;
      throw new MethodError("rejected", error instanceof Error ? error.message : String(error));
    } finally {
      creating = undefined;
      stopping = undefined;
      options.changed?.();
    }
  }

  /**
   * What adding packages would change, or what a new environment would have. pixi works it out in a temporary copy of the
   * manifest and the lock: nothing is installed, and the environment is not touched.
   */
  async function preview(input: {
    readonly name: string;
    readonly packages: readonly string[];
    readonly language?: EnvironmentLanguage;
  }) {
    const { name } = input;
    if (!NAME.test(name)) throw refusal("not_found", "no such environment");
    for (const pkg of input.packages)
      if (!PACKAGE.test(pkg)) throw refusal("rejected", "not a package: {pkg}", { pkg });
    const pixi = await locatePixi();
    if (!pixi.found || pixi.path === undefined)
      throw pixi.reason === undefined
        ? refusal("rejected", "pixi was not found")
        : new MethodError("rejected", pixi.reason);
    const exists = existsSync(interpreterOf(name));
    const copy = await mkdtemp(join(tmpdir(), "kinquiria-preview-"));
    const manifest = join(copy, "pixi.toml");
    try {
      if (exists)
        for (const file of ["pixi.toml", "pixi.lock"])
          await copyFile(join(dirOf(name), file), join(copy, file));
      else {
        const init = await pixiRun(pixi, ["init", "--channel", "conda-forge", copy]);
        if (init.code !== 0) throw new MethodError("rejected", tail(init));
      }
      await useMirror(copy);
      const text = () => readFile(manifest, "utf8");
      const before = {
        manifest: await text(),
        packages: exists ? await packagesOf(pixi, manifest, "--no-install") : [],
      };
      const solved = await pixiRun(
        pixi,
        [
          "add",
          "--no-install",
          "--manifest-path",
          manifest,
          ...(exists ? input.packages : withRequired(input.packages, input.language)),
        ],
        { signal: AbortSignal.timeout(PREVIEW_MS) },
      );
      if (solved.code !== 0) throw new MethodError("rejected", tail(solved));
      const had = new Map(before.packages.map((pkg) => [pkg.name, pkg]));
      const after = await packagesOf(pixi, manifest, "--no-install");
      const has = new Set(after.map((pkg) => pkg.name));
      return {
        exists,
        manifest: { before: before.manifest, after: await text() },
        added: after
          .filter((pkg) => !had.has(pkg.name))
          .map(({ name, version, sizeBytes }) => ({
            name,
            version,
            ...(sizeBytes === undefined ? {} : { sizeBytes }),
          })),
        changed: after.flatMap(({ name, version }) => {
          const from = had.get(name)?.version;
          return from === undefined || from === version ? [] : [{ name, from, to: version }];
        }),
        removed: before.packages.filter((pkg) => !has.has(pkg.name)).map((pkg) => pkg.name),
      };
    } finally {
      await rm(copy, { recursive: true, force: true });
    }
  }

  /** Stops the installation that is going on: what it began is undone, and whoever asked for it is told so. */
  function cancel(): boolean {
    if (stopping === undefined) return false;
    stopping.abort();
    return true;
  }

  /** What was asked for, as `pixi.toml` says it. */
  async function manifest(name: string): Promise<string> {
    if (!NAME.test(name)) throw refusal("not_found", "no such environment");
    try {
      return await readFile(join(dirOf(name), "pixi.toml"), "utf8");
    } catch {
      throw refusal("not_found", "no such environment");
    }
  }

  /** Whether an address answers as a mirror of conda-forge does. One request, when the person presses Test. */
  async function testMirror(address: string): Promise<{ works: boolean; reached: boolean }> {
    if (!safeEndpoint(address))
      throw new InvalidParams(
        "The address of a mirror begins with http:// or https:// and holds no name or password.",
      );
    const index = `${address.replace(/\/+$/, "")}/conda-forge/noarch/repodata.json`;
    const signal = AbortSignal.timeout(MIRROR_MS);
    try {
      const { ok } = await fetch(index, { method: "HEAD", signal });
      return { works: ok, reached: true };
    } catch {
      return { works: false, reached: false };
    }
  }

  // A project begun before its environment was kept with it, or whose environment another project changed on this computer.
  const mine = chosenName();
  if (
    mine !== undefined &&
    existsSync(interpreterOf(mine)) &&
    readMeta(mine).standsFor === undefined
  )
    carry(mine);

  return {
    /** The folder every environment is in. */
    home: root,
    testMirror,
    cancel,
    manifest,
    locatePixi,
    /** An environment is being made or changed, so pixi is in use. */
    busy: () => creating !== undefined,
    status,
    list,
    defaultEnvironment,
    commandEnvironment,
    runPixi: pixiRun,
    useMirror,
    setDefault,
    create,
    restore,
    search,
    add,
    preview,
    /** Whether it is there and can run. */
    ready: (name: string) => NAME.test(name) && existsSync(interpreterOf(name)),
    packages,
    /** For tests: the folder an environment's pixi project is in. */
    directoryOf: dirOf,
  };
}

export type Environments = ReturnType<typeof createEnvironments>;
