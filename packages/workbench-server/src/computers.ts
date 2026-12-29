/**
 * Other computers where a job of the project can run (ADR-0087): a cluster with Slurm, a computer
 * by SSH with no queue, or Google Colab. A job is
 * written down here before it is sent, with a name that no other has, so that it is found again and never sent twice. The
 * person has other jobs on the same account: they are read, to be shown, and one of them is ended or changed only when the person
 * asks it of that one (`manage`), never by the application or the agent.
 */
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { copyFile, lstat, mkdir, readFile, rename, stat } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import type { ComputersPort } from "@kinquiria/harness";
import type { Computer, FarJob, RemoteSettings } from "./computers-methods.js";
import type { EnvironmentPacks } from "./environment-pack.js";
import { InvalidParams, MethodError, refusal } from "./errors.js";
import type { FarPlace, PlaceAnswer } from "./far-place.js";
import {
  environmentsIn,
  type FileThere,
  nameThere,
  type Queue,
  type QueuedJob,
  type Space,
} from "./far-script.js";
import type { JobCode } from "./jobs.js";
import type { Methods } from "./methods.js";
import type { RunFile } from "./notebook.js";
import type { PlaceFiles } from "./places/place-files.js";
import type { PlaceMachine } from "./places/place-machine.js";
import type { PastJob, PlaceQueue } from "./places/place-queue.js";
import type { PlaceRuns } from "./places/place-runs.js";
import { confineToProject } from "./project-path.js";
import type { StoredRun } from "./run-record.js";
import { kindOfOld, type Services } from "./services/registry.js";
import type { Backend, RemoteService } from "./services/service.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

/** While something waits or runs, the queue is asked this often: a centre does not want more. */
const ASK_EVERY_MS = 60_000;
/** The agent is told how things are now: an answer older than this is asked again. */
const FRESH_MS = 5_000;
/** A job with no number that is not found this long after it was sent never got there. */
const LOST_AFTER_MS = 3 * 60_000;
/** A queue forgets a job a while before its accounts have it. */
const GONE_AFTER_MS = 10 * 60_000;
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
  environmentBytes?: number;
  space?: Space;
  /** Of the account, those that ended lately. */
  past?: readonly PastJob[];
  answered?: Date;
  silent?: { since: string; said: string; signIn?: boolean };
}

export interface ComputersOptions {
  readonly projectDir: string;
  readonly configDir: string;
  readonly services: Services;
  readonly now: () => Date;
  /** Reads what a job will run, or refuses it. */
  readonly code: (path: string, cells: number | undefined) => Promise<JobCode>;
  /** The files it opened the last time it ran. */
  readonly files: (path: string) => Promise<readonly RunFile[]>;
  /** The environment of the project, packed for another computer. */
  readonly packs?: EnvironmentPacks;
  /** Whether the settings say that no job of this project leaves this computer. */
  readonly stays?: () => boolean;
  /** A new file that the agent suggested and that still waits, and what adds it to the project. */
  readonly waiting?: (
    path: string,
  ) => { readonly text: string; accept(): Promise<void> } | undefined;
  readonly changed: (path?: string) => void;
  readonly emit: (job: FarJob) => void;
  readonly askEveryMs?: number;
}

/** A job, without what only its card needs. */
const forAgent = ({ sent, files, traits: _, ...job }: FarJob) => ({
  ...job,
  sent: sent.map(({ path }) => path),
  made: files.slice(0, 50).map(({ path }) => path),
});

