/**
 * Google Colab, through Google's own program `colab`, which the person installs and signs in to (ADR-0087 decision 2). Each
 * job has a machine of its own, with a name that no other has: it is made when the job is sent, what the job made is copied
 * here when it ends, and then the machine is given back. Only the machines of that list, which is ours, are ever ended.
 *
 * The program that runs the job goes on in the machine with nobody connected, and while it runs its files can be read. A
 * machine with nothing to do is ended by Google after a while, with all that it has.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { appendFile, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { colabSignIn, type SignIn } from "./colab-sign-in.js";
import { MethodError, refusal } from "./errors.js";
import type { Delivered, FarPlace, PlaceAnswer } from "./far-place.js";
import {
  type Ended,
  type FileThere,
  nameThere,
  type Queue,
  type QueuedJob,
  quoted,
  runScript,
  type StageRead,
  type Why,
} from "./far-script.js";
import { findOnPath } from "./manuscript-build.js";
import { lastWords, type RemoteAnswer, startProgram } from "./remote-shell.js";

/** The only name it has: there is one account. */
export const COLAB = "Google Colab";
const ROOT = "/content/kq";
/** The program gives up on a larger piece. */
const PIECE_BYTES = 8 * 1024 * 1024;
const MOST_SENT_BYTES = 200 * 1024 * 1024;
const MOST_MADE_BYTES = 1024 ** 3;
/** Google does not let a machine without a paid plan live longer. */
const LONGEST = 12 * 3600;
/** One whose job never began is given back. */
const IDLE_AFTER_MS = 10 * 60_000;

/** What a free account was given on 2026-12-28; the others depend on the plan, and Google says no when it is not in it. */
export const MACHINES: readonly Queue[] = [
  { name: "CPU", cores: 2, memoryGb: 12, gpus: 0, freeNodes: 0, maxSeconds: LONGEST },
  { name: "T4", cores: 2, memoryGb: 12, gpus: 1, freeNodes: 0, maxSeconds: LONGEST },
  { name: "L4", cores: 0, memoryGb: 0, gpus: 1, freeNodes: 0, maxSeconds: LONGEST },
  { name: "A100", cores: 0, memoryGb: 0, gpus: 1, freeNodes: 0, maxSeconds: LONGEST },
];

/** Runs in the kernel of the machine until the job ends, and writes how it goes where it can be read meanwhile. */
const runner = (
  pieces: number,
): string => `import json, os, platform, resource, subprocess, tarfile, time
root = "${ROOT}"; work = root + "/work"
os.makedirs(work, exist_ok=True)
with open(root + "/pack.tar", "wb") as whole:
    for n in range(${pieces}):
        with open(f"${ROOT}-in-{n}", "rb") as piece:
            whole.write(piece.read())
with tarfile.open(root + "/pack.tar") as pack:
    pack.extractall(work, filter="data")
os.replace(work + "/.kq-job.sh", root + "/job.sh")
os.remove(root + "/pack.tar")
def there():
    found = {}
    for folder, _, names in os.walk(work):
        for name in names:
            path = os.path.join(folder, name)
            if os.path.isfile(path) and not os.path.islink(path):
                info = os.stat(path)
                found[os.path.relpath(path, work)] = (info.st_size, info.st_mtime)
    return found
def text(path, most=200000):
    try:
        with open(path, "rb") as file:
            file.seek(max(0, os.path.getsize(path) - most))
            return file.read().decode("utf-8", "replace")
    except OSError:
        return ""
sent = there()
began = time.time()
# Colab leaves one thread to the libraries of numbers, whatever the cores are.
job = subprocess.Popen(["bash", root + "/job.sh"], cwd=root, env={**os.environ, "OMP_NUM_THREADS": str(os.cpu_count() or 1)}, stdout=open(root + "/out.txt", "wb"), stderr=subprocess.STDOUT)
def say(**more):
    now = there()
    made = [[path, *now[path]] for path in sorted(now) if now[path] != sent.get(path)][:2000]
    state = {"began": began, "now": time.time(), "stage": text(root + "/stage"), "python": text(root + "/python"), "printed": text(root + "/out.txt"), "files": made, **more}
    with open(root + "/state.part", "w") as file:
        json.dump(state, file)
    os.replace(root + "/state.part", root + "/state.json")
    return made
say()
print("@@begun", flush=True)
while True:
    try:
        code = job.wait(timeout=5)
        break
    except subprocess.TimeoutExpired:
        say()
ended = time.time()
used = resource.getrusage(resource.RUSAGE_CHILDREN)
left = ${MOST_MADE_BYTES}
pieces, dropped = 0, []
with tarfile.open(root + "/made.tar", "w") as pack:
    for path, size, _ in say():
        if size > left:
            dropped.append(path)
            continue
        left -= size
        pack.add(os.path.join(work, path), arcname=path)
with open(root + "/made.tar", "rb") as whole:
    while piece := whole.read(${8 * PIECE_BYTES}):
        with open(f"{root}/made.{pieces}", "wb") as file:
            file.write(piece)
        pieces += 1
say(ended=ended, code=code, pieces=pieces, dropped=dropped, cpu=used.ru_utime + used.ru_stime, peak=used.ru_maxrss)
`;

