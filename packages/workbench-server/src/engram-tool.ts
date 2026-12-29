/**
 * The Engram that keeps the agent's memory (ADR-0024, amendment of 2026-12-29): one pinned release that the application
 * fetches with the person's yes, and runs for itself. Its data are in the application's folder; another Engram on the
 * computer, and what it keeps, is neither used nor opened.
 */
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { promisify } from "node:util";
import type { MemoryAddress } from "@kinquiria/harness";
import { createManagedProgram } from "./managed-program.js";
import {
  assetOf,
  overrideFrom,
  type PinnedRelease,
  type ReleaseFacts,
  releaseFacts,
  type ToolTask,
} from "./managed-tool.js";

const VERSION = "3.9.0";
const BASE = `https://github.com/Gentleman-Programming/engram/releases/download/v${VERSION}`;
const asset = (name: string, bytes: number, sha256: string, programBytes: number) => ({
  name: `engram_${VERSION}_${name}`,
  url: `${BASE}/engram_${VERSION}_${name}`,
  bytes,
  sha256,
  archive: name.endsWith(".zip") ? ("zip" as const) : ("tar.gz" as const),
  programBytes,
});
/** Published 2026-12-22; the six were downloaded, checked and measured on 2026-12-29. */
export const ENGRAM_RELEASE: PinnedRelease = {
  version: VERSION,
  assets: {
    "linux-x64": asset(
      "linux_amd64.tar.gz",
      8677102,
      "aaea383d0c99e7c134718c79326c748891672d1387b6e42c1e429ed00aa3eb98",
      23376034,
    ),
    "linux-arm64": asset(
      "linux_arm64.tar.gz",
      7988948,
      "dd22b881e94f06285081b69ee9ea4d9f3a4655d23353b3879de614cbf1b2c68a",
      21758114,
    ),
    "darwin-x64": asset(
      "darwin_amd64.tar.gz",
      8784398,
      "ac3e29c2f44c7d3304b4cad306ec41876373b3cd2298941fc1cb9b7b82a18e2d",
      23758512,
    ),
    "darwin-arm64": asset(
      "darwin_arm64.tar.gz",
      8270830,
      "15a48f57596e7b31d409c7e0f4a73e442ee88eee18bb8b16eae26a5c6dd15ee0",
      22284802,
    ),
    "win32-x64": asset(
      "windows_amd64.zip",
      8955396,
      "0501c0cb652da3db99ce29ca4064651641e1b8e58473f7aaab95bdf1bcad9765",
      24169984,
    ),
    "win32-arm64": asset(
      "windows_arm64.zip",
      8111708,
      "71b8eaa68209bb8023eb363833645e6a8acd1bbde0571f77971cffd2d151af2d",
      22206976,
    ),
  },
};
/** What the archive holds besides the program: for its cloud, that the application does not use. */
const BESIDE = ["tools/cloud-sync-projects.ps1", "tools/cloud-sync-projects.sh"];
/** The variable by which a test points the server at a local release. It is read from the server's own environment only. */
export const ENGRAM_RELEASE_OVERRIDE_ENV = "KINQUIRIA_TEST_ENGRAM_RELEASE";

/** It is ready in some 50 ms; a slow disk, or a first look of an antivirus, takes longer. */
const START_MS = 10_000;
const STOP_MS = 3000;

export interface EngramStatus {
  readonly installed: boolean;
  readonly version?: string;
  readonly release?: ReleaseFacts;
}

interface Running {
  readonly child: ChildProcess;
  readonly gone: Promise<void>;
  readonly address: Promise<MemoryAddress>;
}

