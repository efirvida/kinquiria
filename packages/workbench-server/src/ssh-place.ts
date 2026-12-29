/**
 * A computer by SSH with no queue, such as a workstation of the laboratory (ADR-0087 decision 2). A job starts at once and
 * goes on with nobody connected; all that is known of it is in its folder, which says the process, when it began, and with
 * what it ended. A number of process is used again, so ours is the one that also began at the instant written down.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FarJob } from "./computers-methods.js";
import { refusal } from "./errors.js";
import type { FarPlace } from "./far-place.js";
import {
  BEGIN,
  type Ended,
  foldersPart,
  joinLine,
  nameThere,
  placePart,
  type Queue,
  type QueuedJob,
  quoted,
  runScript,
  sessionOf,
  sessionScript,
  usedPart,
  type Why,
} from "./far-script.js";
import { lastWords, type RemoteShell } from "./remote-shell.js";
import { answerOf, filesBySsh, foldersOf, type Parts } from "./ssh-asks.js";

/** What its jobs have in the place of the name of a queue. */
export const NO_QUEUE = "no-queue";

const machinePart = `echo @@machine
uname -s
(. /etc/os-release && echo "$PRETTY_NAME") 2>/dev/null || uname -sr
nproc
awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} END{print t, a}' /proc/meminfo
cut -d' ' -f1 /proc/loadavg
nvidia-smi -L 2>/dev/null | grep -c '^GPU'
for one in bash setsid timeout tar awk; do command -v $one > /dev/null || echo "$one"; done
`;
const lookScript = `echo ${BEGIN}
${placePart}
${machinePart}`;

/** When a process began, as the kernel counts it: with the number, no other has it until the computer starts again. Nothing of one that ended and that its parent has not taken yet. */
const BORN = `born() { sed 's/.*) //; /^Z/d' "/proc/$1/stat" 2>/dev/null | cut -d' ' -f20; }
boot=$(cat /proc/sys/kernel/random/boot_id)
`;
/** Reads the folder of a job: `how` is `alive`, `stopped` from here, `ended`, `gone`, or `restarted` with the computer. */
const HOW = `${BORN}how() {
  pid=; read -r pid began on at 2>/dev/null < "$1/process" || return
  if [ -s "$1/ended" ]; then how=ended
  elif [ "$on" != "$boot" ]; then how=restarted
  elif [ -n "$began" ] && [ "$(born "$pid")" = "$began" ]; then how=alive
  else how=gone; fi
}
`;
function askScript(
  ours: readonly { readonly id: string; readonly folder: string }[],
  measured: string | undefined,
): string {
  return `${HOW}echo ${BEGIN}
echo @@clock
date +%s
${ours
  .map(({ id, folder }) => {
    const at = quoted(folder);
    return `echo @@run ${id}
how ${at}
if [ -n "$pid" ]; then
  stop=no; [ -e ${at}/stopped ] && stop=yes
  echo "$how $pid $at $stop $(stat -c %Y ${at}/out.txt 2>/dev/null)"
  echo "ended $(cat ${at}/ended 2>/dev/null)"
  echo "used $(cat ${at}/used 2>/dev/null)"
fi`;
  })
  .join("\n")}
${foldersPart(ours)}
${machinePart}${usedPart(measured)}`;
}

/** Ends what a job started, which is all of its session, and only while its process is still ours. */
const stopScript = (folder: string, number: string): string => `${HOW}echo ${BEGIN}
echo @@stop
how ${quoted(folder)}
if [ "$how" = alive ] && [ "$pid" = ${quoted(number)} ]; then
  touch ${quoted(folder)}/stopped
  all() { cat /proc/[0-9]*/stat 2>/dev/null | awk -v s="$pid" '{ id = $1; sub(/.*\\) /, ""); if ($4 == s && $1 != "Z") print id }'; }
  kill $(all) 2>/dev/null
  tries=0
  while [ -n "$(all)" ] && [ $tries -lt 25 ]; do sleep 0.2; tries=$((tries + 1)); done
  [ -n "$(all)" ] && kill -9 $(all) 2>/dev/null
  echo stopped
else echo other; fi
`;

