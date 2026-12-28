/**
 * What is written to a cluster with Slurm and what it answers (ADR-0087): the text of a job, the questions, and how the
 * answers are read. Nothing here connects to anything. A person has other jobs on the same account, so the only thing
 * that ends one is `stopScript`, which names a single job by its number and first asks whose it is.
 */

/** Quoted for `sh`. */
export const quoted = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`;

/** The name of a job of ours there: no other has it. */
export const nameThere = (id: string): string => `kq-${id}`;
export const isNumber = (text: string): boolean => /^\d+$/.test(text);
/** What starts what we asked for: a centre may greet with its own text before it. */
export const BEGIN = "@@kinquiria";

export interface JobAsk {
  readonly id: string;
  /** The folder of the job there. */
  readonly folder: string;
  readonly queue: string;
  readonly maxSeconds: number;
  readonly cores: number;
  readonly memoryGb: number;
  readonly gpus: number;
  /** The lines of the person before it. */
  readonly before: string;
  /** What runs, from the folder `work`: the file, and its arguments. */
  readonly file: string;
  readonly args: readonly string[];
  /** The folder it runs in, inside of `work`. */
  readonly runsIn: string;
}

const timeOf = (seconds: number): string => {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const days = Math.floor(minutes / 1440);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${days}-${two(Math.floor((minutes % 1440) / 60))}:${two(minutes % 60)}:00`;
};

/** The lines before and the script, in the folder of a job. `limit`: nobody else ends it when its time is over. */
export function runScript(
  ask: Pick<JobAsk, "before" | "file" | "args" | "runsIn"> & {
    /** Without one, it is where the script begins. */
    readonly folder?: string;
    readonly limit?: number;
  },
): string {
  return `kq=${ask.folder === undefined ? '"$PWD"' : quoted(ask.folder)}
echo "before" > "$kq/stage"
{
${ask.before.trim() === "" ? ":" : ask.before}
}
code=$?
if [ $code -ne 0 ]; then echo "before $code" > "$kq/stage"; exit $code; fi
python=$(command -v python3 || command -v python)
if [ -z "$python" ]; then echo "There is no Python here: write the lines that load it."; echo "before 127" > "$kq/stage"; exit 127; fi
"$python" -c 'import platform; print(platform.python_version())' > "$kq/python" 2>/dev/null
export OMP_NUM_THREADS=\${OMP_NUM_THREADS:-\${SLURM_CPUS_PER_TASK:-$(nproc)}} MPLBACKEND=Agg PYTHONUNBUFFERED=1
cd "$kq/work"${ask.runsIn === "" ? "" : `/${quoted(ask.runsIn)}`} || exit 1
echo "script" > "$kq/stage"
${ask.limit === undefined ? "" : `timeout -k 60 ${ask.limit} `}"$python" "$kq/work/"${[ask.file, ...ask.args].map(quoted).join(" ")}
code=$?
echo "script $code" > "$kq/stage"
exit $code
`;
}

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
echo @@folder
for place in "$SCRATCH" "/scratch/$(id -gn)/$(id -un)" "/scratch/$(id -un)" "$WORK" "$HOME"; do
  if [ -n "$place" ] && [ -d "$place" ] && [ -w "$place" ]; then echo "$place/kinquiria"; break; fi
done
${queuesPart()}`;

function queuesPart(): string {
  return `echo @@queues
sinfo -h -o '%R|%a|%l|%G|%F|%c|%m' 2>/dev/null
echo @@limits
sacctmgr -nP show assoc where user="$(id -un)" format=partition,maxjobs,maxsubmit,maxwall 2>/dev/null
`;
}

/** Makes the folder of the work, and says whether it can be written. */
export const folderScript = (folder: string): string => `echo ${BEGIN}
echo @@folder
mkdir -p -- ${quoted(folder)} && [ -w ${quoted(folder)} ] && echo yes
`;

const MOST_PRINTED = 200_000;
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
squeue -h -u "$(id -un)" -o '%A|%T|%P|%M|%l|%r|%S|%N|%V|%j' || exit 9
echo @@ended
${numbers.length > 0 ? `sacct -nP -j ${numbers.join(",")} ${ACCOUNTED} 2>/dev/null` : ""}
${names.length > 0 ? `sacct -nP -u "$(id -un)" -S now-7days --name=${names.join(",")} ${ACCOUNTED} 2>/dev/null` : ""}
${ours
  .map(({ id, folder }) => {
    const at = quoted(folder);
    return `echo @@stage ${id}
cat ${at}/stage ${at}/python 2>/dev/null
echo @@printed ${id}
tail -c ${MOST_PRINTED} ${at}/out.txt 2>/dev/null
echo
echo @@files ${id}
[ -d ${at}/work ] && (cd ${at}/work && find . -type f -printf '%s %T@ %P\\n' 2>/dev/null | head -n 2000)`;
  })
  .join("\n")}
${queues ? queuesPart() : ""}
${measured === undefined ? "" : `echo @@used\ndu -sk ${quoted(measured)} 2>/dev/null | cut -f1`}`;
}