export function createEngram(options: {
  /** `<app data>/tools/engram`. */
  readonly home: string;
  /** Where the memories are: they stay when the program is removed. */
  readonly data: string;
  readonly platform?: NodeJS.Platform;
  readonly arch?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly idPrefix?: string;
  readonly emit?: (task: ToolTask) => void;
}) {
  const env = options.env ?? {};
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const wanted =
    overrideFrom(env, ENGRAM_RELEASE_OVERRIDE_ENV, "engram-release") ??
    assetOf(ENGRAM_RELEASE, platform, arch);
  const managed = createManagedProgram({
    tool: "engram",
    label: "Engram",
    idPrefix: options.idPrefix ?? "EG",
    program: "engram",
    beside: BESIDE,
    home: options.home,
    platform,
    arch,
    asset: wanted,
    ...(options.emit === undefined ? {} : { emit: options.emit }),
  });
  const { downloads } = managed;
  const place = {
    PATH: env.PATH,
    // Windows does not open a socket without it.
    SystemRoot: env.SystemRoot,
    // It has no other home: what the person keeps in `~/.engram` is never found.
    HOME: options.data,
    USERPROFILE: options.data,
    ENGRAM_DATA_DIR: options.data,
    ENGRAM_NO_UPDATE_CHECK: "1",
  };
  let running: Running | undefined;
  let closed = false;
  let removing = false;

  /** Starts it for this application alone: a port and a key of this run, and it ends when its standard input does. */
  function start(program: string): Running {
    mkdirSync(options.data, { recursive: true });
    const token = randomBytes(32).toString("hex");
    const child = spawn(program, ["serve", "--session-owned"], {
      env: { ...place, ENGRAM_TOKEN: token },
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
    });
    child.stdin?.on("error", () => undefined);
    let settle: (address: MemoryAddress) => void = () => undefined;
    const address = new Promise<MemoryAddress>((resolve) => {
      settle = resolve;
    });
    const failed = (reason: string) => settle({ status: "unavailable", reason });
    const late = setTimeout(() => {
      failed("its program, Engram, did not start in time");
      child.kill();
    }, START_MS);
    let said = "";
    child.stdout?.setEncoding("utf8").on("data", (text: string) => {
      // One line says where it listens; nothing else is read.
      if (said.includes("\n")) return;
      said += text;
      if (!said.includes("\n")) return;
      clearTimeout(late);
      const baseUrl = endpointOf(said);
      if (baseUrl === undefined) {
        failed("its program, Engram, did not say where it listens");
        child.kill();
      } else settle({ baseUrl, token });
    });
    const gone = new Promise<void>((resolve) => {
      const ended = () => {
        clearTimeout(late);
        failed("its program, Engram, could not be started");
        if (running?.child === child) running = undefined;
        resolve();
      };
      child.once("exit", ended);
      child.once("error", ended);
    });
    return { child, gone, address };
  }

  async function stop(): Promise<void> {
    const now = running;
    if (now === undefined) return;
    running = undefined;
    now.child.stdin?.end();
    const late = setTimeout(() => now.child.kill("SIGKILL"), STOP_MS);
    await now.gone;
    clearTimeout(late);
  }

  return {
    /** Where the memory answers, starting its program when it is not running; or why there is none. */
    async address(): Promise<MemoryAddress> {
      const own = env.KINQUIRIA_ENGRAM_URL;
      if (own) {
        const token = env.ENGRAM_HTTP_TOKEN;
        return { baseUrl: own, ...(token ? { token } : {}) };
      }
      const program = await managed.binary();
      if (program === undefined)
        return {
          status: "unavailable",
          reason: "its program, Engram, is not on this computer",
          missing: true,
        };
      if (closed) return { status: "unavailable", reason: "the application is closing" };
      if (removing)
        return { status: "unavailable", reason: "its program, Engram, is being removed" };
      try {
        running ??= start(program);
      } catch (error) {
        // Some programs are refused before they begin: a damaged one, or one that the system blocks.
        const why = error instanceof Error ? error.message : String(error);
        return {
          status: "unavailable",
          reason: `its program, Engram, could not be started (${why})`,
        };
      }
      return running.address;
    },
    async status(): Promise<EngramStatus> {
      const program = await managed.binary();
      // The program says it: what is here may be of an earlier version of the application.
      const version =
        program === undefined
          ? undefined
          : await promisify(execFile)(program, ["version"], { env: place, timeout: STOP_MS }).then(
              ({ stdout }) => /^engram v?(\S+)/.exec(stdout)?.[1],
              () => undefined,
            );
      return {
        installed: program !== undefined,
        ...(version === undefined ? {} : { version }),
        ...releaseFacts(VERSION, wanted),
      };
    },
    download: downloads.download,
    cancel: downloads.cancel,
    list: downloads.list,
    wait: downloads.wait,
    /** Removes the program. What the agent remembers stays, and is there again if it comes back. */
    async remove(): Promise<void> {
      downloads.assertIdle();
      removing = true;
      try {
        await stop();
        await managed.remove();
      } finally {
        removing = false;
      }
    },
    /** Ends it as a crash does, for a test. */
    kill: () => void running?.child.kill("SIGKILL"),
    async close(): Promise<void> {
      closed = true;
      await downloads.close();
      await stop();
    },
  };
}
export type Engram = ReturnType<typeof createEngram>;

/** The address in the line it says when it is ready: only one of this computer is taken. */
function endpointOf(line: string): string | undefined {
  try {
    const said = JSON.parse(line.slice(0, line.indexOf("\n"))) as { endpoint?: unknown };
    const url = new URL(String(said.endpoint));
    return url.protocol === "http:" && url.hostname === "127.0.0.1" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}
