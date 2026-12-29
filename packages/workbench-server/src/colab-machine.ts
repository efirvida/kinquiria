/**
 * The machine of Google Colab where an analysis is (ADR-0108, decision 21). Google's program is a bridge for the `ssh` of this
 * computer, so what is done there is done as on any other computer. All goes through one connection that is kept open:
 * Google allows few at once. Its key is made for this, and those of the person are not used.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { ColabProgram } from "./colab-place.js";
import { MethodError, refusal } from "./errors.js";
import type { Queue } from "./far-script.js";
import type { PlaceMachine } from "./places/place-machine.js";
import { lastWords, type RemoteShell, sshShell, startProgram } from "./remote-shell.js";
import { isRunning } from "./running.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";
import { sshPlace } from "./ssh-place.js";

const CONNECTS_MS = 60_000;
/** One that failed is not tried again with every question. */
const REST_MS = 3_000;
/** What asks for one may go on alone after the application ends: until then, that nobody has it says nothing. */
const COMES_MS = 15 * 60_000;
const GIVES_BACK_MS = 90_000;

export function colabMachine(options: {
  readonly name: string;
  readonly env: Readonly<Record<string, string>>;
  readonly program: ColabProgram;
  readonly kinds: readonly Queue[];
  /** Where the key is, for all the projects. */
  readonly configDir: string;
  /** Where it is written which one is of this project. */
  readonly keepDir: string;
  /** For the tests: another program in the place of `ssh`. */
  readonly ssh?: string;
}): PlaceMachine & { readonly shell: RemoteShell; close(): void } {
  const { name, program } = options;
  const listFile = join(options.keepDir, "machine.json");
  const hosts = join(options.keepDir, "machine.hosts");
  const key = join(options.configDir, "colab", "key");
  const kept = () =>
    readConfiguration(listFile) as {
      machine?: unknown;
      own?: unknown;
      /** Who asked for it, and when. */
      by?: unknown;
      asked?: unknown;
    };
  const machine = (): string | undefined => {
    const { machine: of } = kept();
    return typeof of === "string" && /^kq-[0-9a-f]+$/.test(of) ? of : undefined;
  };
  const over = new AbortController();
  /** The path of a socket is short by force, and nobody else may put one in its place. */
  let folder: string | undefined;
  const socket = () => {
    folder ??= mkdtempSync(join(tmpdir(), "kq-"));
    return join(folder, "s");
  };
  const ended = () =>
    refusal("machine_ended", "The machine of {name} ended, and its files with it.", { name });

  const words = (of: string): string[] =>
    [
      // The settings of the person are for their computers, and this is none of them.
      ["-F", "/dev/null"],
      ["-o", `ProxyCommand=${program.bridge(of, key).replaceAll("%", "%%")}`],
      // Its host key is new with each machine: what says that it is ours is the account.
      ["-o", "StrictHostKeyChecking=accept-new"],
      ["-o", `UserKnownHostsFile="${hosts.replaceAll("%", "%%")}"`],
      ["-o", `ControlPath="${socket().replaceAll("%", "%%")}"`],
      ["-o", "LogLevel=ERROR"],
    ].flat();
  const connection = (of: string) => ({
    host: "colab-runtime",
    user: "root",
    key,
    words: words(of),
  });

  let open: { readonly of: string; readonly up: Promise<void>; close(): void } | undefined;
  let failed: { readonly at: number; readonly error: unknown } | undefined;
  function connect(of: string): NonNullable<typeof open> {
    const leave = new AbortController();
    rmSync(socket(), { force: true });
    const there = startProgram(
      options.ssh ?? "ssh",
      [
        ...["-M", "-N", "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=40"],
        ...["-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=4"],
        ...["-i", key.replaceAll("%", "%%"), "-o", "IdentitiesOnly=yes", "-l", "root"],
        ...words(of),
        "colab-runtime",
      ],
      { env: program.env, keep: true, signal: AbortSignal.any([over.signal, leave.signal]) },
    );
    let said: string | undefined;
    const forget = (text: string) => {
      said = text;
      if (open === mine) open = undefined;
    };
    void there.ended.then(
      (answer) => forget(lastWords(answer)),
      () => forget(""),
    );
    const up = async () => {
      const from = Date.now();
      while (!existsSync(socket())) {
        if (said === undefined && Date.now() - from < CONNECTS_MS) {
          await sleep(50);
          continue;
        }
        leave.abort();
        if (!(await program.names(over.signal)).includes(of)) throw ended();
        throw refusal("rejected", "{name} does not answer. It says: {said}", {
          name,
          said: said || "?",
        });
      }
    };
    const mine = { of, up: up(), close: () => leave.abort() };
    mine.up.catch((error: unknown) => {
      failed = { at: Date.now(), error };
      if (open === mine) open = undefined;
    });
    return mine;
  }
  /** The connection that all share is there. */
  async function ready(): Promise<void> {
    const of = machine();
    if (of === undefined) throw ended();
    if (open?.of !== of) {
      if (failed !== undefined && Date.now() - failed.at < REST_MS) throw failed.error;
      open?.close();
      open = connect(of);
    }
    await open.up;
  }
  const leave = () => {
    open?.close();
    open = undefined;
    failed = undefined;
  };

  const shell = sshShell({
    env: program.env,
    ...(options.ssh === undefined ? {} : { ssh: options.ssh }),
    connectionOf: () => {
      const of = machine();
      if (of === undefined) throw ended();
      return connection(of);
    },
    ready,
  });

  async function makeKey(signal: AbortSignal): Promise<void> {
    if (existsSync(key) && existsSync(`${key}.pub`)) return;
    mkdirSync(dirname(key), { recursive: true, mode: 0o700 });
    rmSync(key, { force: true });
    const making = startProgram(
      "ssh-keygen",
      ["-q", "-t", "ed25519", "-N", "", "-C", "kinquiria", "-f", key],
      { env: options.env, keep: true, signal },
    );
    making.stdin.end();
    const answer = await making.ended.catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      throw refusal(
        "rejected",
        "This computer has no ssh, which is needed to work in the machine.",
      );
    });
    if (answer.code !== 0)
      throw refusal("rejected", "ssh says: {said}", { said: lastWords(answer) || "?" });
  }
  const onItsWay = () => refusal("rejected", "A machine is on its way.");
  async function giveBack(of: string, signal: AbortSignal): Promise<void> {
    const answer = await program.end(of, signal);
    if (answer.code !== 0) {
      if ((await program.names(signal)).includes(of))
        throw refusal("rejected", "Colab says: {said}", { said: program.said(answer) || "?" });
      const { own, asked } = kept();
      if (own === undefined && typeof asked === "number" && Date.now() - asked < COMES_MS)
        throw onItsWay();
    }
    leave();
    if (machine() !== of) return;
    rmSync(listFile, { force: true });
    rmSync(hosts, { force: true });
  }

  let making = false;
  return {
    kinds: options.kinds,
    own() {
      const { own } = kept();
      if (typeof own !== "string") throw ended();
      return own;
    },
    place: sshPlace(shell),
    shell,
    held: () => machine() !== undefined,
    left() {
      const { by } = kept();
      return machine() !== undefined && !making && !(by !== process.pid && isRunning(by));
    },
    async make(kind, signal) {
      if (!options.kinds.some((one) => one.name === kind))
        throw refusal("rejected", "{name} has no machine of that kind.", { name });
      if (making) throw onItsWay();
      making = true;
      try {
        const had = machine();
        if (had !== undefined && (await program.names(signal)).includes(had))
          throw refusal("rejected", "This project has a machine already. Give it back first.");
        leave();
        rmSync(hosts, { force: true });
        await makeKey(signal);
        const of = `kq-${randomBytes(6).toString("hex")}`;
        // Before it is asked for: whatever happens then, it is known that it is ours.
        const asked = { machine: of, by: process.pid, asked: Date.now() };
        writeConfiguration(listFile, asked);
        const answer = await program.make(of, kind);
        if (answer.code !== 0) {
          rmSync(listFile, { force: true });
          throw refusal("rejected", "Colab says: {said}", { said: program.said(answer) || "?" });
        }
        try {
          await ready();
          // The work of Colab is in `/content`, beside the folder where a person begins.
          const where = await shell.run(name, "cd && pwd && cd ../content && pwd", signal);
          const [home = "", root = ""] = where.out.trim().split("\n").slice(-2);
          if (where.code !== 0 || !home.startsWith("/") || !root.startsWith("/"))
            throw refusal("rejected", "{name} does not answer.", { name });
          writeConfiguration(listFile, { ...asked, own: `${home}/.kinquiria` });
          return root;
        } catch (error) {
          // It costs, and nothing can be done with it. What was asked may have been stopped: this is not.
          await giveBack(of, AbortSignal.timeout(GIVES_BACK_MS)).catch(() => undefined);
          throw error;
        }
      } catch (error) {
        if (error instanceof MethodError || signal.aborted) throw error;
        throw refusal("rejected", "{name} does not answer.", { name });
      } finally {
        making = false;
      }
    },
    async end(signal) {
      if (making) throw onItsWay();
      const of = machine();
      if (of !== undefined) await giveBack(of, signal);
    },
    /** The machine stays: the person gives it back, or Google ends it when nobody uses it. */
    close() {
      over.abort();
      if (folder !== undefined) rmSync(folder, { recursive: true, force: true });
    },
  };
}
