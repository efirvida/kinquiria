/**
 * Other computers where a job of the project can run (ADR-0087): today, a cluster with Slurm reached by `ssh`. A job is
 * written down here before it is sent, with a name that no other has, so that it is found again and never sent twice. The
 * person has other jobs on the same account: they are read, to be shown, and nothing here can end or change one.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { copyFile, lstat, mkdir, readFile, rename, stat } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import type { ComputersPort } from "@kinquiria/harness";
import type { Computer, FarJob } from "./computers-methods.js";
import { InvalidParams, MethodError, refusal } from "./errors.js";
import type { JobCode } from "./jobs.js";
import type { Methods } from "./methods.js";
import type { RunFile } from "./notebook.js";
import { confineToProject } from "./project-path.js";
import { isHost, type RemoteAnswer, type RemoteShell } from "./remote-shell.js";
import type { StoredRun } from "./run-record.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";
import {
  askScript,
  endedOf,
  filesOf,
  folderScript,
  isNumber,
  jobScript,
  jobsOf,
  lookScript,
  nameThere,
  partsOf,
  type Queue,
  type QueuedJob,
  queuesOf,
  quoted,
  stageOf,
  stopScript,
} from "./slurm.js";

/** While something waits or runs, the queue is asked this often: a centre does not want more. */
const ASK_EVERY_MS = 60_000;
/** The agent is told how things are now: an answer older than this is asked again. */
const FRESH_MS = 5_000;
/** A job with no number that is not found this long after it was sent never got there. */
const LOST_AFTER_MS = 3 * 60_000;
/** A queue forgets a job a while before its accounts have it. */
const GONE_AFTER_MS = 10 * 60_000;
const MOST_SENT_BYTES = 2 * 1024 ** 3;
const ID = /^J-[0-9a-f]{8}$/;
const ACTIVE: readonly FarJob["state"][] = ["sending", "waiting", "running"];
const MARKED = /(^|\/)(__pycache__|\.ipynb_checkpoints)\/|^\.kq-/;

interface SentFile {
  readonly path: string;
  readonly bytes: number;
  readonly hash: string;
  /** The seconds of its last change here. */
  readonly changed: number;
}
interface Kept {
  readonly job: FarJob;
  readonly sent: readonly SentFile[];
  /** What was brought, by its path, as it was when it was brought. */
  readonly brought: Readonly<Record<string, string>>;
  readonly printed: string;
  /** The folder of the job there: the one of the computer may change later. */
  readonly folder: string;
  /** Since when neither the queue nor its accounts say anything of it. */
  readonly goneSince?: string;
}
interface Known {
  queues: readonly Queue[];
  jobs: readonly QueuedJob[];
  bytes?: number;
  answered?: Date;
  silent?: { since: string; said: string };
}

export interface ComputersOptions {
  readonly projectDir: string;
  readonly configDir: string;
  readonly shell: RemoteShell;
  readonly now: () => Date;
  /** Reads what a job will run, or refuses it. */
  readonly code: (path: string, cells: number | undefined) => Promise<JobCode>;
  /** The files it opened the last time it ran. */
  readonly files: (path: string) => Promise<readonly RunFile[]>;
  /** A new file that the agent suggested and that still waits, and what adds it to the project. */
  readonly waiting?: (
    path: string,
  ) => { readonly text: string; accept(): Promise<void> } | undefined;
  readonly changed: (path?: string) => void;
  readonly emit: (job: FarJob) => void;
  readonly askEveryMs?: number;
}

/** A job, without what only its card needs. */
const forAgent = ({ sent, files, ...job }: FarJob) => ({
  ...job,
  sent: sent.map(({ path }) => path),
  made: files.slice(0, 50).map(({ path }) => path),
});

/** What `ssh` said, without the greeting of the centre. */
const lastWords = ({ err, out }: RemoteAnswer): string => {
  const said = (err.trim() || out.trim()).split("\n").filter((line) => line.trim() !== "");
  return said.slice(-3).join(" ").slice(0, 400);
};