/** What goes on there: it writes down who it is, runs the job, and writes with what it ended. */
const watchScript = (id: string, folder: string, cores: number): string => `#!/bin/bash
# ${nameThere(id)}
cd ${quoted(folder)} || exit 1
${BORN}killed() { awk '$1 == "oom_kill" { print $2 }' /proc/vmstat; }
echo "$$ $(born $$) $boot $(date +%s)" > process.new && mv process.new process
before=$(killed)
export OMP_NUM_THREADS=${cores}
bash run.sh
code=$?
echo "$code $(date +%s) $(($(killed) - before))" > ended.new && mv ended.new ended
`;

const whole = (text: string | undefined): number => Math.floor(Number(text)) || 0;

interface Machine {
  readonly system: string;
  readonly queue: Queue;
  /** The programs that it needs and has not. */
  readonly missing: readonly string[];
}
function machineOf(parts: Parts): Machine | undefined {
  const [kernel, system = "", cores, memory = "", load, gpus, ...missing] =
    parts.get("machine") ?? [];
  if (kernel !== "Linux") return undefined;
  const [total, free] = memory.split(" ").map((one) => Math.floor(Number(one) / 1024 ** 2) || 0);
  const all = Math.max(1, whole(cores));
  return {
    system: system.trim() || kernel,
    missing: missing.filter((one) => one !== ""),
    queue: {
      name: NO_QUEUE,
      freeNodes: 0,
      cores: all,
      memoryGb: total ?? 0,
      gpus: whole(gpus),
      busyCores: Math.min(all, Math.round(Number(load)) || 0),
      freeMemoryGb: free ?? 0,
    },
  };
}

/** What the folder of a job says of its process. */
function processOf(
  job: FarJob,
  lines: readonly string[] | undefined,
  clock: number,
): { readonly number: string; readonly live?: QueuedJob; readonly ended?: Ended } | undefined {
  const [how, number, began, stopped, wrote] = (lines?.[0] ?? "").split(" ");
  if (how === undefined || number === undefined || number === "") return undefined;
  const since = Number(began) || clock;
  if (how === "alive")
    return {
      number,
      live: {
        number,
        name: nameThere(job.id),
        state: "running",
        queue: NO_QUEUE,
        seconds: Math.max(0, clock - since),
        maxSeconds: job.maxSeconds,
      },
    };
  const [, code, at, kills] = (lines?.[1] ?? "").split(" ");
  const [, peak, cpu] = (lines?.[2] ?? "").split(" ");
  // One that wrote no end was ended by somebody: the last thing it printed is the nearest that is known.
  const end = Number(at) || Number(wrote) || clock;
  // The clock there is read in whole seconds: less than one is said as one, and not as nothing.
  const seconds = Math.max(1, end - since);
  const exitCode = code === undefined || code === "" ? undefined : Number(code);
  const why: Why | undefined =
    exitCode === 0
      ? undefined
      : stopped === "yes"
        ? "cancelled"
        : how === "restarted"
          ? "node"
          : exitCode === undefined
            ? "cancelled"
            : exitCode === 124 || (exitCode === 137 && seconds >= job.maxSeconds)
              ? "time"
              : exitCode === 137 && Number(kills) > 0
                ? "memory"
                : "script";
  return {
    number,
    ended: {
      number,
      ok: why === undefined,
      ...(why === undefined ? {} : { why }),
      ...(exitCode === undefined ? {} : { exitCode }),
      seconds,
      endedAt: new Date(end * 1000).toISOString(),
      ...(Number(peak) > 0 ? { peakRssKb: Number(peak) } : {}),
      ...(peak === undefined || peak === "" ? {} : { cpuSeconds: Number(cpu) || 0 }),
    },
  };
}