export function createComputers(options: ComputersOptions) {
  const { projectDir, services, now } = options;
  const listFile = join(options.configDir, "computers.json");
  const folder = join(layoutPath(projectDir, "jobs"), "elsewhere");
  const known = new Map<string, Known>();
  const over = new AbortController();
  const stays = (): boolean => options.stays?.() ?? false;
  const waitingFor = (path: string) => options.waiting?.(path);

  /** The jobs that are on their way from this process: that nobody there knows them says nothing yet. */
  const leaving = new Set<string>();

  // --- the computers

  /** What is kept of each one. */
  interface Listed {
    readonly kind: string;
    readonly name: string;
    readonly folder: string;
    readonly before: string;
    readonly version: string;
    readonly settings: RemoteSettings;
  }
  type Written = Omit<Listed, "kind" | "settings"> & {
    readonly kind?: string;
    readonly settings?: RemoteSettings;
    /** Of before there were services: only those by SSH had it. */
    readonly connection?: Readonly<Record<string, string | number>>;
  };
  const inFile = (): Written[] => {
    const read = readConfiguration(listFile) as { computers?: unknown };
    return Array.isArray(read.computers)
      ? (read.computers as Written[]).filter(({ name }) => typeof name === "string")
      : [];
  };
  const known_ = ({ kind = "slurm" }: Written) => services.of(kind);
  const computers = (): Listed[] =>
    inFile().flatMap((one) => {
      const { kind = "slurm", connection, settings, ...rest } = one;
      const service = known_(one)?.service;
      if (service === undefined) return [];
      const said =
        settings ??
        (connection === undefined
          ? service.settingsOf?.(one.name)
          : Object.fromEntries(Object.entries(connection).map(([id, is]) => [id, String(is)])));
      return [{ ...rest, kind, settings: said ?? {} }];
    });
  /** How each one is reached now. */
  const reachedBy = new Map<string, { service: RemoteService; settings: RemoteSettings }>();
  const put = (
    name: string,
    how: { service: RemoteService; settings: RemoteSettings } | undefined,
  ) => {
    (how ?? reachedBy.get(name))?.service.use?.(name, how?.settings);
    if (how === undefined) reachedBy.delete(name);
    else reachedBy.set(name, how);
  };
  for (const { name, kind, settings } of computers()) {
    const service = services.of(kind)?.service;
    if (service !== undefined) put(name, { service, settings });
  }
  const serviceOf = (id: string): RemoteService => {
    const found = services.all.find(({ offer }) => offer.id === id);
    if (found === undefined) throw new InvalidParams("params.service: not a service");
    return found;
  };
  const isNew = (name: string, { offer }: RemoteService): void => {
    if (offer.only === name) return;
    if (
      services.all.some((one) => one.offer.only === name) ||
      inFile().some((one) => one.name === name)
    )
      throw refusal("rejected", "There is already a computer called {name}.", { name });
  };
  /** Does something with a computer reached in this way, that stays only if it goes well. */
  const reached = async <T>(
    name: string,
    service: RemoteService,
    written: RemoteSettings | undefined,
    work: () => Promise<T>,
  ): Promise<T> => {
    const before = reachedBy.get(name);
    const said = written ?? service.settingsOf?.(name) ?? {};
    const settings = service.check(service.spread?.(said) ?? said);
    put(name, { service, settings });
    try {
      return await work();
    } catch (error) {
      put(name, before);
      throw service.explain?.(error, settings) ?? error;
    }
  };
  const backendOf = (kind: string): Backend => {
    const found = services.of(kind)?.backend;
    if (found === undefined)
      throw refusal("rejected", "What this computer was reached with is not here any more.");
    return found;
  };
  /** Of one that is in the list. */
  const queueOf = (name: string): PlaceQueue => {
    const { queue } = backendOf(find(name).kind);
    if (queue === undefined) throw refusal("rejected", "{name} has no queue.", { name });
    return queue;
  };
  const placeOf = (name: string): FarPlace => backendOf(find(name).kind).place;

  const find = (name: string) => {
    const found = computers().find((one) => one.name === name);
    if (found === undefined)
      throw refusal("not_found", "The computer {name} is not in the list any more.", { name });
    return found;
  };
  /** One whose service is not here now stays as it was written. */
  const keep = (list: readonly Listed[]) =>
    writeConfiguration(listFile, {
      computers: [...list, ...inFile().filter((one) => known_(one) === undefined)],
    });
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

  const folderOf = (text: string): string => {
    const at = text.trim().replace(/\/+$/, "");
    if (!/^\/[^\0\n\r]+$/.test(at) || at.split("/").includes(".."))
      throw refusal("rejected", "Write the whole path of the folder, from the root: /…");
    return at;
  };
  async function makeFolder(name: string, at: string, place: FarPlace): Promise<void> {
    if (!(await inTurn(name, () => place.makeFolder(name, at, over.signal))))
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
      const read = JSON.parse(readFileSync(fileOf(id), "utf8")) as Kept;
      if (read.job.id !== id || !Array.isArray(read.sent)) return undefined;
      const kind = (read.job.kind as string | undefined) ?? kindOfOld(read.job);
      const traits = services.of(kind)?.backend.traits ?? read.job.traits;
      if (traits === undefined) return undefined;
      const kept: Kept = { ...read, job: { ...read.job, kind, traits } };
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
  function madeOf(kept: Kept, there: readonly FileThere[]): FarJob["files"] {
    const sent = new Map(kept.sent.map((file) => [file.path, file]));
    return there.flatMap(({ path, bytes, changed }) => {
      const was = sent.get(path);
      const same = was !== undefined && was.bytes === bytes && Math.abs(was.changed - changed) < 2;
      return same || MARKED.test(path) ? [] : [{ path, bytes }];
    });
  }

  /** What the answer says of one of ours. */
  function told(kept: Kept, answer: PlaceAnswer): Kept {
    const { job: was } = kept;
    const { jobs: queued, ended: byNumber, numberOf } = answer;
    const called = nameThere(was.id);
    const number =
      was.number ??
      queued.find(({ name }) => name === called)?.number ??
      numberOf.get(called) ??
      undefined;
    const at = now();
    if (number === undefined)
      return leaving.has(was.id) || at.getTime() - Date.parse(was.at) < LOST_AFTER_MS
        ? kept
        : { ...kept, job: { ...was, state: "unsent", why: "lost" } };
    const stage = answer.stage(was.id);
    // A machine that is gone says nothing of what it had said before.
    const printed = answer.printed(was.id) || kept.printed;
    const files = madeOf(kept, answer.files(was.id));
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
          // The person may have changed them in the queue.
          queue: live.queue.includes(",") ? was.queue : live.queue,
          maxSeconds: live.maxSeconds ?? was.maxSeconds,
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
    const failedBefore =
      (stage.part === "before" || stage.part === "environment") && (stage.code ?? 0) !== 0
        ? stage.part
        : undefined;
    const ok = ended?.ok ?? stage.code === 0;
    const why = failedBefore ?? ended?.why ?? "script";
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
        ...(done.environment === undefined ? {} : { environment: done.environment }),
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

  /** Nobody is signed in to the service of this computer. */
  const needsSignIn = (name: string, error: unknown): boolean =>
    services
      .of(find(name).kind)
      ?.service.missing?.(error)
      ?.some(({ signIn }) => signIn === true) ?? false;

  const asking = new Set<string>();
  /** When each was last asked, whether it answered or not. */
  const asked = new Map<string, number>();
  /** Asks a computer everything at once. What it says of a silence is kept, and not thrown. */
  const ask = (name: string, measured = false): Promise<void> =>
    inTurn(name, async () => {
      const isListed = () => computers().some((one) => one.name === name);
      // It may be taken out of the list while its turn comes, or while it is asked.
      if (!isListed()) return;
      const state = knownOf(name);
      asking.add(name);
      try {
        const ours = activeIn(name);
        // The history is only for who looks at the page: with none, the last one stays.
        const history = measured
          ? backendOf(find(name).kind)
              .queue?.past(name, over.signal)
              .catch(() => undefined)
          : undefined;
        const answer = await placeOf(name).ask(
          name,
          ours.map(({ job: one, folder: at }) => ({ job: one, folder: at })),
          now(),
          measured ? find(name).folder : undefined,
          over.signal,
        );
        state.jobs = answer.jobs;
        state.queues = answer.queues;
        const past = await history;
        if (past !== undefined) state.past = past;
        if (answer.space !== undefined) state.space = answer.space;
        if (answer.bytes !== undefined) state.bytes = answer.bytes;
        if (answer.environmentBytes !== undefined) state.environmentBytes = answer.environmentBytes;
        state.answered = now();
        delete state.silent;
        // One may have been stopped or forgotten while it was asked.
        for (const { job: one } of ours) {
          const kept = load(one.id);
          if (kept !== undefined && ACTIVE.includes(kept.job.state)) say(kept, told(kept, answer));
        }
      } catch (error) {
        if (over.signal.aborted || !isListed()) return;
        state.silent = {
          since: state.silent?.since ?? (state.answered ?? now()).toISOString(),
          said: error instanceof MethodError ? String(error.said?.values?.said ?? "") : "",
          ...(needsSignIn(name, error) ? { signIn: true } : {}),
        };
      } finally {
        asking.delete(name);
        options.changed();
        plan();
      }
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
    const { service, backend } = services.of(one.kind) ?? {};
    if (service === undefined || backend === undefined)
      throw refusal("not_found", "The computer {name} is not in the list any more.", { name });
    const line = service.line?.(one.settings);
    const mine = all().filter((kept) => kept.job.computer === name);
    const numbers = new Set(mine.map(({ job: { number } }) => number));
    const names = new Set(mine.map(({ job: { id } }) => nameThere(id)));
    return {
      computer: {
        ...one,
        service: service.offer.id,
        traits: backend.traits,
        ...(line === undefined ? {} : { line }),
        ...(state.bytes === undefined ? {} : { bytes: state.bytes }),
        ...(state.environmentBytes === undefined
          ? {}
          : { environmentBytes: state.environmentBytes }),
        ...(state.space === undefined ? {} : { space: state.space }),
        ...(state.answered === undefined ? {} : { answered: state.answered.toISOString() }),
        ...(state.silent === undefined ? {} : { silent: state.silent }),
      },
      asking: asking.has(name),
      jobs: mine.map((kept) => kept.job),
      others: state.jobs
        .filter((queued) => !(numbers.has(queued.number) && names.has(queued.name)))
        .map(({ mark: _, ...queued }) => ({ ...queued, id: queued.id ?? queued.number })),
      past: (state.past ?? []).filter(({ name: called }) => !names.has(called)),
      manages: backend.queue !== undefined,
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

  /** The environment of the project, for who chooses what a job runs with. */
  const offered = () => {
    const environment = options.packs?.current();
    return environment === undefined ? {} : { environment };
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
    if (stays())
      throw refusal(
        "rejected",
        "The settings of this project say that no job is sent to another computer.",
      );
    const computer = find(params.computer);
    const queue = knownOf(computer.name).queues.find(({ name }) => name === params.queue);
    if (!/^[\w.-]+$/.test(params.queue)) throw new InvalidParams("params.queue: not a queue");
    const { runsOn } = backendOf(computer.kind).traits;
    if (runsOn !== "queues" && queue === undefined)
      throw new InvalidParams("params.queue: not a machine");
    // A machine with no queue is as it is: of one that ends with its job not even the cores are chosen.
    for (const [what, value, least] of [
      ["maxSeconds", params.maxSeconds, 60],
      ["cores", params.cores, 1],
      ["memoryGb", params.memoryGb, 1],
      ["gpus", params.gpus, 0],
    ] as const)
      if (
        value < least &&
        (runsOn === "queues" || what === "maxSeconds" || (what === "cores" && runsOn === "machine"))
      )
        throw new InvalidParams(`params.${what}: at least ${least}`);
    if (queue?.maxSeconds !== undefined && params.maxSeconds > queue.maxSeconds)
      throw refusal("rejected", "A job in {queue} cannot take that long.", { queue: queue.name });
    if (params.environment === true) environmentFor(computer.name);
    return computer;
  }
  /** The environment that a job takes to a computer. */
  function environmentFor(name: string): { name: string; lock: string } {
    if (placeOf(name).environments === undefined)
      throw refusal("rejected", "{name} has its own Python, and no environment is sent there.", {
        name,
      });
    const found = options.packs?.current();
    if (found === undefined)
      throw refusal("rejected", "This project has no environment that can be sent.");
    return { name: found.name, lock: found.lock };
  }
  /** What a job will have: what was asked for in a queue, and what the machine has where there is none. */
  function whatItHas(
    { name, kind }: ReturnType<typeof find>,
    { queue, cores, memoryGb, gpus }: Pick<FarJob, "queue" | "cores" | "memoryGb" | "gpus">,
  ): Pick<FarJob, "cores" | "memoryGb" | "gpus"> {
    const { runsOn } = backendOf(kind).traits;
    const machine =
      runsOn === "queues" ? undefined : knownOf(name).queues.find((one) => one.name === queue);
    if (machine === undefined) return { cores, memoryGb, gpus };
    return {
      cores: runsOn === "machine" ? Math.min(cores, machine.cores) : machine.cores,
      memoryGb: machine.memoryGb,
      gpus: machine.gpus,
    };
  }
  async function filesToSend(names: readonly string[], computer: string): Promise<SentFile[]> {
    const most = placeOf(computer).mostSentBytes;
    let bytes = 0;
    return Promise.all(
      [...new Set(names)].map(async (name): Promise<SentFile> => {
        const { target, rel } = confineToProject(projectDir, name, "read");
        const info = await stat(target).catch(() => undefined);
        if (info?.isFile() !== true)
          throw refusal("not_found", "The file {path} is not there any more.", { path: name });
        bytes += info.size;
        if (bytes > most)
          throw most < 1024 ** 3
            ? refusal("rejected", "More than {most} MB cannot be sent to {name} from here.", {
                name: computer,
                most: Math.round(most / 1024 ** 2),
              })
            : refusal("rejected", "More than 2 GB cannot be sent. Copy large data there first.");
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
    return {
      computer,
      code,
      main,
      text,
      sent: await filesToSend([main, ...params.files], computer.name),
    };
  }

  async function send(
    params: Methods["computers.send"]["params"],
  ): Promise<Methods["computers.send"]["result"]> {
    const { computer, code, main, text, sent } = await prepare(params);
    const asks = whatItHas(computer, params);
    const id = `J-${randomUUID().slice(0, 8)}`;
    const at = `${computer.folder}/${id}`;
    const script = code.parts[0]?.script;
    const kept: Kept = {
      job: {
        id,
        computer: computer.name,
        kind: computer.kind,
        traits: backendOf(computer.kind).traits,
        path: main,
        name: params.name.trim().slice(0, 120) || basename(main),
        state: "sending",
        at: now().toISOString(),
        queue: params.queue,
        maxSeconds: params.maxSeconds,
        ...asks,
        before: params.before,
        sent: sent.map(({ path, bytes: size }) => ({ path, bytes: size })),
        files: [],
        brought: [],
        ...(params.cells === undefined ? {} : { cells: params.cells }),
        ...(params.environment === true
          ? { environment: environmentFor(computer.name), step: "packing" as const }
          : {}),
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
    leaving.add(id);
    void sendEnvironment(kept, computer.folder)
      .then((ready) =>
        ready
          ? inTurn(computer.name, () =>
              deliver(kept, text, script?.args ?? [], script?.folder ?? "", computer.folder),
            )
          : undefined,
      )
      .catch(() => undefined)
      .then(() => {
        leaving.delete(id);
        return ask(computer.name);
      });
    return { id };
  }

  const packing = new Map<string, Promise<void>>();
  /**
   * Leaves the environment of a job on its computer; true when it is there, and also when none is needed. It takes minutes the
   * first time, so the computer is asked about its other jobs meanwhile. Two jobs that need the same one wait for one pack.
   */
  async function sendEnvironment({ job: one }: Kept, root: string): Promise<boolean> {
    const { id, computer, environment } = one;
    const there = placeOf(computer).environments;
    if (environment === undefined || there === undefined) return true;
    const say_ = (change: Partial<FarJob>) => {
      const kept = load(id);
      if (kept === undefined) return;
      const { step: _step, progress: _progress, ...rest } = kept.job;
      say(kept, { ...kept, job: { ...rest, ...change } });
    };
    const { lock } = environment;
    const make = async () => {
      const found = await inTurn(computer, () => there.look(computer, root, lock, over.signal));
      if (found.there) return;
      if (found.arch === undefined) throw new Error("x86_64, aarch64");
      mkdirSync(folder, { recursive: true });
      const own = mkdtempSync(join(folder, "packing-"));
      try {
        await options.packs?.pack(environment.name, found.arch, own, over.signal);
        say_({ step: "environment" });
        const said = await there.send(computer, root, lock, own, over.signal, (sentBytes) => {
          const of = options.packs?.current()?.bytes;
          say_({
            step: "environment",
            progress: { sent: sentBytes, ...(of === undefined || of < sentBytes ? {} : { of }) },
          });
        });
        if (said !== undefined) throw new Error(said);
      } finally {
        rmSync(own, { recursive: true, force: true });
      }
    };
    const key = `${computer} ${root} ${lock}`;
    const mine = packing.get(key) ?? make().finally(() => packing.delete(key));
    packing.set(key, mine);
    try {
      await mine;
      say_({});
      return true;
    } catch (error) {
      if (over.signal.aborted) throw error;
      const said = error instanceof Error ? error.message.slice(0, 1000) : "";
      say_({ state: "unsent", why: "environment", ...(said === "" ? {} : { said }) });
      return false;
    }
  }

  async function deliver(
    kept: Kept,
    text: string | undefined,
    args: readonly string[],
    runsIn: string,
    root: string,
  ): Promise<void> {
    const { id, computer, environment } = kept.job;
    mkdirSync(folder, { recursive: true });
    const own = mkdtempSync(join(folder, "sending-"));
    try {
      const cells = `.kq-${id}.py`;
      if (text !== undefined) writeFileSync(join(own, cells), text);
      const answer = await placeOf(computer).deliver(
        computer,
        {
          job: kept.job,
          folder: kept.folder,
          packs: [
            ...(text === undefined ? [] : [{ from: own, files: [cells] }]),
            { from: projectDir, files: kept.sent.map(({ path }) => path) },
          ],
          own,
          file: text === undefined ? kept.job.path : cells,
          args,
          runsIn:
            text === undefined
              ? runsIn
              : dirname(kept.job.path) === "."
                ? ""
                : dirname(kept.job.path),
          ...(environment === undefined
            ? {}
            : { environment: { id, folder: root, lock: environment.lock } }),
        },
        over.signal,
      );
      const now_ = load(id);
      if (now_ === undefined || answer === undefined) return;
      if ("number" in answer)
        say(now_, {
          ...now_,
          job: { ...now_.job, state: "waiting", number: answer.number, seconds: 0 },
        });
      else
        say(now_, {
          ...now_,
          job: { ...now_.job, state: "unsent", why: "refused", said: answer.refused },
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
      const said = await inTurn(done.computer, () =>
        backendOf(done.kind).place.bring(done.computer, done, at, wanted, own, over.signal),
      );
      if (said !== undefined)
        throw refusal("rejected", "The files could not be brought: {said}", { said });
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
        ...(stays()
          ? { noJobsFromHere: "the person set that no job of this project is sent" }
          : {}),
        ...(options.packs?.current() === undefined
          ? {}
          : { environmentOfTheProject: options.packs.current() }),
        computers: names.map((name) => {
          const { computer, queues, jobs, others } = about(name);
          return {
            name,
            guide: backendOf(computer.kind).guide,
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
      const { environment: wanted, ...asked } = { ...request, ...whatItHas(computer, request) };
      const lines = before ?? computer.before;
      const environment = wanted === true ? options.packs?.current() : undefined;
      const { runsOn, holder } = backendOf(computer.kind).traits;
      const said = {
        ...asked,
        runsOn,
        holder,
        ...(environment === undefined ? {} : { environment }),
      };
      const waiting = extname(request.path).toLowerCase() === ".py" && waitingFor(request.path);
      if (waiting) {
        allowed(request);
        const others = await filesToSend(files, computer.name);
        return {
          ...said,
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
        ...said,
        path: main,
        before: lines,
        files: sent.map(({ path, bytes }) => ({ path, bytes })),
        code: text ?? code.parts.map(({ source }) => source).join("\n"),
        version: contentHash(JSON.stringify(sent)),
      };
    },
    async send({
      version: _,
      code: _code,
      fresh = false,
      files,
      environment,
      runsOn: _on,
      holder: _by,
      ...plan
    }) {
      if (fresh) await waitingFor(plan.path)?.accept();
      return send({
        ...plan,
        name: basename(plan.path, extname(plan.path)),
        files: files.map(({ path }) => path),
        ...(environment === undefined ? {} : { environment: true }),
      });
    },
  };

  const signInOf = (id: string) => {
    const { signIn } = serviceOf(id);
    if (signIn === undefined) throw new InvalidParams("nobody signs in to this service from here");
    return signIn;
  };

  /** The first backend that recognises it. */
  async function recognised(name: string, { backends }: RemoteService) {
    for (const backend of backends) {
      const found = await inTurn(name, () => backend.place.look(name, over.signal));
      if (found !== undefined) return { ...found, backend };
    }
    throw refusal("rejected", "{name} does not answer.", { name });
  }

  return {
    /** Nothing while there is no computer: the agent does not hear of it until then. */
    port: (): ComputersPort | undefined => (computers().length === 0 ? undefined : port),
    list: (): Methods["computers.list"]["result"] => ({
      services: services.all.map(({ offer }) => offer),
      stays: stays(),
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
    async look({
      service: id,
      name,
      settings,
    }: Methods["computers.look"]["params"]): Promise<Methods["computers.look"]["result"]> {
      const service = serviceOf(id);
      isNew(name, service);
      const before = reachedBy.get(name);
      try {
        const {
          backend,
          version,
          folder: at,
          queues,
        } = await reached(name, service, settings, () => recognised(name, service));
        const [machine] = queues;
        return {
          needs: service.met?.(version) ?? [],
          found: {
            traits: backend.traits,
            version,
            folder: at,
            queues: queues.length,
            ...(backend.traits.runsOn === "machine" && machine !== undefined
              ? { cores: machine.cores, memoryGb: machine.memoryGb }
              : {}),
          },
        };
      } catch (error) {
        const needs = service.missing?.(error);
        if (needs === undefined) throw error;
        return { needs };
      } finally {
        put(name, before);
      }
    },
    async signIn({
      service,
    }: Methods["computers.signIn"]["params"]): Promise<Methods["computers.signIn"]["result"]> {
      const url = await signInOf(service).begin();
      return url === undefined ? {} : { url };
    },
    async signInCode({
      service,
      code,
    }: Methods["computers.signInCode"]["params"]): Promise<Record<string, never>> {
      await signInOf(service).finish(code);
      return {};
    },
    signInCancel({ service }: Methods["computers.signInCancel"]["params"]): Record<string, never> {
      signInOf(service).cancel();
      return {};
    },
    written({
      service,
      settings,
    }: Methods["computers.written"]["params"]): Methods["computers.written"]["result"] {
      return { settings: serviceOf(service).spread?.(settings) ?? settings };
    },
    async add({
      service: id,
      name,
      folder: at,
      before,
      settings,
    }: Methods["computers.add"]["params"]): Promise<Record<string, never>> {
      const service = serviceOf(id);
      isNew(name, service);
      const place = folderOf(at);
      const found = await reached(name, service, settings, async () => {
        const it = await recognised(name, service);
        await makeFolder(name, place, it.backend.place);
        return it;
      });
      knownOf(name).queues = found.queues;
      keep([
        ...computers().filter((one) => one.name !== name),
        {
          kind: found.backend.kind,
          name,
          folder: place,
          before,
          version: found.version,
          settings: reachedBy.get(name)?.settings ?? {},
        },
      ]);
      void ask(name);
      return {};
    },
    async change({
      name,
      folder: at,
      before,
      settings,
    }: Methods["computers.change"]["params"]): Promise<Record<string, never>> {
      const was = find(name);
      const place = folderOf(at);
      const { service } = services.of(was.kind) ?? {};
      const same =
        settings === undefined || JSON.stringify(settings) === JSON.stringify(was.settings);
      // The folder is made, or found, by the new way: that it answers is seen before it is kept.
      if (service !== undefined && (place !== was.folder || !same))
        await reached(name, service, settings ?? was.settings, () =>
          makeFolder(name, place, placeOf(name)),
        );
      const how = reachedBy.get(name)?.settings ?? was.settings;
      keep(
        computers().map((one) =>
          one.name === name ? { ...one, folder: place, before, settings: how } : one,
        ),
      );
      options.changed();
      return {};
    },
    remove(name: string): Record<string, never> {
      const { kind } = computers().find((one) => one.name === name) ?? {};
      if (kind !== undefined && services.of(kind)?.backend.machine?.held())
        throw refusal(
          "rejected",
          "The analysis has a machine of {name}. Give it back first, in Analysis.",
          { name },
        );
      keep(computers().filter((one) => one.name !== name));
      known.delete(name);
      put(name, undefined);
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
      ...offered(),
    }),
    async drop(name: string): Promise<Record<string, never>> {
      const { folder: at } = find(name);
      if (activeIn(name).some(({ job: one }) => one.environment !== undefined))
        throw refusal("rejected", "A job there uses one of them. Wait until it ends.");
      const there = placeOf(name).environments;
      if (there !== undefined && !(await inTurn(name, () => there.drop(name, at, over.signal))))
        throw refusal("rejected", "{name} could not delete {folder}.", {
          name,
          folder: environmentsIn(at),
        });
      await ask(name, true);
      return {};
    },
    send,
    jobs: (path: string): Methods["computers.jobs"]["result"] => ({
      jobs: all().flatMap(({ job: one }) => (one.path === path ? [one] : [])),
    }),
    job(id: string): Methods["computers.job"]["result"] {
      const { job: one, printed } = job(id);
      return { job: one, printed };
    },
    async stop(id: string): Promise<Record<string, never>> {
      const { job: one, folder: at } = job(id);
      if (!ACTIVE.includes(one.state)) return {};
      const { number, computer } = one;
      if (number === undefined)
        throw refusal("rejected", "It is being sent. Stop it when it is in the queue.");
      if (
        await inTurn(computer, () =>
          backendOf(one.kind).place.stop(computer, one, number, at, over.signal),
        )
      ) {
        const kept = job(id);
        if (ACTIVE.includes(kept.job.state))
          store({ ...kept, job: { ...kept.job, why: "cancelled" } });
      }
      // The queue says how it ended.
      await ask(computer);
      return {};
    },
    /** What its queue says of one job of the account. */
    async queued(name: string, id: string): Promise<Methods["computers.queued"]["result"]> {
      const { out: _out, err: _err, ...seen } = await queueOf(name).look(name, id, over.signal);
      return { ...seen, printed: seen.printed ?? "", errors: seen.errors ?? "" };
    },
    /** The person does something with a job of their account; the agent has no way to this (ADR-0108, decision 18). */
    async manage({
      name,
      id,
      does,
      queue,
      maxSeconds,
    }: Methods["computers.manage"]["params"]): Promise<Record<string, never>> {
      const at = queueOf(name);
      const { jobs, queues } = knownOf(name);
      const found = jobs.find((one) => one.id === id);
      const { mark } = found ?? {};
      if (found === undefined || mark === undefined)
        throw refusal("rejected", "That job is not in the queue any more, or it is another one.");
      if (does === "change") {
        const asked = queues.find((one) => one.name === (queue ?? found.queue));
        if (queue !== undefined && asked === undefined)
          throw new InvalidParams("params.queue: not a queue");
        if (queue === undefined && maxSeconds === undefined)
          throw new InvalidParams("params: nothing to change");
        if (maxSeconds !== undefined && maxSeconds < 60)
          throw new InvalidParams("params.maxSeconds: too short");
      }
      await inTurn(name, () =>
        at.act(
          name,
          { id, mark },
          does === "change"
            ? {
                does,
                ...(queue === undefined ? {} : { queue }),
                ...(maxSeconds === undefined ? {} : { maxSeconds }),
              }
            : { does },
          over.signal,
        ),
      );
      if (does === "stop")
        for (const kept of activeIn(name))
          if (kept.job.number === found.number && nameThere(kept.job.id) === found.name)
            store({ ...kept, job: { ...kept.job, why: "cancelled" } });
      await ask(name, true);
      return {};
    },
    async again({
      name,
      folder: from,
      line,
    }: Methods["computers.again"]["params"]): Promise<Methods["computers.again"]["result"]> {
      const { before } = find(name);
      if (!from.startsWith("/")) throw new InvalidParams("params.folder: not a folder of there");
      const at = queueOf(name);
      const numbers = await inTurn(name, () =>
        at.again(name, { folder: from, line, before }, over.signal),
      );
      await ask(name, true);
      return { numbers: [...numbers] };
    },
    async forget(id: string, there = false): Promise<Record<string, never>> {
      const { job: one, folder: at } = job(id);
      if (ACTIVE.includes(one.state) && computers().some(({ name }) => name === one.computer))
        throw refusal("rejected", "The job is running. Stop it first.");
      const place = services.of(one.kind)?.backend.place;
      const discard = place?.discard;
      if (there && discard !== undefined) {
        const gone = await inTurn(one.computer, () => discard(one.computer, id, at, over.signal));
        if (!gone)
          throw refusal("rejected", "{name} could not delete {folder}.", {
            name: one.computer,
            folder: at,
          });
      }
      memory.delete(id);
      rmSync(fileOf(id), { force: true });
      place?.forget?.(id);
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
    /** Those whose files can be reached. */
    withFiles: (): string[] =>
      computers().flatMap(({ name, kind }) =>
        services.of(kind)?.backend.files === undefined ? [] : [name],
      ),
    filesOf(name: string): PlaceFiles {
      const open = backendOf(find(name).kind).files;
      if (open === undefined)
        throw refusal("rejected", "{name} does not give its files.", { name });
      return open(name);
    },
    /** Who gives a machine for the folder; nothing where the folders are always there. */
    machineOf: (name: string): PlaceMachine | undefined => backendOf(find(name).kind).machine,
    /** Its modules and its queue, and the lines before any work there. */
    toolsOf(name: string) {
      const { kind, before } = find(name);
      const { modules, queue, terminals } = backendOf(kind);
      return { modules, queue, terminals, before };
    },
    /** Who has a kernel on one of them, and whether it takes its turn in a queue. */
    sessionsOf(name: string) {
      const { kind, folder: at, before } = find(name);
      const { place: ofJobs, traits, machine } = backendOf(kind);
      const place = machine?.place ?? ofJobs;
      if (place.session === undefined)
        throw refusal("rejected", "No notebook can be run on {name}.", { name });
      return { place, folder: machine?.own() ?? at, before, queued: traits.runsOn === "queues" };
    },
    /** Who runs what is in a folder of one of them. */
    runsOf(name: string): { runs: PlaceRuns; folder: string; before: string } {
      const { kind, folder: at, before } = find(name);
      const { runs, machine } = backendOf(kind);
      if (runs === undefined)
        throw refusal("rejected", "Nothing can be run in a folder of {name}.", { name });
      return { runs, folder: machine?.own() ?? at, before };
    },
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
      for (const { signIn, close } of services.all) {
        signIn?.cancel();
        close?.();
      }
      over.abort();
    },
  };
}
