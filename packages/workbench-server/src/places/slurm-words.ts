/** What a batch script of Slurm can ask for, and what this cluster has of it, for the editor (ADR-0108, decision 19). */
import { timeOf } from "../batch-time.js";
import { toSay } from "../errors.js";
import type { BatchOption, QueueWords } from "../folders-methods.js";
import { queuesOf, queuesPart } from "../slurm.js";
import type { ScriptWords } from "./place-queue.js";

/** `write` ends where its value begins. In the order in which a person fills a script. */
const OPTIONS: readonly BatchOption[] = [
  { write: "--job-name=", also: ["-J "], about: toSay("Its name in the queue.") },
  { write: "--partition=", also: ["-p "], about: toSay("The queue it goes to."), value: "queue" },
  {
    write: "--time=",
    also: ["-t "],
    about: toSay("The longest it may take, and then it is stopped."),
    value: "time",
  },
  {
    write: "--account=",
    also: ["-A "],
    about: toSay("Whose hours it uses."),
    value: "account",
  },
  { write: "--nodes=", also: ["-N "], about: toSay("How many nodes.") },
  {
    write: "--ntasks=",
    also: ["-n "],
    about: toSay("How many processes in all (MPI)."),
  },
  { write: "--ntasks-per-node=", also: [], about: toSay("How many processes in each node.") },
  {
    write: "--cpus-per-task=",
    also: ["-c "],
    about: toSay("How many cores for each process."),
    value: "cores",
  },
  { write: "--mem=", also: [], about: toSay("The memory in each node, as 16G.") },
  { write: "--mem-per-cpu=", also: [], about: toSay("The memory for each core, as 4G.") },
  { write: "--gres=", also: [], about: toSay("Its graphics cards in each node."), value: "gpus" },
  {
    write: "--output=",
    also: ["-o "],
    about: toSay("Where it prints: %x its name, %j its number."),
    offers: ["%x-%j.out"],
  },
  {
    write: "--error=",
    also: ["-e "],
    about: toSay("Where its errors go, if apart."),
    offers: ["%x-%j.err"],
  },
  {
    write: "--array=",
    also: ["-a "],
    about: toSay("Once for each number, as 1-10."),
  },
  {
    write: "--dependency=",
    also: ["-d "],
    about: toSay("The jobs that have to end before it."),
    offers: ["afterok:", "afterany:"],
  },
  { write: "--exclusive", also: [], about: toSay("Nobody else has work in its nodes.") },
  {
    write: "--mail-type=",
    also: [],
    about: toSay("When it writes you an email."),
    offers: ["END", "FAIL", "ALL"],
  },
  { write: "--mail-user=", also: [], about: toSay("The address of that email.") },
  { write: "--chdir=", also: ["-D "], about: toSay("The folder it runs in.") },
  { write: "--constraint=", also: ["-C "], about: toSay("Only nodes that have this.") },
  { write: "--no-requeue", also: [], about: toSay("Not begun again if its node fails.") },
];
const HOUR = 3600;
const plain = (seconds: number): string => timeOf(seconds).replace(/^0-/, "");

export const slurmWords: ScriptWords = {
  ask: `${queuesPart()}
echo @@words
sacctmgr -nP show assoc where user="$(id -un)" format=account 2>/dev/null | sed 's/^/account|/' | sort -u
sinfo -h -o 'cards|%R|%G' 2>/dev/null | sort -u
sinfo -h -o 'first|%P' 2>/dev/null | grep '[*]$' | head -n 1`,
  read(parts): QueueWords {
    const lines = (parts.get("words") ?? []).map((line) => line.split("|"));
    const of = (kind: string) => lines.filter(([first]) => first === kind);
    const queues = queuesOf(parts).map(({ name, cores, memoryGb, gpus, maxSeconds }) => ({
      name,
      cores,
      memoryGb,
      gpus,
      ...(maxSeconds === undefined ? {} : { maxSeconds, longest: plain(maxSeconds) }),
    }));
    const cards = of("cards").flatMap(([, queue = "", all = ""]) =>
      queues.some(({ name }) => name === queue)
        ? all.split(",").flatMap((one) => {
            const found = /^(gpu(?::[\w.-]+)?):(\d+)/.exec(one);
            return found === null
              ? []
              : [{ queue, write: `${found[1]}:1`, most: Number(found[2]) }];
          })
        : [],
    );
    const first = of("first")[0]?.[1]?.replace(/\*$/, "");
    return {
      mark: "#SBATCH",
      options: [...OPTIONS],
      queues,
      accounts: of("account").flatMap(([, name = ""]) => (name === "" ? [] : [name])),
      cards,
      ...(first !== undefined && queues.some(({ name }) => name === first) ? { first } : {}),
    };
  },
  begin({ words, name, modules, before }) {
    const queue = words.queues.find((one) => one.name === words.first) ?? words.queues[0];
    const time = plain(Math.min(HOUR, queue?.maxSeconds ?? HOUR));
    const asks = [
      `--job-name=${name.replace(/[^\w.-]+/g, "-")}`,
      ...(queue === undefined ? [] : [`--partition=${queue.name}`]),
      `--time=${time}`,
      "--ntasks=1",
      "--cpus-per-task=1",
      "--output=%x-%j.out",
    ];
    const lines = [
      ...(modules.length === 0 ? [] : [`module load ${modules.join(" ")}`]),
      ...(before.trim() === "" ? [] : [before.trim()]),
    ];
    return `#!/bin/bash\n${asks.map((ask) => `#SBATCH ${ask}\n`).join("")}\n${
      lines.length === 0 ? "" : `${lines.join("\n")}\n\n`
    }srun `;
  },
};
