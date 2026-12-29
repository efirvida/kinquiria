/**
 * What is written to a cluster with Slurm and what it answers (ADR-0087): the text of a job, the questions, and how the
 * answers are read. Nothing here connects to anything. A person has other jobs on the same account, so the only thing
 * that ends one is `stopScript`, which names a single job by its number and first asks whose it is.
 */
import {
  BEGIN,
  type Ended,
  foldersPart,
  nameThere,
  placePart,
  type Queue,
  type QueuedJob,
  quoted,
  runScript,
  usedPart,
  type Work,
} from "./far-script.js";

export const isNumber = (text: string): boolean => /^\d+$/.test(text);
export interface JobAsk extends Work {
  readonly id: string;
  /** The folder of the job there. */
  readonly folder: string;
  readonly queue: string;
  readonly maxSeconds: number;
  readonly cores: number;
  readonly memoryGb: number;
  readonly gpus: number;
}

export const timeOf = (seconds: number): string => {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const days = Math.floor(minutes / 1440);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${days}-${two(Math.floor((minutes % 1440) / 60))}:${two(minutes % 60)}:00`;
};

/** `folder/stage` says how far it came: the lines before, or the script, and with what they ended. */
export function jobScript(ask: JobAsk): string {
  return `#!/bin/bash
#SBATCH --job-name=${nameThere(ask.id)}
#SBATCH --partition=${ask.queue}
#SBATCH --time=${timeOf(ask.maxSeconds)}
#SBATCH --nodes=1
#SBATCH --ntasks=1
#SBATCH --cpus-per-task=${ask.cores}
#SBATCH --mem=${ask.memoryGb}G
${ask.gpus > 0 ? `#SBATCH --gres=gpu:${ask.gpus}\n` : ""}#SBATCH --no-requeue
#SBATCH --output=out.txt
${runScript(ask)}`;
}

/** What a computer has: its Slurm, and a folder that the nodes may see. */
export const lookScript = `echo ${BEGIN}
echo @@version
sinfo --version 2>/dev/null
${placePart}
${queuesPart()}`;

function queuesPart(): string {
  return `echo @@queues
sinfo -h -o '%R|%a|%l|%G|%F|%c|%m' 2>/dev/null
echo @@limits
sacctmgr -nP show assoc where user="$(id -un)" format=partition,maxjobs,maxsubmit,maxwall 2>/dev/null
`;
}

/** Everything that is asked at once: the jobs of the account, and how those of ours are. */
export function askScript(
  ours: readonly { readonly id: string; readonly number?: string; readonly folder: string }[],
  queues: boolean,
  /** The folder of the application there, when its size is asked too. */
  measured?: string,
): string {
  const numbers = ours.flatMap(({ number }) => (number && isNumber(number) ? [number] : []));
  const names = ours.flatMap(({ id, number }) => (number === undefined ? [nameThere(id)] : []));
  const ACCOUNTED =
    "--format=JobIDRaw,State,ExitCode,ElapsedRaw,TotalCPU,MaxRSS,Start,End,NodeList,JobName%64";
  return `echo ${BEGIN}
echo @@clock
date +%z
echo @@jobs
SLURM_BITSTR_LEN=0 squeue -h -u "$(id -un)" -o '%A|%T|%P|%M|%l|%r|%S|%N|%V|%i|%j' || exit 9
echo @@ended
${numbers.length > 0 ? `sacct -nP -j ${numbers.join(",")} ${ACCOUNTED} 2>/dev/null` : ""}
${names.length > 0 ? `sacct -nP -u "$(id -un)" -S now-7days --name=${names.join(",")} ${ACCOUNTED} 2>/dev/null` : ""}
${foldersPart(ours)}
${queues ? queuesPart() : ""}
${usedPart(measured)}`;
}

/** Ends one job, by its number, and only while that number has the name we gave it: the numbers are used again. */
/** What a job of ours waits for, or is doing; nothing when the queue does not have it, or its number is of another. */
export function waitsThere(id: string, number: string): string {
  if (!isNumber(number)) throw new Error("a job is asked about by its number");
  return `squeue -h -j ${number} -o '%j %T %r' 2>/dev/null | sed -n ${quoted(`s/^${nameThere(id)} //p`)}`;
}

export function stopScript(id: string, number: string): string {
  if (!isNumber(number)) throw new Error("a job is stopped by its number");
  return `echo ${BEGIN}
echo @@stop
if [ "$(squeue -h -j ${number} -o %j 2>/dev/null)" = ${quoted(nameThere(id))} ]; then scancel ${number} && echo stopped; else echo other; fi
`;
}

/** `4-00:00:00`, `20:00`, `infinite`. */
export function secondsOf(text: string): number | undefined {
  const found = /^(?:(\d+)-)?(?:(\d+):)?(\d+)(?::(\d+))?(?:\.\d+)?$/.exec(text.trim());
  if (found === null) return undefined;
  const [, days, first, second = "0", third] = found;
  // With days, what comes is hours first; without them, `minutes:seconds` or `hours:minutes:seconds`.
  const [h, m, s] =
    third !== undefined
      ? [first, second, third]
      : days !== undefined
        ? first === undefined
          ? [second, "0", "0"]
          : [first, second, "0"]
        : first === undefined
          ? ["0", second, "0"]
          : ["0", first, second];
  return Number(days ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s);
}

export function queuesOf(parts: ReadonlyMap<string, readonly string[]>): Queue[] {
  const limits = new Map<string, { running?: number; all?: number; seconds?: number }>();
  for (const line of parts.get("limits") ?? []) {
    const [name = "", running = "", all = "", wall = ""] = line.split("|");
    if (name === "") continue;
    const seconds = secondsOf(wall);
    limits.set(name, {
      ...(running === "" ? {} : { running: Number(running) }),
      ...(all === "" ? {} : { all: Number(all) }),
      ...(seconds === undefined ? {} : { seconds }),
    });
  }
  const queues = new Map<string, Queue>();
  for (const line of parts.get("queues") ?? []) {
    const [name = "", state, time = "", extra = "", nodes = "", cores = "", memory = ""] =
      line.split("|");
    if (name === "" || state !== "up") continue;
    // A centre that says which queues the person has is believed.
    const own = limits.get(name);
    if (limits.size > 0 && own === undefined) continue;
    const before = queues.get(name);
    const most = own?.seconds ?? secondsOf(time);
    queues.set(name, {
      name,
      ...(most === undefined ? {} : { maxSeconds: most }),
      freeNodes: (before?.freeNodes ?? 0) + Number(nodes.split("/")[1] ?? 0),
      cores: Math.max(before?.cores ?? 0, Number.parseInt(cores, 10) || 0),
      memoryGb: Math.max(
        before?.memoryGb ?? 0,
        Math.floor((Number.parseInt(memory, 10) || 0) / 1000),
      ),
      gpus: Math.max(before?.gpus ?? 0, Number(/gpu(?::[^:,(]+)?:(\d+)/.exec(extra)?.[1] ?? 0)),
      ...(own?.running === undefined ? {} : { mostRunning: own.running }),
      ...(own?.all === undefined ? {} : { mostInAll: own.all }),
    });
  }
  return [...queues.values()];
}

/** Slurm writes the time of its own clock with no zone, so the zone is asked too. */
const stampOf = (parts: ReadonlyMap<string, readonly string[]>) => {
  const zone = /^([+-]\d\d)(\d\d)$/.exec(parts.get("clock")?.[0]?.trim() ?? "");
  return (text: string | undefined): string | undefined =>
    zone !== null && text !== undefined && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(text)
      ? new Date(`${text}${zone[1]}:${zone[2]}`).toISOString()
      : undefined;
};

export function jobsOf(parts: ReadonlyMap<string, readonly string[]>, now: Date): QueuedJob[] {
  const stamp = stampOf(parts);
  return (parts.get("jobs") ?? []).flatMap((line): QueuedJob[] => {
    const [
      number = "",
      state = "",
      queue = "",
      used = "",
      most = "",
      reason,
      starts,
      node,
      sent = "",
      id = number,
      ...name
    ] = line.split("|");
    if (!isNumber(number)) return [];
    const waiting = state === "PENDING";
    const since = stamp(sent);
    const waited = since === undefined ? 0 : (now.getTime() - Date.parse(since)) / 1000;
    const limit = secondsOf(most);
    const begins = waiting ? stamp(starts) : undefined;
    return [
      {
        number,
        // How many of a list go at once is not part of its name.
        id: id.replace(/%\d+\]$/, "]"),
        mark: `${sent}|${name.join("|")}`,
        name: name.join("|"),
        state: waiting ? "waiting" : "running",
        queue,
        seconds: waiting ? Math.max(0, waited) : (secondsOf(used) ?? 0),
        ...(limit === undefined ? {} : { maxSeconds: limit }),
        ...(waiting && reason ? { reason } : {}),
        ...(node ? { node } : {}),
        ...(begins === undefined ? {} : { begins }),
      },
    ];
  });
}

const kilobytes = (text: string): number | undefined => {
  const found = /^([\d.]+)([KMGT]?)$/.exec(text);
  if (found === null) return undefined;
  const by = { "": 1 / 1024, K: 1, M: 1024, G: 1024 ** 2, T: 1024 ** 3 }[found[2] as "K"] ?? 1;
  return Math.round(Number(found[1]) * by);
};

/** Why a job did not end well, by the word of its state; nothing of one that did. */
export function whyOf(
  state: string,
): "memory" | "time" | "node" | "cancelled" | "script" | undefined {
  switch (state) {
    case "COMPLETED":
      return undefined;
    case "OUT_OF_MEMORY":
      return "memory";
    case "TIMEOUT":
    case "DEADLINE":
      return "time";
    case "NODE_FAIL":
    case "BOOT_FAIL":
    case "PREEMPTED":
      return "node";
    case "CANCELLED":
      return "cancelled";
    default:
      return "script";
  }
}

/** The jobs that ended, by the number, or by the name of one whose number never came. */
export function endedOf(parts: ReadonlyMap<string, readonly string[]>): {
  readonly byNumber: Map<string, Ended>;
  readonly numberOf: Map<string, string>;
} {
  const stamp = stampOf(parts);
  const byNumber = new Map<string, Ended>();
  const numberOf = new Map<string, string>();
  const peaks = new Map<string, number>();
  const cpu = new Map<string, number>();
  for (const line of parts.get("ended") ?? []) {
    const [
      id = "",
      state = "",
      exit = "",
      elapsed = "",
      total = "",
      rss = "",
      ,
      end,
      node,
      ...name
    ] = line.split("|");
    const [number = "", step] = id.split(".");
    if (!isNumber(number)) continue;
    const peak = kilobytes(rss);
    if (peak !== undefined) peaks.set(number, Math.max(peaks.get(number) ?? 0, peak));
    const used = secondsOf(total);
    if (used !== undefined) cpu.set(number, Math.max(cpu.get(number) ?? 0, used));
    if (step !== undefined) {
      // The step can say what the job does not: that the memory was not enough.
      const was = byNumber.get(number);
      if (state === "OUT_OF_MEMORY" && was !== undefined && !was.ok)
        byNumber.set(number, { ...was, why: "memory" });
      continue;
    }
    numberOf.set(name.join("|"), number);
    const word = state.split(" ")[0] ?? "";
    if (["PENDING", "RUNNING", "COMPLETING", "SUSPENDED", "CONFIGURING", "REQUEUED"].includes(word))
      continue;
    const why = whyOf(word);
    const code = Number(exit.split(":")[0]);
    byNumber.set(number, {
      number,
      ok: why === undefined,
      ...(why === undefined ? {} : { why }),
      ...(Number.isInteger(code) && exit !== "" ? { exitCode: code } : {}),
      seconds: Number(elapsed) || 0,
      ...(stamp(end) === undefined ? {} : { endedAt: stamp(end) as string }),
      ...(node && node !== "None assigned" ? { node } : {}),
    });
  }
  for (const [number, was] of byNumber) {
    const peak = peaks.get(number);
    const used = cpu.get(number);
    byNumber.set(number, {
      ...was,
      ...(peak === undefined ? {} : { peakRssKb: peak }),
      ...(used === undefined ? {} : { cpuSeconds: used }),
    });
  }
  return { byNumber, numberOf };
}
