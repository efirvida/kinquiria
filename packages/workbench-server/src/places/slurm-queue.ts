/** Slurm, for what is run in a folder (ADR-0108, decision 15). A person has other jobs on the account: what ends one names it. */

import { secondsOf } from "../batch-time.js";
import { quoted } from "../far-script.js";
import { whyOf } from "../slurm.js";
import type { BatchQueue, JobThere, RunSaid } from "./place-runs.js";
import { word } from "./run-lines.js";

const numberOf = ({ number }: JobThere): string => {
  if (!/^\d+$/.test(number)) throw new Error("a job is named by its number");
  return number;
};
/** Of a list of jobs, one line has all its tasks: what goes on in any of them goes on. */
const ALIVE = ["RUNNING", "COMPLETING", "CONFIGURING", "SUSPENDED", "STOPPED", "SIGNALING"];
const WAITS = ["PENDING", "REQUEUED", "REQUEUE_HOLD", "SPECIAL_EXIT", "RESV_DEL_HOLD"];

export const slurmQueue: BatchQueue = {
  lineOf: (path, text) =>
    /\.(slurm|sbatch)$/i.test(path) || /^#SBATCH\s/m.test(text)
      ? `sbatch ${word(path)}`
      : undefined,
  takes: (line) => /(^|[\s;&|(])sbatch(\s|$)/.test(line),
  numbersIn: (printed) => [
    ...new Set(
      [...printed.matchAll(/^Submitted batch job (\d+)/gm)].map(([, number = ""]) => number),
    ),
  ],
  ask: (jobs) => `squeue -h -u "$(id -un)" -o 'queue|%F|%T|%M|%r|%V|%j' || echo silent
sacct -nPX -j ${jobs.map(numberOf).join(",")} --format=JobID%40,State,ExitCode,ElapsedRaw 2>/dev/null | sed 's/^/ended|/'
${jobs
  .map((job) => {
    const number = numberOf(job);
    const known = job.out !== undefined;
    return `out=${known ? quoted(job.out ?? "") : ""} err=${known ? quoted(job.err ?? "") : ""}
${
  known
    ? ""
    : `said=$(scontrol show job ${number} 2>/dev/null)
out=$(printf '%s\\n' "$said" | sed -n 's/^ *StdOut=//p' | head -n 1) err=$(printf '%s\\n' "$said" | sed -n 's/^ *StdErr=//p' | head -n 1)
`
}[ -n "$out" ] && file ${job.id} out "$out"
[ -n "$err" ] && [ "$err" != "$out" ] && file ${job.id} err "$err"`;
  })
  .join("\n")}`,
  read(jobs, lines) {
    const found = new Map<string, RunSaid>();
    for (const job of jobs) {
      const queued = lines
        .filter((line) => line.startsWith(`queue|${job.number}|`))
        .map((line) => line.split("|"))
        // A number is used again after some time: another job is not this one.
        .filter(([, , , , , sent, ...name]) =>
          [undefined, `${sent}|${name.join("|")}`].includes(job.mark),
        );
      const first = queued.find(([, , state = ""]) => ALIVE.includes(state)) ?? queued[0];
      if (first !== undefined) {
        const [, , state = "", used = "", reason = "", sent, ...name] = first;
        const waits = WAITS.includes(state);
        found.set(job.id, {
          state: waits ? "waiting" : "running",
          ...(waits ? {} : { seconds: secondsOf(used) ?? 0 }),
          ...(waits && reason !== "" && reason !== "None" ? { reason } : {}),
          mark: `${sent}|${name.join("|")}`,
        });
        continue;
      }
      const ended = lines
        .filter((line) => new RegExp(`^ended\\|\\s*${job.number}(_|\\+|\\|)`).test(line))
        .map((line) => line.split("|"));
      if (ended.length === 0) continue;
      // The accounts can be behind the queue: what they say that goes on is not an end.
      if (
        ended.some(([, , state = ""]) => [...ALIVE, ...WAITS].includes(state.split(" ")[0] ?? ""))
      )
        continue;
      const bad = ended.find(([, , state]) => state !== "COMPLETED");
      const why = whyOf(bad?.[2]?.split(" ")[0] ?? "COMPLETED");
      const code = Number(bad?.[3]?.split(":")[0]);
      found.set(job.id, {
        state: why === undefined ? "finished" : why === "cancelled" ? "stopped" : "failed",
        ...(why === undefined ? {} : { why }),
        ...(bad !== undefined && Number.isInteger(code) ? { exitCode: code } : {}),
        seconds: Math.max(...ended.map(([, , , , seconds]) => Number(seconds) || 0)),
      });
    }
    return found;
  },
  stop(job) {
    const number = numberOf(job);
    if (job.mark === undefined) throw new Error("a job is ended when it is known which one it is");
    return `if [ "$(squeue -h -j ${number} -o '%V|%j' 2>/dev/null | head -n 1)" = ${quoted(job.mark)} ]; then scancel ${number} && echo stopped; fi`;
  },
};