export function createComputers(options: ComputersOptions) {
  const { projectDir, shell, now } = options;
  const listFile = join(options.configDir, "computers.json");
  const folder = join(layoutPath(projectDir, "jobs"), "elsewhere");
  const known = new Map<string, Known>();
  const over = new AbortController();
  const waitingFor = (path: string) => options.waiting?.(path);

  // --- the computers

  const computers = (): Omit<Computer, "answered" | "silent">[] => {
    const read = readConfiguration(listFile) as { computers?: unknown };
    return Array.isArray(read.computers)
      ? (read.computers as Omit<Computer, "answered" | "silent">[]).filter(
          (one) => typeof one?.name === "string" && isHost(one.name),
        )
      : [];
  };
  const find = (name: string) => {
    const found = computers().find((one) => one.name === name);
    if (found === undefined)
      throw refusal("not_found", "The computer {name} is not in the list any more.", { name });
    return found;
  };
  const keep = (list: readonly Omit<Computer, "answered" | "silent">[]) =>
    writeConfiguration(listFile, { computers: list });
  const knownOf = (name: string): Known => {
    const found = known.get(name) ?? { queues: [], jobs: [] };
    known.set(name, found);
    return found;
  };

  /** One thing at a time on each computer: a centre counts the connections. */
  const turns = new Map<string, Promise<unknown>>();
  function inTurn<T>(name: string, work: () => Promise<T>): Promise<T> {
    const mine = (turns.get(name) ?? Promise.resolve()).then(work, work);
    turns.set(
      name,
      mine.catch(() => undefined),
    );
    return mine;
  }

  /** Runs a text there and answers its parts, or says what `ssh` said. */
  async function answerOf(name: string, script: string): Promise<Map<string, string[]>> {
    let answer: RemoteAnswer;
    try {
      answer = await shell.run(name, script, over.signal);
    } catch (error) {
      if (over.signal.aborted) throw error;
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        throw refusal("rejected", "This computer has no ssh. Install OpenSSH and try again.");
      throw refusal("rejected", "{name} does not answer.", { name });
    }
    const parts = partsOf(answer.out);
    if (parts === undefined || answer.code === 255) {
      const said = lastWords(answer);
      throw said === ""
        ? refusal("rejected", "{name} does not answer.", { name })
        : refusal("rejected", "ssh says: {said}", { said });
    }
    return parts;
  }

  const folderOf = (text: string): string => {
    const at = text.trim().replace(/\/+$/, "");
    if (!/^\/[^\0\n\r]+$/.test(at) || at.split("/").includes(".."))
      throw refusal("rejected", "Write the whole path of the folder, from the root: /…");
    return at;
  };
  async function makeFolder(name: string, at: string): Promise<void> {
    const parts = await inTurn(name, () => answerOf(name, folderScript(at)));
    if (parts.get("folder")?.[0] !== "yes")
      throw refusal("rejected", "{name} does not let you write in {folder}.", { name, folder: at });
  }

  // --- the jobs that were sent

  const fileOf = (id: string) => join(folder, `${id}.json`);
  const memory = new Map<string, Kept>();
  function load(id: string): Kept | undefined {
    if (!ID.test(id)) return undefined;
    const held = memory.get(id);
    if (held !== undefined) return held;
    try {
      const kept = JSON.parse(readFileSync(fileOf(id), "utf8")) as Kept;
      if (kept.job.id !== id || !Array.isArray(kept.sent)) return undefined;
      memory.set(id, kept);
      return kept;
    } catch {
      return undefined;
    }
  }
  function store(kept: Kept): void {
    memory.set(kept.job.id, kept);
    writeWhole(fileOf(kept.job.id), jsonText(kept));
  }
  const all = (): Kept[] => {
    let names: string[] = [];
    try {
      names = readdirSync(folder);
    } catch {
      return [];
    }
    return names
      .flatMap((name) => (name.endsWith(".json") ? (load(name.slice(0, -5)) ?? []) : []))
      .sort((a, b) => b.job.at.localeCompare(a.job.at));
  };
  const job = (id: string): Kept => {
    const found = load(id);
    if (found === undefined) throw refusal("not_found", "no such job");
    return found;
  };
  const activeIn = (name: string) =>
    all().filter((kept) => kept.job.computer === name && ACTIVE.includes(kept.job.state));

  /** What is new or changed in its folder there. */
  function madeOf(kept: Kept, there: ReturnType<typeof filesOf>): FarJob["files"] {
    const sent = new Map(kept.sent.map((file) => [file.path, file]));
    return there.flatMap(({ path, bytes, changed }) => {
      const was = sent.get(path);
      const same = was !== undefined && was.bytes === bytes && Math.abs(was.changed - changed) < 2;
      return same || MARKED.test(path) ? [] : [{ path, bytes }];
    });
  }

  /** What the answer says of one of ours. */
  function told(kept: Kept, parts: Map<string, string[]>, queued: readonly QueuedJob[]): Kept {
    const { job: was } = kept;
    const { byNumber, numberOf } = endedOf(parts);
    const called = nameThere(was.id);
    const number =
      was.number ??
      queued.find(({ name }) => name === called)?.number ??
      numberOf.get(called) ??
      undefined;
    const at = now();
    if (number === undefined)
      return at.getTime() - Date.parse(was.at) < LOST_AFTER_MS
        ? kept
        : { ...kept, job: { ...was, state: "unsent", why: "lost" } };
    const stage = stageOf(parts.get(`stage ${was.id}`));
    const printed = (parts.get(`printed ${was.id}`) ?? []).join("\n").replace(/\n$/, "");
    const files = madeOf(kept, filesOf(parts.get(`files ${was.id}`)));
    const { reason: _reason, ...rest } = was;
    const { goneSince: _gone, ...still } = kept;
    const base = {
      ...rest,
      number,
      files,
      ...(stage.python === undefined ? {} : { python: stage.python }),
    };
    // A number is used again: what has another name is not ours.
    const live = queued.find((one) => one.number === number && one.name === called);
    if (live !== undefined)
      return {
        ...still,
        printed,
        job: {
          ...base,
          state: live.state,
          seconds: live.seconds,
          ...(live.state === "waiting" ? { waited: live.seconds } : {}),
          ...(live.reason === undefined || live.reason === "None" ? {} : { reason: live.reason }),
          ...(live.node === undefined ? {} : { node: live.node }),
        },
      };
    const ended = byNumber.get(number);
    if (ended === undefined && stage.part !== "script" && stage.code === undefined) {
      const since = kept.goneSince ?? at.toISOString();
      if (at.getTime() - Date.parse(since) < GONE_AFTER_MS)
        return { ...still, goneSince: since, printed, job: { ...base, state: was.state } };
      return { ...still, printed, job: { ...base, state: "failed", why: "lost" } };
    }
    if (ended === undefined && stage.code === undefined) {
      // It left the queue in the middle of the script, and there are no accounts to say why.
      const since = kept.goneSince ?? at.toISOString();
      if (at.getTime() - Date.parse(since) < GONE_AFTER_MS)
        return { ...still, goneSince: since, printed, job: { ...base, state: was.state } };
      return { ...still, printed, job: { ...base, state: "failed", why: "lost" } };
    }
    const failedBefore = stage.part === "before" && (stage.code ?? 0) !== 0;
    const ok = ended?.ok ?? stage.code === 0;
    const why = failedBefore ? "before" : (ended?.why ?? "script");
    const stopped = !ok && why === "cancelled" && was.why === "cancelled";
    const { why: _why, ...plain } = base;
    return {
      ...still,
      printed,
      job: {
        ...plain,
        state: ok ? "finished" : stopped ? "stopped" : "failed",
        ...(ok || stopped ? {} : { why }),
        seconds: ended?.seconds ?? was.seconds ?? 0,
        endedAt: ended?.endedAt ?? at.toISOString(),
        ...(stage.code !== undefined && !ok
          ? { exitCode: stage.code }
          : ended?.exitCode !== undefined && !ok
            ? { exitCode: ended.exitCode }
            : {}),
        ...(ended?.node === undefined ? {} : { node: ended.node }),
        ...(ended?.peakRssKb === undefined ? {} : { peakRssKb: ended.peakRssKb }),
        ...(ended?.cpuSeconds === undefined ? {} : { cpuSeconds: ended.cpuSeconds }),
      },
    };
  }

  /** The run of a script goes in the project's record as one that ran here does. */
  async function record({ job: done, sent, brought: _ }: Kept): Promise<void> {
    if (done.cells !== undefined) return;
    const read: RunFile[] = sent
      .filter(({ path }) => path !== done.path)
      .map(({ path, bytes }) => ({ path, role: "read", bytes }));
    const wrote: RunFile[] = done.files.map(({ path, bytes }) => ({
      path,
      role: "written",
      bytes,
    }));
    const entries = [...read, ...wrote];
    const stored: StoredRun = {
      wallSeconds: done.seconds ?? 0,
      cpuSeconds: done.cpuSeconds ?? 0,
      peakRssKb: done.peakRssKb ?? 0,
      files: {
        via: "sent-and-found",
        entries: entries.slice(0, 100),
        ...(entries.length > 100 ? { dropped: entries.length - 100 } : {}),
      },
      ...(done.python === undefined ? {} : { python: done.python }),
      computer: {
        name: done.computer,
        ...(done.number === undefined ? {} : { number: done.number }),
        ...(done.node === undefined ? {} : { node: done.node }),
        ...(done.before.trim() === "" ? {} : { before: done.before }),
      },
    };
    const code = await options.code(done.path, undefined);
    await code.record?.({
      at: done.at,
      name: done.name,
      status: done.state === "finished" ? "ok" : done.state === "stopped" ? "cancelled" : "error",
      stored,
      source: sent.find(({ path }) => path === done.path)?.hash,
    });
  }

  function say(before: Kept, after: Kept): void {
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    store(after);
    options.changed(after.job.path);
    if (before.job.state === after.job.state) return;
    options.emit(after.job);
    if (["finished", "failed", "stopped"].includes(after.job.state))
      void record(after).catch(() => undefined);
  }

  const asking = new Set<string>();
  /** When each was last asked, whether it answered or not. */
  const asked = new Map<string, number>();
  /** Asks a computer everything at once. What it says of a silence is kept, and not thrown. */
  const ask = (name: string, measured = false): Promise<void> =>
    inTurn(name, async () => {
      const state = knownOf(name);
      asking.add(name);
      try {
        const ours = activeIn(name);
        const parts = await answerOf(
          name,
          askScript(
            ours.map(({ job: { id, number }, folder: at }) => ({
              id,
              folder: at,
              ...(number === undefined ? {} : { number }),
            })),
            true,
            measured ? find(name).folder : undefined,
          ),
        );
        if (!parts.has("ended")) throw refusal("rejected", "{name} does not answer.", { name });
        state.jobs = jobsOf(parts, now());
        state.queues = queuesOf(parts);
        const kilobytes = Number(parts.get("used")?.[0]);
        if (kilobytes > 0) state.bytes = kilobytes * 1024;
        state.answered = now();
        delete state.silent;
        // One may have been stopped or forgotten while it was asked.
        for (const { job: one } of ours) {
          const kept = load(one.id);
          if (kept !== undefined && ACTIVE.includes(kept.job.state))
            say(kept, told(kept, parts, state.jobs));
        }
      } catch (error) {
        if (over.signal.aborted) return;
        state.silent = {
          since: state.silent?.since ?? (state.answered ?? now()).toISOString(),
          said: error instanceof MethodError ? String(error.said?.values?.said ?? "") : "",
        };
      } finally {
        asking.delete(name);
      }
      options.changed();
      plan();
    });

  let timer: NodeJS.Timeout | undefined;
  /** The next question, while there is something to ask about. */
  function plan(): void {
    clearTimeout(timer);
    if (over.signal.aborted) return;
    const names = computers()
      .map(({ name }) => name)
      .filter((name) => activeIn(name).length > 0);
    if (names.length === 0) return;
    timer = setTimeout(() => {
      for (const name of names) void ask(name);
    }, options.askEveryMs ?? ASK_EVERY_MS);
    timer.unref();
  }

  function about(name: string): Methods["computers.read"]["result"] {
    const one = find(name);
    const state = knownOf(name);
    const mine = all().filter((kept) => kept.job.computer === name);
    const numbers = new Set(mine.map(({ job: { number } }) => number));
    const names = new Set(mine.map(({ job: { id } }) => nameThere(id)));
    return {
      computer: {
        ...one,
        ...(state.bytes === undefined ? {} : { bytes: state.bytes }),
        ...(state.answered === undefined ? {} : { answered: state.answered.toISOString() }),
        ...(state.silent === undefined ? {} : { silent: state.silent }),
      },
      asking: asking.has(name),
      jobs: mine.map((kept) => kept.job),
      others: state.jobs
        .filter((queued) => !(numbers.has(queued.number) && names.has(queued.name)))
        .map(({ name: called, number, state: is, queue, seconds, maxSeconds }) => ({
          name: called,
          number,
          state: is,
          queue,
          seconds,
          ...(maxSeconds === undefined ? {} : { maxSeconds }),
        })),
      queues: state.queues.map((queue) => {
        const here = state.jobs.filter((queued) => queued.queue.split(",").includes(queue.name));
        return {
          ...queue,
          running: here.filter((queued) => queued.state === "running").length,
          inAll: here.length,
        };
      }),
    };
  }

  // --- sending one

  const inputs = async (
    path: string,
    more: readonly string[] = [],
  ): Promise<{ path: string; bytes: number }[]> => {
    const read = (await options.files(path)).filter(({ role }) => role === "read");
    const names = new Set([path, ...read.map((file) => file.path), ...more]);
    const found = await Promise.all(
      [...names].map(async (name) => {
        try {
          const { target, rel } = confineToProject(projectDir, name, "read");
          const { size } = await stat(target);
          return (await lstat(target)).isFile() ? [{ path: rel, bytes: size }] : [];
        } catch {
          return []; // It is not there any more, or it is the application's own.
        }
      }),
    );
    return found.flat();
  };

  /** What runs: the script itself, or the cells of a notebook as one text. */
  function textOf(path: string, code: JobCode): string | undefined {
    if (extname(path).toLowerCase() === ".py") return undefined;
    if (code.kernel?.language !== undefined && !/^python$/i.test(code.kernel.language))
      throw refusal("rejected", "Only Python can be sent to another computer for now.");
    return code.parts
      .map(({ source, cell }) => {
        const number = (cell?.index ?? 0) + 1;
        if (/^\s*[%!]|^\s*\S.*\?\s*$/m.test(source))
          throw refusal(
            "rejected",
            "Cell {number} has a command of the notebook (% or !), which does not run there.",
            { number },
          );
        return `# Cell ${number}\n${source}\n`;
      })
      .join("\n");
  }

  /** What would be sent, as the files are now, or why it cannot be. */
  function allowed(
    params: Omit<Methods["computers.send"]["params"], "name" | "before" | "files">,
  ): ReturnType<typeof find> {
    const computer = find(params.computer);
    const queue = knownOf(computer.name).queues.find(({ name }) => name === params.queue);
    if (!/^[\w.-]+$/.test(params.queue)) throw new InvalidParams("params.queue: not a queue");
    for (const [what, value, least] of [
      ["maxSeconds", params.maxSeconds, 60],
      ["cores", params.cores, 1],
      ["memoryGb", params.memoryGb, 1],
      ["gpus", params.gpus, 0],
    ] as const)
      if (value < least) throw new InvalidParams(`params.${what}: at least ${least}`);
    if (queue?.maxSeconds !== undefined && params.maxSeconds > queue.maxSeconds)
      throw refusal("rejected", "A job in {queue} cannot take that long.", { queue: queue.name });
    return computer;
  }
  async function filesToSend(names: readonly string[]): Promise<SentFile[]> {
    let bytes = 0;
    return Promise.all(
      [...new Set(names)].map(async (name): Promise<SentFile> => {
        const { target, rel } = confineToProject(projectDir, name, "read");
        const info = await stat(target).catch(() => undefined);
        if (info?.isFile() !== true)
          throw refusal("not_found", "The file {path} is not there any more.", { path: name });
        bytes += info.size;
        if (bytes > MOST_SENT_BYTES)
          throw refusal("rejected", "More than 2 GB cannot be sent. Copy large data there first.");
        const hash = contentHash(await readFile(target));
        return { path: rel, bytes: info.size, hash, changed: Math.floor(info.mtimeMs / 1000) };
      }),
    );
  }
  async function prepare(params: Methods["computers.send"]["params"]) {
    const computer = allowed(params);
    const code = await options.code(params.path, params.cells);
    const main = confineToProject(projectDir, params.path, "files").rel;
    const text = textOf(main, code);
    return { computer, code, main, text, sent: await filesToSend([main, ...params.files]) };
  }

  async function send(
    params: Methods["computers.send"]["params"],
  ): Promise<Methods["computers.send"]["result"]> {
    const { computer, code, main, text, sent } = await prepare(params);
    const id = `J-${randomUUID().slice(0, 8)}`;
    const at = `${computer.folder}/${id}`;
    const script = code.parts[0]?.script;
    const kept: Kept = {
      job: {
        id,
        computer: computer.name,
        path: main,
        name: params.name.trim().slice(0, 120) || basename(main),
        state: "sending",
        at: now().toISOString(),
        queue: params.queue,
        maxSeconds: params.maxSeconds,
        cores: params.cores,
        memoryGb: params.memoryGb,
        gpus: params.gpus,
        before: params.before,
        sent: sent.map(({ path, bytes: size }) => ({ path, bytes: size })),
        files: [],
        brought: [],
        ...(params.cells === undefined ? {} : { cells: params.cells }),
      },
      sent,
      brought: {},
      printed: "",
      folder: at,
    };
    // Written down first: if the connection falls, it is looked for by its name.
    store(kept);
    options.changed(main);
    options.emit(kept.job);
    void inTurn(computer.name, () => deliver(kept, text, script?.args ?? [], script?.folder ?? ""))
      .catch(() => undefined)
      .then(() => ask(computer.name));
    return { id };
  }

  async function deliver(
    kept: Kept,
    text: string | undefined,
    args: readonly string[],
    runsIn: string,
  ): Promise<void> {
    const { id, computer } = kept.job;
    mkdirSync(folder, { recursive: true });
    const own = mkdtempSync(join(folder, "sending-"));
    try {
      const job = `.kq-${id}.sh`;
      const cells = `.kq-${id}.py`;
      const files = [job];
      if (text !== undefined) {
        writeFileSync(join(own, cells), text);
        files.push(cells);
      }
      writeFileSync(
        join(own, job),
        jobScript({
          id,
          folder: kept.folder,
          queue: kept.job.queue,
          maxSeconds: kept.job.maxSeconds,
          cores: kept.job.cores,
          memoryGb: kept.job.memoryGb,
          gpus: kept.job.gpus,
          before: kept.job.before.replaceAll("\r", ""),
          file: text === undefined ? kept.job.path : cells,
          args,
          runsIn:
            text === undefined
              ? runsIn
              : dirname(kept.job.path) === "."
                ? ""
                : dirname(kept.job.path),
        }),
      );
      const there = quoted(kept.folder);
      const answer = await shell.send(
        computer,
        [
          { from: own, files },
          { from: projectDir, files: kept.sent.map(({ path }) => path) },
        ],
        `mkdir -p ${there}/work && tar -xf - -C ${there}/work && cd ${there} && mv work/${job} job.sh && echo && echo @@sent && sbatch --parsable job.sh`,
        over.signal,
      );
      const lines = answer.out.split("\n");
      const number = lines[lines.lastIndexOf("@@sent") + 1]?.split(";")[0]?.trim() ?? "";
      const now_ = load(id);
      if (now_ === undefined) return;
      if (lines.includes("@@sent") && isNumber(number))
        say(now_, { ...now_, job: { ...now_.job, state: "waiting", number, seconds: 0 } });
      // With no answer at all it may be there: the next question looks for its name.
      else if (answer.code !== 255 && answer.code !== null)
        say(now_, {
          ...now_,
          job: {
            ...now_.job,
            state: "unsent",
            why: "refused",
            said: lastWords(answer).replace(/sbatch: error: /g, "") || "?",
          },
        });
    } finally {
      rmSync(own, { recursive: true, force: true });
    }
  }

  // --- what it made

  async function hereOf(kept: Kept, path: string): Promise<"none" | "same" | "changed"> {
    const { target } = confineToProject(projectDir, path, "files");
    const bytes = await readFile(target).catch(() => undefined);
    if (bytes === undefined) return "none";
    const hash = contentHash(bytes);
    const known_ = [kept.brought[path], kept.sent.find((file) => file.path === path)?.hash];
    return known_.includes(hash) ? "same" : "changed";
  }

  async function bring(
    id: string,
    paths: readonly string[],
  ): Promise<Methods["computers.bring"]["result"]> {
    const { job: done, folder: at } = job(id);
    const wanted = [...new Set(paths)].filter((path) =>
      done.files.some((one) => one.path === path),
    );
    if (wanted.length === 0) return { brought: [] };
    // Refused before anything is copied: a path of there cannot leave the project here.
    const targets = new Map(
      wanted.map((path) => [path, confineToProject(projectDir, path, "files").target]),
    );
    mkdirSync(folder, { recursive: true });
    const own = mkdtempSync(join(folder, "bringing-"));
    try {
      const answer = await inTurn(done.computer, () =>
        shell.bring(
          done.computer,
          `cd ${quoted(at)}/work && tar -cf - -- ${wanted.map((path) => quoted(`./${path}`)).join(" ")}`,
          own,
          over.signal,
        ),
      );
      if (answer.code !== 0)
        throw refusal("rejected", "The files could not be brought: {said}", {
          said: lastWords(answer) || "?",
        });
      const hashes: Record<string, string> = {};
      for (const [path, target] of targets) {
        const from = join(own, path);
        if (!(await lstat(from)).isFile()) continue;
        hashes[path] = contentHash(await readFile(from));
        await mkdir(dirname(target), { recursive: true });
        // A copy beside it, then its name: who has it open never sees half of it.
        const half = `${target}.${id}.part`;
        await copyFile(from, half);
        await rename(half, target);
      }
      const kept = job(id);
      const brought = { ...kept.brought, ...hashes };
      store({ ...kept, brought, job: { ...kept.job, brought: Object.keys(brought) } });
      options.changed(kept.job.path);
      return { brought: Object.keys(hashes) };
    } finally {
      rmSync(own, { recursive: true, force: true });
    }
  }

  /** For the agent. The person's other jobs are only counted: what they are is not its business. */
  const fresh = async (name: string): Promise<void> => {
    const { answered } = knownOf(name);
    if (answered === undefined || now().getTime() - answered.getTime() > FRESH_MS) await ask(name);
  };
  const port: ComputersPort = {
    async read(signal) {
      const names = computers().map(({ name }) => name);
      await Promise.all(names.map(fresh));
      signal?.throwIfAborted();
      return {
        computers: names.map((name) => {
          const { computer, queues, jobs, others } = about(name);
          return {
            name,
            before: computer.before,
            ...(computer.answered === undefined ? {} : { answered: computer.answered }),
            ...(computer.silent === undefined
              ? {}
              : { silent: computer.silent.said || "it does not answer" }),
            queues,
            jobs: jobs.slice(0, 20).map(forAgent),
            otherJobsOfThePerson: others.length,
          };
        }),
      };
    },
    async job(id) {
      const found = load(id);
      if (found === undefined) return undefined;
      const { computer, state } = found.job;
      if (ACTIVE.includes(state) && computers().some(({ name }) => name === computer))
        await fresh(computer);
      const kept = load(id);
      return kept === undefined ? undefined : { job: forAgent(kept.job), printed: kept.printed };
    },
    async plan({ files, before, ...request }) {
      const computer = find(request.computer);
      if (knownOf(computer.name).queues.length === 0) await ask(computer.name);
      const { queues } = knownOf(computer.name);
      if (queues.length > 0 && !queues.some(({ name }) => name === request.queue))
        throw refusal("rejected", "{name} has no queue {queue}.", {
          name: computer.name,
          queue: request.queue,
        });
      const lines = before ?? computer.before;
      const waiting = extname(request.path).toLowerCase() === ".py" && waitingFor(request.path);
      if (waiting) {
        allowed(request);
        const others = await filesToSend(files);
        return {
          ...request,
          before: lines,
          files: [
            { path: request.path, bytes: Buffer.byteLength(waiting.text) },
            ...others.map(({ path, bytes }) => ({ path, bytes })),
          ],
          code: waiting.text,
          version: contentHash(JSON.stringify([waiting.text, others])),
          fresh: true,
        };
      }
      const { code, main, text, sent } = await prepare({
        ...request,
        name: basename(request.path),
        before: lines,
        files: (await inputs(request.path, files)).map(({ path }) => path).concat(files),
      });
      return {
        ...request,
        path: main,
        before: lines,
        files: sent.map(({ path, bytes }) => ({ path, bytes })),
        code: text ?? code.parts.map(({ source }) => source).join("\n"),
        version: contentHash(JSON.stringify(sent)),
      };
    },
    async send({ version: _, code: _code, fresh = false, files, ...plan }) {
      if (fresh) await waitingFor(plan.path)?.accept();
      return send({
        ...plan,
        name: basename(plan.path, extname(plan.path)),
        files: files.map(({ path }) => path),
      });
    },
  };

  return {
    /** Nothing while there is no computer: the agent does not hear of it until then. */
    port: (): ComputersPort | undefined => (computers().length === 0 ? undefined : port),
    list: (): Methods["computers.list"]["result"] => ({
      computers: computers().map(({ name }) => {
        const { computer, jobs } = about(name);
        const count = (state: FarJob["state"]) => jobs.filter((one) => one.state === state).length;
        return {
          computer,
          running: count("running"),
          waiting: count("waiting") + count("sending"),
        };
      }),
    }),
    async look(name: string): Promise<Methods["computers.look"]["result"]> {
      if (!isHost(name))
        throw refusal("rejected", "Write only what goes after ssh: a name, or user@computer.");
      const parts = await inTurn(name, () => answerOf(name, lookScript));
      const version = /^slurm\S*\s+(\d+(?:\.\d+)*)/.exec(parts.get("version")?.[0] ?? "")?.[1];
      if (version === undefined)
        throw refusal("rejected", "{name} answers, and it has no Slurm.", { name });
      const queues = queuesOf(parts);
      knownOf(name).queues = queues;
      return { version, folder: parts.get("folder")?.[0]?.trim() ?? "", queues: queues.length };
    },
    async add({
      name,
      folder: at,
      before,
    }: Methods["computers.add"]["params"]): Promise<Record<string, never>> {
      const place = folderOf(at);
      const { version } = await this.look(name);
      await makeFolder(name, place);
      keep([
        ...computers().filter((one) => one.name !== name),
        { name, folder: place, before, version },
      ]);
      void ask(name);
      return {};
    },
    async change({
      name,
      folder: at,
      before,
    }: Methods["computers.change"]["params"]): Promise<Record<string, never>> {
      const was = find(name);
      const place = folderOf(at);
      if (place !== was.folder) await makeFolder(name, place);
      keep(computers().map((one) => (one.name === name ? { ...one, folder: place, before } : one)));
      options.changed();
      return {};
    },
    remove(name: string): Record<string, never> {
      keep(computers().filter((one) => one.name !== name));
      known.delete(name);
      options.changed();
      plan();
      return {};
    },
    read(name: string): Methods["computers.read"]["result"] {
      const { answered } = knownOf(name);
      const old = Math.max(answered?.getTime() ?? 0, asked.get(name) ?? 0);
      if (!asking.has(name) && now().getTime() - old > (options.askEveryMs ?? ASK_EVERY_MS)) {
        find(name);
        asked.set(name, now().getTime());
        asking.add(name);
        void ask(name, true);
      }
      return about(name);
    },
    async ask(name: string): Promise<Methods["computers.ask"]["result"]> {
      find(name);
      asked.set(name, now().getTime());
      await ask(name, true);
      return about(name);
    },
    inputs: async ({
      path,
      more,
    }: Methods["computers.inputs"]["params"]): Promise<Methods["computers.inputs"]["result"]> => ({
      files: await inputs(path, more),
    }),
    send,
    jobs: (path: string): Methods["computers.jobs"]["result"] => ({
      jobs: all().flatMap(({ job: one }) => (one.path === path ? [one] : [])),
    }),
    job(id: string): Methods["computers.job"]["result"] {
      const { job: one, printed } = job(id);
      return { job: one, printed };
    },
    async stop(id: string): Promise<Record<string, never>> {
      const { job: one } = job(id);
      if (!ACTIVE.includes(one.state)) return {};
      const { number, computer } = one;
      if (number === undefined)
        throw refusal("rejected", "It is being sent. Stop it when it is in the queue.");
      const parts = await inTurn(computer, () => answerOf(computer, stopScript(id, number)));
      if (parts.get("stop")?.[0] === "stopped") {
        const kept = job(id);
        if (ACTIVE.includes(kept.job.state))
          store({ ...kept, job: { ...kept.job, why: "cancelled" } });
      }
      // The queue says how it ended.
      await ask(computer);
      return {};
    },
    forget(id: string): Record<string, never> {
      const { job: one } = job(id);
      if (ACTIVE.includes(one.state) && computers().some(({ name }) => name === one.computer))
        throw refusal("rejected", "The job is running. Stop it first.");
      memory.delete(id);
      rmSync(fileOf(id), { force: true });
      options.changed(one.path);
      return {};
    },
    async files(id: string): Promise<Methods["computers.files"]["result"]> {
      const kept = job(id);
      return {
        files: await Promise.all(
          kept.job.files.map(async (file) => ({ ...file, here: await hereOf(kept, file.path) })),
        ),
      };
    },
    bring: ({ id, paths }: Methods["computers.bring"]["params"]) => bring(id, paths),
    /** What waits or runs there. */
    active: (): FarJob[] =>
      all().flatMap(({ job: one }) => (ACTIVE.includes(one.state) ? [one] : [])),
    /** Goes on asking about what was sent another day. */
    resume(): void {
      for (const { name } of computers()) if (activeIn(name).length > 0) void ask(name);
    },
    /** What was sent goes on there. */
    close(): void {
      clearTimeout(timer);
      over.abort();
    },
  };
}
