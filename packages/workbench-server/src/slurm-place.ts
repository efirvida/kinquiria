/** A cluster with Slurm, by the `ssh` of this computer (ADR-0087). Its texts and how its answers are read are in `slurm.ts`. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { refusal } from "./errors.js";
import type { FarPlace } from "./far-place.js";
import { isHost, lastWords, type RemoteAnswer, type RemoteShell } from "./remote-shell.js";
import {
  askScript,
  endedOf,
  filesOf,
  folderScript,
  isNumber,
  jobScript,
  jobsOf,
  lookScript,
  partsOf,
  queuesOf,
  quoted,
  stageOf,
  stopScript,
} from "./slurm.js";

export function slurmPlace(shell: RemoteShell): FarPlace {
  /** Runs a text there and answers its parts, or says what `ssh` said. */
  async function answerOf(
    name: string,
    script: string,
    signal: AbortSignal,
  ): Promise<Map<string, string[]>> {
    let answer: RemoteAnswer;
    try {
      answer = await shell.run(name, script, signal);
    } catch (error) {
      if (signal.aborted) throw error;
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
  return {
    mostSentBytes: 2 * 1024 ** 3,
    async look(name, signal) {
      if (!isHost(name))
        throw refusal("rejected", "Write only what goes after ssh: a name, or user@computer.");
      const parts = await answerOf(name, lookScript, signal);
      const version = /^slurm\S*\s+(\d+(?:\.\d+)*)/.exec(parts.get("version")?.[0] ?? "")?.[1];
      if (version === undefined)
        throw refusal("rejected", "{name} answers, and it has no Slurm.", { name });
      return { version, folder: parts.get("folder")?.[0]?.trim() ?? "", queues: queuesOf(parts) };
    },
    makeFolder: async (name, folder, signal) =>
      (await answerOf(name, folderScript(folder), signal)).get("folder")?.[0] === "yes",
    async ask(name, ours, now, measured, signal) {
      const parts = await answerOf(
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
      const kilobytes = Number(parts.get("used")?.[0]);
      return {
        queues: queuesOf(parts),
        jobs: jobsOf(parts, now),
        ended: byNumber,
        numberOf,
        stage: (id) => stageOf(parts.get(`stage ${id}`)),
        printed: (id) => (parts.get(`printed ${id}`) ?? []).join("\n").replace(/\n$/, ""),
        files: (id) => filesOf(parts.get(`files ${id}`)),
        ...(kilobytes > 0 ? { bytes: kilobytes * 1024 } : {}),
      };
    },
    async deliver(name, { job, folder, packs, own, file, args, runsIn }, signal) {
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
    stop: async (name, { id }, number, signal) =>
      (await answerOf(name, stopScript(id, number), signal)).get("stop")?.[0] === "stopped",
    async bring(name, _job, folder, paths, into, signal) {
      const answer = await shell.bring(
        name,
        `cd ${quoted(folder)}/work && tar -cf - -- ${paths.map((path) => quoted(`./${path}`)).join(" ")}`,
        into,
        signal,
      );
      return answer.code === 0 ? undefined : lastWords(answer) || "?";
    },
  };
}