interface State {
  readonly began: number;
  readonly now: number;
  readonly stage: string;
  readonly python: string;
  readonly printed: string;
  readonly files: readonly (readonly [string, number, number])[];
  readonly ended?: number;
  readonly code?: number;
  readonly pieces?: number;
  readonly dropped?: readonly string[];
  readonly cpu?: number;
  readonly peak?: number;
}

/** What the program says, without its own name before each line, and without the addresses: they carry a key of the machine. */
export const saidByColab = (answer: RemoteAnswer): string =>
  lastWords(answer)

    .replaceAll(/\[colab\] /g, "")
    .replaceAll(/(?: for url:)?\s*\b\w+:\/\/\S+/g, "")
    .replaceAll(/\b(?:[\w-]*token|authuser)=\S+/gi, "")

    .trim();

/** The interface says beside these the lines that the person has to run. */
const NOT_HERE = { said: "the program is not on this computer" };
const noProgram = (uv: boolean) =>
  uv
    ? refusal(
        "colab_missing",
        "This computer has no colab, the program of Google that this uses.",
        NOT_HERE,
      )
    : refusal(
        "uv_missing",
        "This computer has no colab, the program of Google that this uses.",
        NOT_HERE,
      );

/** What is asked of Google's program about a machine that has a name of ours. */
export interface ColabProgram {
  readonly env: Readonly<Record<string, string>>;
  /** The names that are alive; those that are not ours have no name here. */
  names(signal: AbortSignal): Promise<string[]>;
  make(machine: string, kind: string): Promise<RemoteAnswer>;
  end(machine: string, signal: AbortSignal): Promise<RemoteAnswer>;
  /** The line that joins `ssh` to a machine. */
  bridge(machine: string, key: string): string;
  said(answer: RemoteAnswer): string;
}

/**
 * How long a machine may be asked for. The program tries again by itself, and one that is cut in the middle can leave a
 * machine that nobody knows of.
 */
const MAKES_SECONDS = 900;