export function sshPlace(shell: RemoteShell): FarPlace {
  return {
    ...filesBySsh(shell),
    async look(name, signal) {
      const parts = await answerOf(shell, name, lookScript, signal);
      const machine = machineOf(parts);
      if (machine === undefined)
        throw refusal("rejected", "{name} answers, and it does not have Linux.", { name });
      if (machine.missing.length > 0)
        throw refusal("rejected", "{name} answers, and it does not have {programs}.", {
          name,
          programs: machine.missing.join(", "),
        });
      return {
        version: machine.system,
        folder: parts.get("folder")?.[0]?.trim() ?? "",
        queues: [machine.queue],
      };
    },
    async ask(name, ours, now, measured, signal) {
      const parts = await answerOf(
        shell,
        name,
        askScript(
          ours.map(({ job: { id }, folder }) => ({ id, folder })),
          measured,
        ),
        signal,
      );
      const machine = machineOf(parts);
      if (machine === undefined) throw refusal("rejected", "{name} does not answer.", { name });
      const clock = Number(parts.get("clock")?.[0]) || now.getTime() / 1000;
      const jobs: QueuedJob[] = [];
      const ended = new Map<string, Ended>();
      const numberOf = new Map<string, string>();
      for (const { job } of ours) {
        const found = processOf(job, parts.get(`run ${job.id}`), clock);
        if (found === undefined) continue;
        numberOf.set(nameThere(job.id), found.number);
        if (found.live !== undefined) jobs.push(found.live);
        if (found.ended !== undefined) ended.set(found.number, found.ended);
      }
      return { queues: [machine.queue], jobs, ended, numberOf, ...foldersOf(parts) };
    },
    async deliver(name, { job, folder, packs, own, file, args, runsIn, environment }, signal) {
      const [watch, run] = [`.kq-${job.id}.sh`, `.kq-${job.id}-run.sh`];
      writeFileSync(join(own, watch), watchScript(job.id, folder, job.cores));
      writeFileSync(
        join(own, run),
        runScript({
          before: job.before.replaceAll("\r", ""),
          file,
          args,
          runsIn,
          folder,
          limit: job.maxSeconds,
          measured: true,
          ...(environment === undefined ? {} : { environment }),
        }),
      );
      const there = quoted(folder);
      const answer = await shell.send(
        name,
        [{ from: own, files: [watch, run] }, ...packs],
        `mkdir -p ${there}/work && tar -xf - -C ${there}/work && cd ${there} && mv work/${watch} job.sh && mv work/${run} run.sh && { setsid bash job.sh > out.txt 2>&1 < /dev/null & tries=0; while [ ! -s process ] && [ $tries -lt 50 ]; do sleep 0.1; tries=$((tries + 1)); done; echo; echo @@sent; cut -d" " -f1 process; }`,
        signal,
      );
      const lines = answer.out.split("\n");
      const number = lines[lines.lastIndexOf("@@sent") + 1]?.trim() ?? "";
      if (lines.includes("@@sent") && /^\d+$/.test(number)) return { number };
      // With no answer at all it may be there.
      if (answer.code === 255 || answer.code === null) return undefined;
      return { refused: lastWords(answer) || "?" };
    },
    session: {
      look: async (name, _id, _number, folder, signal) =>
        sessionOf(
          (
            await answerOf(
              shell,
              name,
              `${HOW}${sessionScript(folder, `how ${quoted(folder)}; [ "$how" = alive ] && echo starting`)}`,
              signal,
            )
          ).get("session"),
        ),
      join: (name, _number, folder, signal) => shell.join(name, joinLine(folder), signal),
    },
    stop: async (name, _job, number, folder, signal) =>
      (await answerOf(shell, name, stopScript(folder, number), signal)).get("stop")?.[0] ===
      "stopped",
  };
}
