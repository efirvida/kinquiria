/**
 * What is written to another computer and how its answers are read, whatever kind it is (ADR-0087): the text that runs
 * a job in its folder, and the parts of an answer. Nothing here connects to anything.
 */
import type { SessionThere } from "./far-place.js";

/** Quoted for `sh`. */
export const quoted = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`;

/** The name of a job of ours there: no other has it. */
export const nameThere = (id: string): string => `kq-${id}`;
/** What starts what we asked for: a centre may greet with its own text before it. */
export const BEGIN = "@@kinquiria";

/** Where the packed environments of a computer are, in the folder of the application there. */
export const environmentsIn = (folder: string): string => `${folder}/environments`;
/** The folder of one, for `sh`: each kind of processor has its own. */
const environmentAt = (folder: string, lock: string): string =>
  `${quoted(`${environmentsIn(folder)}/${lock}`)}-$(uname -m)`;
export const PACK = "pack.sh";

/** Says the processor, and whether an environment is there, made or packed. */
export const environmentScript = (folder: string, lock: string): string => `echo ${BEGIN}
echo @@environment
uname -m
at=${environmentAt(folder, lock)}
if [ -e "$at/ready/env/bin/python" ] || [ -s "$at/${PACK}" ]; then echo there; fi
`;
/** Takes a pack that arrives by `tar`. It has its name only when all of it is there. */
export const takePack = (folder: string, lock: string): string =>
  `at=${environmentAt(folder, lock)} && mkdir -p "$at/arriving.$$" && tar -xzf - -C "$at/arriving.$$" && mv "$at/arriving.$$/${PACK}" "$at/${PACK}" && rmdir "$at/arriving.$$" && echo && echo @@arrived`;
/** Deletes every environment there, and nothing else. */
export function dropEnvironments(folder: string): string {
  if (!/^\/[^\0\n\r]+$/.test(folder)) throw new Error("not a folder");
  const at = quoted(environmentsIn(folder));
  return `echo ${BEGIN}
echo @@environment
rm -rf -- ${at} && [ ! -e ${at} ] && echo gone
`;
}
/**
 * Makes the environment the first time, on the computer that runs the job and not where one enters. Each job that finds none
 * makes it in a folder of its own, since what it installs knows its folder; the first to end leaves it to the others.
 */
const makeEnvironment = (
  id: string,
  folder: string,
  lock: string,
): string => `echo "environment" > "$kq/stage"
env=${environmentAt(folder, lock)}
if [ ! -e "$env/ready/env/bin/python" ]; then
  own="$env/by-${id}"
  mkdir -p "$own/tmp"
  if TMPDIR="$own/tmp" bash "$env/${PACK}" --quiet --output-directory "$own" && [ -e "$own/env/bin/python" ]; then
    ln -sn "by-${id}" "$env/ready" 2>/dev/null
    if [ "$(readlink "$env/ready")" = "by-${id}" ]; then
      rm -rf "$own/tmp" "$env/${PACK}"
      find "$env" -maxdepth 1 -name 'by-*' ! -name "by-${id}" -mtime +2 -exec rm -rf {} +
    else rm -rf "$own"; fi
  elif [ ! -e "$env/ready/env/bin/python" ]; then
    rm -rf "$own"
    echo "environment 1" > "$kq/stage"; exit 1
  else rm -rf "$own"; fi
fi
`;

/** What runs of a job, from its folder `work`. */
export interface Work {
  /** The lines of the person before it. */
  readonly before: string;
  readonly file: string;
  readonly args: readonly string[];
  /** The folder it runs in, inside of `work`. */
  readonly runsIn: string;
  /** The packed environment it runs with, and the folder of the application there; without one, the Python of there. */
  readonly environment?: { readonly id: string; readonly folder: string; readonly lock: string };
}
const MEASURE = `import resource, subprocess, sys
code = subprocess.call(sys.argv[2:])
used = resource.getrusage(resource.RUSAGE_CHILDREN)
open(sys.argv[1], "w").write("%d %d" % (used.ru_maxrss, used.ru_utime + used.ru_stime))
sys.exit(code if code >= 0 else 128 - code)`;

/** The lines before and the script, in the folder of a job. `limit`: nobody else ends it when its time is over. */
export function runScript(
  ask: Work & {
    /** Without one, it is where the script begins. */
    readonly folder?: string;
    readonly limit?: number;
    /** Writes the most memory and the processor time that it used in `used`: there is nobody else to say it. */
    readonly measured?: boolean;
  },
): string {
  return `kq=${ask.folder === undefined ? '"$PWD"' : quoted(ask.folder)}
