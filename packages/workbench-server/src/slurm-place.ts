/** A cluster with Slurm, by the `ssh` of this computer (ADR-0087). Its texts and how its answers are read are in `slurm.ts`. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { refusal } from "./errors.js";
import type { FarPlace } from "./far-place.js";
import { joinLine, quoted, sessionOf, sessionScript } from "./far-script.js";
import { lastWords, type RemoteShell } from "./remote-shell.js";
import {
  askScript,
  endedOf,
  isNumber,
  jobScript,
  jobsOf,
  lookScript,
  queuesOf,
  stopScript,
  waitsThere,
} from "./slurm.js";
import { answerOf, filesBySsh, foldersOf } from "./ssh-asks.js";

export function slurmPlace(shell: RemoteShell): FarPlace {
  return {
    ...filesBySsh(shell),
    async look(name, signal) {
      const parts = await answerOf(shell, name, lookScript, signal);
      const version = /^slurm\S*\s+(\d+(?:\.\d+)*)/.exec(parts.get("version")?.[0] ?? "")?.[1];
      if (version === undefined) return undefined;
      return { version, folder: parts.get("folder")?.[0]?.trim() ?? "", queues: queuesOf(parts) };
    },
    async ask(name, ours, now, measured, signal) {
      const parts = await answerOf(
        shell,
        name,
        askScript(
          ours.map(({ job: { id, number }, folder }) => ({
            id,
            folder,
            ...(number === undefined ? {} : { number }),
          })),
          true,
          measured,
        ),
        signal,
      );
      if (!parts.has("ended")) throw refusal("rejected", "{name} does not answer.", { name });
      const { byNumber, numberOf } = endedOf(parts);
      return {
        queues: queuesOf(parts),
        jobs: jobsOf(parts, now),
        ended: byNumber,
        numberOf,
        ...foldersOf(parts),
      };
    },
    async deliver(name, { job, folder, packs, own, file, args, runsIn, environment }, signal) {
      const script = `.kq-${job.id}.sh`;
      writeFileSync(
        join(own, script),
        jobScript({
          id: job.id,
          folder,
          queue: job.queue,
          maxSeconds: job.maxSeconds,
          cores: job.cores,
          memoryGb: job.memoryGb,
          gpus: job.gpus,
          before: job.before.replaceAll("\r", ""),
          file,
          args,
          runsIn,
          ...(environment === undefined ? {} : { environment }),
        }),
      );
      const there = quoted(folder);
      const answer = await shell.send(
        name,
        [{ from: own, files: [script] }, ...packs],
        `mkdir -p ${there}/work && tar -xf - -C ${there}/work && cd ${there} && mv work/${script} job.sh && echo && echo @@sent && sbatch --parsable job.sh`,
        signal,
      );
      const lines = answer.out.split("\n");
      const number = lines[lines.lastIndexOf("@@sent") + 1]?.split(";")[0]?.trim() ?? "";
      if (lines.includes("@@sent") && isNumber(number)) return { number };
      // With no answer at all it may be there.
      if (answer.code === 255 || answer.code === null) return undefined;
      return { refused: lastWords(answer).replace(/sbatch: error: /g, "") || "?" };
    },
    session: {
      look: async (name, id, number, folder, seconds, signal) =>
        sessionOf(
          (
            await answerOf(
              shell,
              name,
              sessionScript(folder, waitsThere(id, number), seconds),
              signal,
            )
          ).get("session"),
        ),
      // Inside of its own job, on its node: `--overlap` uses what the job already has.
      join: (name, number, folder, signal) =>
        shell.join(
          name,
          `exec srun --jobid=${number} --overlap --ntasks=1 --quiet sh -c ${quoted(joinLine(folder))}`,
          signal,
        ),
    },
    stop: async (name, { id }, number, _folder, signal) =>
      (await answerOf(shell, name, stopScript(id, number), signal)).get("stop")?.[0] === "stopped",
  };
}