export function colabPlace(options: {
  readonly env: Readonly<Record<string, string>>;
  /** For the tests: another program in the place of `colab`. */
  readonly program?: string;
  /** Where the list of our machines is, with the key of each: only the person reads it. */
  readonly configDir: string;
  /** Where what a job made waits until it is brought. */
  readonly keepDir: string;
}): FarPlace & { readonly signIn: SignIn; readonly machine: ColabProgram } {
  const { keepDir } = options;
  const env = { ...options.env, BROWSER: "true", NO_COLOR: "1", COLUMNS: "400" };
  const list = join(options.configDir, "colab", "sessions.json");
  const madeOf = (id: string) => join(keepDir, `${id}.made`);
  const lastOf = (id: string) => join(keepDir, `${id}.state`);

  /** Where uv puts what it installs is often not in the path of a program that was opened from the desktop. */
  const find = (name: string) =>
    findOnPath(
      name,
      [options.env.PATH, join(options.env.HOME ?? homedir(), ".local", "bin")]
        .filter(Boolean)
        .join(delimiter),
    );
  const start = (
    args: readonly string[],
    seconds: number,
    signal: AbortSignal,
    heard?: (text: string) => void,
  ) => {
    mkdirSync(dirname(list), { recursive: true, mode: 0o700 });
    return startProgram(options.program ?? find("colab") ?? "colab", ["--config", list, ...args], {
      env,
      keep: true,
      ...(heard === undefined ? {} : { heard }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(seconds * 1000)]),
    });
  };
  async function run(
    args: readonly string[],
    seconds: number,
    signal: AbortSignal,
  ): Promise<RemoteAnswer> {
    try {
      const there = start(args, seconds, signal);
      there.stdin.end();
      const answer = await there.ended;
      // With nobody to write the code that Google shows, it ends.
      if (/authorization code|to authorize colab/i.test(`${answer.out}${answer.err}`))
        throw refusal("colab_signed_out", "Colab does not know who you are yet.", {
          said: "nobody is signed in",
        });
      return answer;
    } catch (error) {
      if (signal.aborted || error instanceof MethodError) throw error;
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        throw noProgram(find("uv") !== undefined);
      throw refusal("rejected", "{name} does not answer.", { name: COLAB });
    }
  }
  const good = async (args: readonly string[], seconds: number, signal: AbortSignal) => {
    const answer = await run(args, seconds, signal);
    if (answer.code !== 0)
      throw refusal("rejected", "Colab says: {said}", { said: saidByColab(answer) || "?" });
    return answer;
  };

  /** Every machine of the account. The name is there only for ours. */
  async function machines(signal: AbortSignal) {
    const { out, err } = await good(["sessions"], 30, signal);
    return `${out}\n${err}`.split("\n").flatMap((line) => {
      const found = /^\[(.+?)\] (\S+) \| Hardware: ([^|]+?) \|/.exec(line.trim());
      return found === null || found[1] === "colab"
        ? []
        : [{ name: found[1] ?? "", place: found[2] ?? "", hardware: found[3] ?? "" }];
    });
  }
  const make = (machine: string, kind: string) =>
    run(
      [
        "new",
        "--session",
        machine,
        ...(MACHINES.some(({ name, gpus }) => name === kind && gpus > 0) ? ["--gpu", kind] : []),
      ],
      MAKES_SECONDS,
      // Not even the end of the application cuts it.
      new AbortController().signal,
    );
  const end = (machine: string, signal: AbortSignal) =>
    run(["stop", "--session", machine], 60, signal);

  /** Reads a file of a machine; nothing when it is not there. */
  async function fetch(machine: string, from: string, to: string, signal: AbortSignal) {
    const answer = await run(["download", "--session", machine, from, to], 600, signal);
    if (answer.code === 0) return true;
    if (/not found/i.test(saidByColab(answer))) return false;
    throw refusal("rejected", "Colab says: {said}", { said: saidByColab(answer) || "?" });
  }

  /** What a job made is copied here before its machine is given back. */
  async function collect(id: string, machine: string, state: State, signal: AbortSignal) {
    mkdirSync(keepDir, { recursive: true });
    const own = mkdtempSync(join(keepDir, "collecting-"));
    try {
      const pack = join(own, "made.tar");
      writeFileSync(pack, "");
      for (let n = 0; n < (state.pieces ?? 0); n += 1) {
        const piece = join(own, "piece");
        if (!(await fetch(machine, `${ROOT}/made.${n}`, piece, signal)))
          throw refusal("rejected", "{name} does not answer.", { name: COLAB });
        await appendFile(pack, await readFile(piece));
      }
      const into = join(own, "made");
      mkdirSync(into);
      const unpack = startProgram("tar", ["-xf", pack, "-C", into], {
        env: options.env,
        keep: false,
        signal,
      });
      unpack.stdin.end();
      if ((await unpack.ended).code !== 0)
        throw refusal("rejected", "{name} does not answer.", { name: COLAB });
      rmSync(madeOf(id), { recursive: true, force: true });
      renameSync(into, madeOf(id));
      writeFileSync(lastOf(id), JSON.stringify(state));
    } finally {
      rmSync(own, { recursive: true, force: true });
    }
  }

  const stateIn = (file: string): State | undefined => {
    try {
      return JSON.parse(readFileSync(file, "utf8")) as State;
    } catch {
      return undefined;
    }
  };
  async function stateOf(machine: string, signal: AbortSignal): Promise<State | undefined> {
    mkdirSync(keepDir, { recursive: true });
    const own = mkdtempSync(join(keepDir, "asking-"));
    try {
      const to = join(own, "state");
      return (await fetch(machine, `${ROOT}/state.json`, to, signal)) ? stateIn(to) : undefined;
    } finally {
      rmSync(own, { recursive: true, force: true });
    }
  }
  const stageIn = ({ stage, python }: State): StageRead => {
    const [, part, code] = /^(before|script)(?: (\d+))?$/.exec(stage.trim()) ?? [];
    return {
      ...(part === undefined ? {} : { part: part as "before" | "script" }),
      ...(code === undefined ? {} : { code: Number(code) }),
      ...(/^[\w.+-]+$/.test(python.trim()) ? { python: python.trim() } : {}),
    };
  };

  return {
    signIn: colabSignIn((signal, heard) => start(["sessions"], 600, signal, heard)),
    machine: {
      env,
      names: async (signal) => (await machines(signal)).map(({ name }) => name),
      make,
      end,
      // In this mode, which is the one of its own commands, it never makes a machine that is not there.
      bridge: (machine, key) =>
        [
          ...[
            "exec",
            quoted(options.program ?? find("colab") ?? "colab"),
            "--config",
            quoted(list),
          ],
          ...["ssh", "--proxy-mode", "--colab-internal-mode", "cmd"],
          ...["-s", machine, "-i", quoted(key)],
        ].join(" "),
      said: saidByColab,
    },
    mostSentBytes: MOST_SENT_BYTES,
    async look(_name, signal) {
      const { out } = await good(["version"], 30, signal);
      const version = /(\d+(?:\.\d+)+)/.exec(out)?.[1];
      if (version === undefined) throw noProgram(find("uv") !== undefined);
      await machines(signal);
      return { version, folder: ROOT, queues: [...MACHINES] };
    },
    makeFolder: async () => true,
    async ask(_name, ours, now, _measured, signal): Promise<PlaceAnswer> {
      const all = await machines(signal);
      const alive = new Map(all.map((machine) => [machine.name, machine]));
      const states = new Map<string, State>();
      const jobs: QueuedJob[] = [];
      const ended = new Map<string, Ended>();
      const numberOf = new Map<string, string>();
      const mine = new Set(ours.map(({ job }) => nameThere(job.id)));
      for (const { job } of ours) {
        const machine = nameThere(job.id);
        const there = alive.get(machine);
        const kept = stateIn(lastOf(job.id));
        const state = kept ?? (there === undefined ? undefined : await stateOf(machine, signal));
        if (state !== undefined) states.set(job.id, state);
        if (there !== undefined) numberOf.set(machine, machine);
        if (state?.ended !== undefined) {
          if (kept === undefined) await collect(job.id, machine, state, signal);
          if (there !== undefined) await end(machine, signal);
          const seconds = Math.round(state.ended - state.began);
          const code = state.code ?? 1;
          const why: Why | undefined =
            code === 0
              ? undefined
              : code === 124 || (code === 137 && seconds >= job.maxSeconds)
                ? "time"
                : code === 137
                  ? "memory"
                  : "script";
          ended.set(machine, {
            number: machine,
            ok: code === 0,
            ...(why === undefined ? {} : { why }),
            exitCode: code,
            seconds,
            endedAt: new Date(state.ended * 1000).toISOString(),
            ...(state.cpu === undefined ? {} : { cpuSeconds: state.cpu }),
            ...(state.peak === undefined ? {} : { peakRssKb: state.peak }),
          });
        } else if (there === undefined) {
          // Its machine is gone: the person ended it from here, or Google did.
          if (job.number !== undefined)
            ended.set(machine, {
              number: machine,
              ok: false,
              why: job.why === "cancelled" ? "cancelled" : "node",
              seconds: job.seconds ?? 0,
            });
        } else if (
          state === undefined &&
          job.state !== "sending" &&
          now.getTime() - Date.parse(job.at) > IDLE_AFTER_MS
        ) {
          await end(machine, signal);
          ended.set(machine, { number: machine, ok: false, why: "node", seconds: 0 });
        } else
          jobs.push({
            number: machine,
            name: machine,
            state: "running",
            queue: job.queue,
            seconds: state === undefined ? 0 : Math.round(state.now - state.began),
            maxSeconds: job.maxSeconds,
            node: there.hardware,
          });
      }
      for (const { name, place, hardware } of all)
        if (!mine.has(name))
          jobs.push({
            number: place,
            name: name === "?" ? place : name,
            state: "running",
            queue: hardware,
            seconds: 0,
          });
      return {
        queues: MACHINES,
        jobs,
        ended,
        numberOf,
        stage: (id) => {
          const state = states.get(id);
          return state === undefined ? {} : stageIn(state);
        },
        printed: (id) => {
          const { printed = "", dropped = [] } = states.get(id) ?? {};
          const large = dropped.length === 0 ? "" : `\nToo large to bring: ${dropped.join(", ")}`;
          return `${printed.replace(/\n$/, "")}${large}`;
        },
        files: (id): FileThere[] => {
          const { files = [], dropped = [] } = states.get(id) ?? {};
          return files.flatMap(([path, bytes, changed]) =>
            dropped.includes(path) ? [] : [{ path, bytes, changed }],
          );
        },
      };
    },
    async deliver(_name, { job, packs, own, file, args, runsIn }, signal): Promise<Delivered> {
      const machine = nameThere(job.id);
      const script = ".kq-job.sh";
      writeFileSync(
        join(own, script),
        `#!/bin/bash\n${runScript({
          before: job.before.replaceAll("\r", ""),
          file,
          args,
          runsIn,
          limit: job.maxSeconds,
        })}`,
      );
      const pack = join(own, "pack.tar");
      const packing = startProgram(
        "tar",
        [
          "-cf",
          pack,
          ...[{ from: own, files: [script] }, ...packs].flatMap(({ from, files }) => [
            "-C",
            from,
            ...files.map((one) => `./${one}`),
          ]),
        ],
        { env: { ...options.env, COPYFILE_DISABLE: "1" }, keep: false, signal },
      );
      packing.stdin.end();
      const packed = await packing.ended;
      if (packed.code !== 0) return { refused: lastWords(packed) || "?" };

      let made: RemoteAnswer;
      try {
        made = await make(machine, job.queue);
      } catch (error) {
        // With no answer the machine may have been made; with one of these two, it was not.
        const said = error instanceof MethodError ? error.said?.values?.said : undefined;
        if (said === undefined) throw error;
        return { refused: String(said) };
      }
      if (made.code !== 0) return { refused: saidByColab(made) || "?" };
      try {
        const bytes = statSync(pack).size;
        const pieces = Math.ceil(bytes / PIECE_BYTES);
        const whole = openSync(pack, "r");
        const piece = join(own, "piece");
        for (let n = 0; n < pieces; n += 1) {
          const held = Buffer.alloc(Math.min(PIECE_BYTES, bytes - n * PIECE_BYTES));
          readSync(whole, held, 0, held.length, n * PIECE_BYTES);
          writeFileSync(piece, held);
          const up = ["upload", "--session", machine, piece, `${ROOT}-in-${n}`];
          // A connection may fall once.
          if ((await run(up, 120, signal)).code !== 0) await good(up, 120, signal);
        }
        const code = join(own, "runner.py");
        writeFileSync(code, runner(pieces));
        await begin(machine, code, signal);
        return { number: machine };
      } catch (error) {
        // Nothing runs there, and it costs: it is given back.
        await end(machine, signal).catch(() => undefined);
        if (signal.aborted || !(error instanceof MethodError)) throw error;
        return { refused: String(error.said?.values?.said ?? error.message) };
      }
    },
    async stop(_name, job, number, _folder, signal) {
      if (number !== nameThere(job.id)) return false;
      return (await end(number, signal)).code === 0;
    },
    async bring(_name, { id }, _folder, paths, into) {
      for (const path of paths) {
        const from = join(madeOf(id), path);
        if (!existsSync(from)) continue;
        mkdirSync(dirname(join(into, path)), { recursive: true });
        copyFileSync(from, join(into, path));
      }
      return undefined;
    },
    forget(id) {
      rmSync(madeOf(id), { recursive: true, force: true });
      rmSync(lastOf(id), { force: true });
    },
  };

  /** Starts the job and leaves: the machine goes on with nobody connected. */
  async function begin(machine: string, code: string, signal: AbortSignal): Promise<void> {
    const leave = new AbortController();
    const there = start(
      ["exec", "--session", machine, "--file", code, "--timeout", "0"],
      180,
      AbortSignal.any([signal, leave.signal]),
    );
    there.stdin.end();
    let out = "";
    const begun = new Promise<true>((resolve) => {
      there.stdout.on("data", (chunk: Buffer) => {
        out += chunk.toString("utf8");
        if (out.includes("@@begun")) resolve(true);
      });
    });
    const answer = await Promise.race([begun, there.ended]);
    leave.abort();
    if (answer !== true && !answer.out.includes("@@begun"))
      throw refusal("rejected", "Colab says: {said}", { said: saidByColab(answer) || "?" });
  }
}