${ask.environment === undefined ? "" : makeEnvironment(ask.environment.id, ask.environment.folder, ask.environment.lock)}echo "before" > "$kq/stage"
{
${ask.before.trim() === "" ? ":" : ask.before}
}
code=$?
if [ $code -ne 0 ]; then echo "before $code" > "$kq/stage"; exit $code; fi
${
  ask.environment === undefined
    ? "python=$(command -v python3 || command -v python)"
    : `unset PYTHONPATH PYTHONHOME
. "$env/ready/activate.sh"
python="$env/ready/env/bin/python"`
}
if [ -z "$python" ]; then echo "There is no Python here: write the lines that load it."; echo "before 127" > "$kq/stage"; exit 127; fi
"$python" -c 'import platform; print(platform.python_version())' > "$kq/python" 2>/dev/null
export OMP_NUM_THREADS=\${OMP_NUM_THREADS:-\${SLURM_CPUS_PER_TASK:-$(nproc)}} MPLBACKEND=Agg PYTHONUNBUFFERED=1
cd "$kq/work"${ask.runsIn === "" ? "" : `/${quoted(ask.runsIn)}`} || exit 1
echo "script" > "$kq/stage"
${ask.measured === true ? `"$python" -c ${quoted(MEASURE)} "$kq/used" ` : ""}${ask.limit === undefined ? "" : `timeout -k 60 ${ask.limit} `}"$python" "$kq/work/"${[ask.file, ...ask.args].map(quoted).join(" ")}
code=$?
echo "script $code" > "$kq/stage"
exit $code
`;
}

/** Where a session writes how to attach to it. */
export const OPENED = "opened";
/** Waits for a session to open, `seconds` at the most. `alive` says, in `sh`, `queued` and why, or `begins`; nothing when it ended. */
export const sessionScript = (
  folder: string,
  alive: string,
  seconds: number,
): string => `echo ${BEGIN}
echo @@session
at=${quoted(folder)}
tries=0
while [ ! -s "$at/${OPENED}" ] && [ $tries -lt ${seconds} ]; do
  [ $((tries % 10)) -eq 0 ] && { waits=$(${alive}); [ -z "$waits" ] && break; }
  sleep 1; tries=$((tries + 1))
done
if [ -s "$at/${OPENED}" ]; then echo open; elif [ -n "$waits" ]; then echo "waits $waits"; else
  echo ended; tail -c 2000 "$at/out.txt" 2>/dev/null; fi
`;
export function sessionOf(lines: readonly string[] | undefined): SessionThere {
  const [first = "", ...rest] = lines ?? [];
  if (first === "open") return { state: "open" };
  // What has its place waits for nobody: it loads what it needs.
  if (first.startsWith("waits "))
    return { state: "waits", why: /^waits queued (.*)$/.exec(first)?.[1]?.trim() ?? "" };
  return { state: "ended", said: rest.join("\n").trim() };
}
/** Attaches to a session, on the computer where it is. */
export const joinLine = (folder: string): string =>
  `{ read -r py; read -r at; read -r libs; } < ${quoted(`${folder}/${OPENED}`)}; [ -n "$libs" ] && export LD_LIBRARY_PATH="$libs"; exec "$py" ${quoted(`${folder}/work/kernel_host.py`)} attach "$at"`;

/** Makes the folder of the work, and says whether it can be written. */
export const folderScript = (folder: string): string => `echo ${BEGIN}
echo @@folder
mkdir -p -- ${quoted(folder)} && [ -w ${quoted(folder)} ] && echo yes
`;

const MOST_PRINTED = 200_000;
/** How far each job came, what it printed and the files of its folder. */
export const foldersPart = (
  ours: readonly { readonly id: string; readonly folder: string }[],
): string =>
  ours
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
    .join("\n");

/** What the folder of the application there holds. */
export const usedPart = (measured: string | undefined): string =>
  measured === undefined
    ? ""
    : `echo @@used\ndu -sk ${quoted(measured)} 2>/dev/null | cut -f1
