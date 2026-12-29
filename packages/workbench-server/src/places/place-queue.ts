/**
 * What a person does with the jobs of their account in a system of queues (ADR-0108, decisions 18 and 19): it says how one
 * is, holds it, lets it go, changes what it asks for, ends it or sends it again. Another system of queues is another
 * `QueueDesk`. A job is always named by its number, and only while it is still the one that was seen.
 */
import { refusal } from "../errors.js";
import { quoted } from "../far-script.js";
import type { QueueWords } from "../folders-methods.js";
import type { RemoteShell } from "../remote-shell.js";
import { answerOf } from "../ssh-asks.js";

/** A job, or some tasks of a list, as the queue names it. */
export interface NamedJob {
  readonly id: string;
  /** What the queue said of it when it was seen: with the number, it is no other. */
  readonly mark: string;
}
export type JobAct =
  | { readonly does: "stop" | "hold" | "release" }
  | { readonly does: "change"; readonly queue?: string; readonly maxSeconds?: number };

/** One that ended, of any work of the account. */
export interface PastJob {
  readonly id: string;
  readonly name: string;
  readonly state: "finished" | "failed" | "stopped";
  readonly why?: "memory" | "time" | "node" | "script";
  readonly exitCode?: number;
  readonly queue: string;
  readonly seconds: number;
  readonly at?: string;
}
/** What is only asked of the one that is looked at. */
export interface JobSeen {
  /** The folder it was sent from. */
  readonly folder?: string;
  readonly script?: string;
  /** The line that sent it. */
  readonly line?: string;
  readonly cores?: number;
  readonly nodes?: number;
  /** As the queue writes it: `16G`. */
  readonly memory?: string;
  readonly gpus?: number;
  readonly node?: string;
  readonly out?: string;
  readonly err?: string;
}

/** The words of the scripts of a queue (decision 19): those of PBS are another one. */
export interface ScriptWords {
  /** Asks what this cluster has. */
  readonly ask: string;
  read(parts: ReadonlyMap<string, readonly string[]>): QueueWords;
  /** A script to be completed. */
  begin(from: {
    readonly words: QueueWords;
    readonly name: string;
    readonly modules: readonly string[];
    readonly before: string;
  }): string;
}

export interface QueueDesk {
  readonly words: ScriptWords;
  isId(id: string): boolean;
  /** Says `done`, `other` when it is not the same, or `said …` with what the queue answers. */
  act(job: NamedJob, act: JobAct): string;
  /** Says those that ended lately. */
  readonly past: string;
  readPast(lines: readonly string[], stamp: (text: string) => string | undefined): PastJob[];
  look(id: string): string;
  readLook(id: string, lines: readonly string[]): JobSeen;
  numbersIn(printed: string): readonly string[];
}

export interface PlaceQueue {
  words(name: string, signal: AbortSignal): Promise<QueueWords>;
  readonly begin: ScriptWords["begin"];
  act(name: string, job: NamedJob, act: JobAct, signal: AbortSignal): Promise<void>;
  past(name: string, signal: AbortSignal): Promise<readonly PastJob[]>;
  look(
    name: string,
    id: string,
    signal: AbortSignal,
  ): Promise<JobSeen & { readonly printed?: string; readonly errors?: string }>;
  /** Runs the line that sends it, in the folder it was sent from, and says its new numbers. */
  again(
    name: string,
    from: { readonly folder: string; readonly line: string; readonly before: string },
    signal: AbortSignal,
  ): Promise<readonly string[]>;
}

const MOST_PRINTED = 64 * 1024;
const begin = (part: string) => `echo @@kinquiria\necho @@${part}\n`;

/** A clock of there writes its time with no zone, so the zone is asked too. */
const stamping = (zone: string | undefined) => {
  const found = /^([+-]\d\d)(\d\d)$/.exec(zone?.trim() ?? "");
  return (text: string): string | undefined =>
    found !== null && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(text)
      ? new Date(`${text}${found[1]}:${found[2]}`).toISOString()
      : undefined;
};

export function queueBySsh(shell: RemoteShell, desk: QueueDesk): PlaceQueue {
  const known = (id: string): string => {
    if (!desk.isId(id)) throw new Error("a job is named by its number");
    return id;
  };
  return {
    async act(name, job, act, signal) {
      known(job.id);
      const said =
        (await answerOf(shell, name, `${begin("act")}${desk.act(job, act)}\n`, signal)).get(
          "act",
        ) ?? [];
      if (said.includes("done")) return;
      if (said.includes("other"))
        throw refusal("rejected", "That job is not in the queue any more, or it is another one.");
      throw refusal("rejected", "The queue did not do it. It says: {said}", {
        said:
          said
            .join(" ")
            .replace(/^said /, "")
            .trim() || "?",
      });
    },
    words: async (name, signal) =>
      desk.words.read(await answerOf(shell, name, `echo @@kinquiria\n${desk.words.ask}\n`, signal)),
    begin: desk.words.begin,
    async past(name, signal) {
      const parts = await answerOf(
        shell,
        name,
        `${begin("clock")}date +%z\necho @@past\n${desk.past}\n`,
        signal,
      );
      return desk.readPast(parts.get("past") ?? [], stamping(parts.get("clock")?.[0]));
    },
    async look(name, id, signal) {
      const parts = await answerOf(
        shell,
        name,
        `tell() { [ -n "$2" ] && [ -r "$2" ] && echo "$1 $(tail -c ${MOST_PRINTED} "$2" | base64 | tr -d '\\n')"; }
${begin("look")}${desk.look(known(id))}
echo @@read
tell out "$out"
[ "$err" != "$out" ] && tell err "$err"
`,
        signal,
      );
      const read = (kind: string): string | undefined => {
        const line = parts.get("read")?.find((one) => one.startsWith(`${kind} `));
        return line === undefined
          ? undefined
          : Buffer.from(line.slice(4), "base64").toString("utf8");
      };
      const printed = read("out");
      const errors = read("err");
      return {
        ...desk.readLook(id, parts.get("look") ?? []),
        ...(printed === undefined ? {} : { printed }),
        ...(errors === undefined ? {} : { errors }),
      };
    },
    async again(name, { folder, line, before }, signal) {
      // As in a terminal of there: with its modules and what the person has set up.
      const text = `cd ${quoted(folder)} || exit 1
{
${before.trim() === "" ? ":" : before.replaceAll("\r", "")}
} > /dev/null || exit 1
${line.replaceAll("\r", "")}
`;
      const parts = await answerOf(
        shell,
        name,
        `${begin("again")}printf %s ${quoted(text)} | bash -l 2>&1\n`,
        signal,
      );
      const said = (parts.get("again") ?? []).join("\n").trim();
      const numbers = desk.numbersIn(said);
      if (numbers.length === 0)
        throw refusal("rejected", "The queue did not take it. It says: {said}", {
          said: said.slice(-500) || "?",
        });
      return numbers;
    },
  };
}