/** Ends one job, by its number, and only while that number has the name we gave it: the numbers are used again. */
export function stopScript(id: string, number: string): string {
  if (!isNumber(number)) throw new Error("a job is stopped by its number");
  return `echo ${BEGIN}
echo @@stop
if [ "$(squeue -h -j ${number} -o %j 2>/dev/null)" = ${quoted(nameThere(id))} ]; then scancel ${number} && echo stopped; else echo other; fi
`;
}

/** The parts of an answer, each by the words of its mark. */
export function partsOf(text: string): Map<string, string[]> | undefined {
  const lines = text.split("\n");
  const from = lines.findIndex((line) => line.trim() === BEGIN);
  if (from < 0) return undefined;
  const parts = new Map<string, string[]>();
  let now: string[] = [];
  let free = false;
  for (const line of lines.slice(from + 1)) {
    const mark =
      /^@@(version|folder|clock|used|queues|limits|jobs|ended|stop|(?:stage|printed|files) J-[0-9a-f]{8})$/.exec(
        line,
      )?.[1];
    // What a script prints is anything: only the mark that follows it ends it.
    if (mark !== undefined && !(free && !mark.startsWith("files "))) {
      now = [];
      parts.set(mark, now);
      free = mark.startsWith("printed ");
    } else now.push(line);
  }
  return parts;
}

export interface Queue {
  readonly name: string;
  readonly maxSeconds?: number;
  readonly freeNodes: number;
  readonly cores: number;
  readonly memoryGb: number;
  readonly gpus: number;
  readonly mostRunning?: number;
  readonly mostInAll?: number;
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

export interface QueuedJob {
  readonly number: string;
  readonly name: string;
  readonly state: "waiting" | "running";
  readonly queue: string;
  /** How long it has run, or has waited. */
  readonly seconds: number;
  readonly maxSeconds?: number;
  /** Why it waits, as Slurm says it. */
  readonly reason?: string;
  readonly node?: string;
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
      ,
      node,
      sent,
      ...name
    ] = line.split("|");
    if (!isNumber(number)) return [];
    const waiting = state === "PENDING";
    const since = stamp(sent);
    const waited = since === undefined ? 0 : (now.getTime() - Date.parse(since)) / 1000;
    const limit = secondsOf(most);
    return [
      {
        number,
        name: name.join("|"),
        state: waiting ? "waiting" : "running",
        queue,
        seconds: waiting ? Math.max(0, waited) : (secondsOf(used) ?? 0),
        ...(limit === undefined ? {} : { maxSeconds: limit }),
        ...(waiting && reason ? { reason } : {}),
        ...(node ? { node } : {}),
      },
    ];
  });
}

export const WHY = [
  "memory",
  "time",
  "node",
  "before",
  "script",
  "cancelled",
  "refused",
  "lost",
] as const;
export type Why = (typeof WHY)[number];

export interface Ended {
  readonly number: string;
  readonly ok: boolean;
  readonly why?: Why;
  readonly exitCode?: number;
  readonly seconds: number;
  readonly endedAt?: string;
  readonly cpuSeconds?: number;
  readonly peakRssKb?: number;
  readonly node?: string;
}

const kilobytes = (text: string): number | undefined => {
  const found = /^([\d.]+)([KMGT]?)$/.exec(text);
  if (found === null) return undefined;
  const by = { "": 1 / 1024, K: 1, M: 1024, G: 1024 ** 2, T: 1024 ** 3 }[found[2] as "K"] ?? 1;
  return Math.round(Number(found[1]) * by);
};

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
    const why: Why | undefined =
      word === "COMPLETED"
        ? undefined
        : word === "OUT_OF_MEMORY"
          ? "memory"
          : word === "TIMEOUT" || word === "DEADLINE"
            ? "time"
            : word === "NODE_FAIL" || word === "BOOT_FAIL" || word === "PREEMPTED"
              ? "node"
              : word === "CANCELLED"
                ? "cancelled"
                : "script";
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

export interface StageRead {
  readonly part?: "before" | "script";
  readonly code?: number;
  readonly python?: string;
}
export function stageOf(lines: readonly string[] | undefined): StageRead {
  const [first = "", python] = lines ?? [];
  const found = /^(before|script)(?: (\d+))?$/.exec(first.trim());
  if (found === null) return {};
  return {
    part: found[1] as "before" | "script",
    ...(found[2] === undefined ? {} : { code: Number(found[2]) }),
    ...(python && /^[\w.+-]+$/.test(python.trim()) ? { python: python.trim() } : {}),
  };
}

export interface FileThere {
  readonly path: string;
  readonly bytes: number;
  /** The seconds of its last change there. */
  readonly changed: number;
}
export const filesOf = (lines: readonly string[] | undefined): FileThere[] =>
  (lines ?? []).flatMap((line) => {
    const found = /^(\d+) (\d+(?:\.\d+)?) (.+)$/.exec(line);
    return found === null
      ? []
      : [{ bytes: Number(found[1]), changed: Number(found[2]), path: found[3] ?? "" }];
  });