echo @@environments
du -sk ${quoted(environmentsIn(measured))} 2>/dev/null | cut -f1
echo @@space
df -Pk ${quoted(measured)} 2>/dev/null | tail -n 1 | awk '{ print "disk", $2, $4 }'
command -v lfs >/dev/null && timeout 10 lfs quota -q -u "$(id -un)" ${quoted(measured)} 2>/dev/null | tr '\\n' ' ' | awk '{ sub(/\\*/, "", $2); print "account", ($4 > 0 ? $4 : $3), $2 }'`;

/** What is free where a folder is: of the disk, or what the account may still use when that is less. */
export interface Space {
  readonly free: number;
  readonly total: number;
  /** It is the part of the account, and not the whole disk. */
  readonly own: boolean;
}
export function spaceOf(lines: readonly string[] | undefined): Space | undefined {
  const read = (kind: string) => {
    const [, total, other] = lines?.find((line) => line.startsWith(`${kind} `))?.split(" ") ?? [];
    return Number(total) > 0 && Number(other) >= 0
      ? { total: Number(total) * 1024, other: Number(other) * 1024 }
      : undefined;
  };
  const disk = read("disk");
  const account = read("account");
  const left = account === undefined ? undefined : Math.max(0, account.total - account.other);
  if (account !== undefined && left !== undefined && (disk === undefined || left <= disk.other))
    return { free: left, total: account.total, own: true };
  return disk === undefined ? undefined : { free: disk.other, total: disk.total, own: false };
}

/** Deletes the folder of one job, and nothing that is not named as one. */
export function discardScript(id: string, folder: string): string {
  if (!/^J-[0-9a-f]{8}$/.test(id) || !folder.startsWith("/") || !folder.endsWith(`/${id}`))
    throw new Error("only the folder of a job is deleted");
  return `echo ${BEGIN}
echo @@folder
rm -rf -- ${quoted(folder)} && [ ! -e ${quoted(folder)} ] && echo gone
`;
}

/** Says a folder where the work can go. */
export const placePart = `echo @@folder
for place in "$SCRATCH" "/scratch/$(id -gn)/$(id -un)" "/scratch/$(id -un)" "$WORK" "$HOME"; do
  if [ -n "$place" ] && [ -d "$place" ] && [ -w "$place" ]; then echo "$place/kinquiria"; break; fi
done`;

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
      /^@@(version|run|folder|environments?|machine|clock|used|queues|limits|jobs|ended|stop|session|act|again|look|modules|words|past|read|space|(?:run|stage|printed|files) J-[0-9a-f]{8})$/.exec(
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
  /** Of a computer with no queue: what is in use now, by anybody. */
  readonly busyCores?: number;
  readonly freeMemoryGb?: number;
}

export interface QueuedJob {
  readonly number: string;
  /** As the queue names it: of a list, with its tasks. */
  readonly id?: string;
  /** What tells it from another that had the same number. */
  readonly mark?: string;
  readonly name: string;
  readonly state: "waiting" | "running";
  readonly queue: string;
  /** How long it has run, or has waited. */
  readonly seconds: number;
  readonly maxSeconds?: number;
  /** Why it waits, as Slurm says it. */
  readonly reason?: string;
  readonly node?: string;
  /** When it is expected to start, if the queue says it. */
  readonly begins?: string;
}

export const WHY = [
  "memory",
  "time",
  "node",
  "environment",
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

export interface StageRead {
  readonly part?: "environment" | "before" | "script";
  readonly code?: number;
  readonly python?: string;
}
export function stageOf(lines: readonly string[] | undefined): StageRead {
  const [first = "", python] = lines ?? [];
  const found = /^(environment|before|script)(?: (\d+))?$/.exec(first.trim());
  if (found === null) return {};
  return {
    part: found[1] as "environment" | "before" | "script",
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
