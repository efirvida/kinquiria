/**
 * JupyterLab, one click away (ADR-0013 decision 10): the environment's own, over the project's folder, for what the notebook
 * view does not show. It listens on this computer only, with a key made for this run of the application, and it ends with it.
 * The file on disk is the only thing both share: what JupyterLab saves reaches the application as any other outside change.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { refusal } from "./errors.js";

/** Its first start reads every extension from disk: slow on a cold or a loaded computer. */
const START_MS = 90_000;
const STOP_MS = 5_000;
const POLL_MS = 100;

/**
 * JupyterLab's own command, which also ends when its standard input closes: an application that dies leaves no server behind.
 * The key travels in the environment and never in the arguments, which other people of the computer can read.
 */
const PROGRAM = `
import os, signal, sys, threading
def leave():
    sys.stdin.buffer.read()
    os.kill(os.getpid(), signal.SIGTERM)
threading.Thread(target=leave, daemon=True).start()
sys.argv[0] = "jupyter-lab"
from jupyterlab.labapp import main
main()
`;

export interface JupyterLabOptions {
  readonly projectDir: string;
  readonly startMs?: number;
}

/** Where a JupyterLab is: its environment and the Python of it. */
export interface LabPlace {
  readonly name: string;
  readonly python: string;
}

interface Running {
  readonly child: ChildProcess;
  readonly base: Promise<string>;
}

/** A port nobody uses now. JupyterLab takes another one if somebody else takes it first, and says which. */
const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() =>
        resolve(typeof address === "object" && address !== null ? address.port : 0),
      );
    });
  });

/** What the server says of itself once it listens (`jpserver-<pid>.json`, jupyter_server's own file): its port. */
async function listening(runtime: string): Promise<string | undefined> {
  const found = (await readdir(runtime)).find((name) => /^jpserver-\d+\.json$/.test(name));
  if (found === undefined) return undefined;
  try {
    const { port, base_url } = JSON.parse(await readFile(join(runtime, found), "utf8")) as {
      port?: unknown;
      base_url?: unknown;
    };
    return typeof port === "number"
      ? `http://127.0.0.1:${port}${typeof base_url === "string" ? base_url : "/"}`
      : undefined;
  } catch {
    return undefined; // It is still being written.
  }
}

export function createJupyterLab(options: JupyterLabOptions) {
  const token = randomBytes(24).toString("hex");
  /** One for each environment that was asked for. */
  const servers = new Map<string, Running>();

  const gone = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null;

  async function start(place: LabPlace): Promise<Running> {
    const runtime = await mkdtemp(join(tmpdir(), "kinquiria-lab-"));
    const port = await freePort();
    const child = spawn(
      place.python,
      [
        "-I",
        "-c",
        PROGRAM,
        "--no-browser",
        "--ServerApp.ip=127.0.0.1",
        `--ServerApp.port=${port}`,
        `--ServerApp.root_dir=${options.projectDir}`,
      ],
      {
        cwd: options.projectDir,
        windowsHide: true,
        stdio: ["pipe", "ignore", "pipe"],
        env: {
          PATH: [dirname(place.python), process.env.PATH ?? "/usr/bin:/bin"].join(delimiter),
          LANG: "C.UTF-8",
          LC_ALL: "C.UTF-8",
          // The person's own settings of JupyterLab are in their home.
          ...(process.env.HOME === undefined ? {} : { HOME: process.env.HOME }),
          ...(process.env.USERPROFILE === undefined
            ? {}
            : { USERPROFILE: process.env.USERPROFILE, APPDATA: process.env.APPDATA }),
          JUPYTER_RUNTIME_DIR: runtime,
          JUPYTER_TOKEN: token,
        },
      },
    );
    let said = "";
    let failure: string | undefined;
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => {
      said = (said + chunk).slice(-4096);
    });
    child.stdin?.on("error", () => undefined);
    child.once("error", (error) => {
      failure = error.message;
    });
    child.once("close", () => void rm(runtime, { recursive: true, force: true }));
    const wait = async (): Promise<string> => {
      const until = Date.now() + (options.startMs ?? START_MS);
      while (Date.now() < until) {
        if (failure !== undefined || gone(child)) {
          const last = said.trim().split("\n").at(-1)?.replaceAll(token, "…");
          const reason = failure ?? last;
          throw reason === undefined || (failure === undefined && reason === "")
            ? refusal("rejected", "JupyterLab did not start: it ended at once")
            : refusal("rejected", "JupyterLab did not start: {reason}", { reason });
        }
        const base = await listening(runtime);
        if (base !== undefined) return base;
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      }
      child.kill("SIGKILL");
      throw refusal("rejected", "JupyterLab did not start in time");
    };
    const server = { child, base: wait() };
    servers.set(place.python, server);
    return server;
  }

  const starting = new Map<string, Promise<Running>>();
  /** The address of a project file in the JupyterLab of an environment, which is started when it is not running. */
  async function open(place: LabPlace, path: string): Promise<string> {
    let server = servers.get(place.python);
    if (server === undefined || gone(server.child)) {
      let made = starting.get(place.python);
      if (made === undefined) {
        made = start(place).finally(() => starting.delete(place.python));
        starting.set(place.python, made);
      }
      server = await made;
    }
    const base = await server.base;
    const file = path.split("/").map(encodeURIComponent).join("/");
    return `${base}lab/tree/${file}?token=${token}`;
  }

  /** Ends every JupyterLab, and with it the kernels it started. */
  async function close(): Promise<void> {
    await Promise.allSettled(starting.values());
    await Promise.all(
      [...servers.values()].map(async ({ child }) => {
        if (gone(child)) return;
        const ended = new Promise<void>((resolve) => child.once("exit", () => resolve()));
        child.kill("SIGTERM");
        const timer = setTimeout(() => child.kill("SIGKILL"), STOP_MS);
        await ended;
        clearTimeout(timer);
      }),
    );
    servers.clear();
  }

  return { open, close };
}
