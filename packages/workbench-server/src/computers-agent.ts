/** What the agent hears of the other computers, and the job that it can propose to the person (ADR-0087). */
import { basename, extname } from "node:path";
import { contentHash } from "@kinquiria/core/content-hash";
import type { ComputersPort } from "@kinquiria/harness";
import type { ComputersList } from "./computers-list.js";
import type { FarJob } from "./computers-methods.js";
import { ACTIVE, type Kept, type Known, type SentFile } from "./computers-state.js";
import { refusal } from "./errors.js";
import type { JobCode } from "./jobs.js";
import type { Methods } from "./methods.js";

/** The agent is told how things are now: an answer older than this is asked again. */
const FRESH_MS = 5_000;

type Sending = Methods["computers.send"]["params"];
type Size = Pick<FarJob, "cores" | "memoryGb" | "gpus">;

/** What it is made with: the same acts that the person has. */
interface AgentPortNeeds {
  readonly list: ComputersList;
  now(): Date;
  knownOf(name: string): Known;
  about(name: string): Methods["computers.read"]["result"];
  load(id: string): Kept | undefined;
  ask(name: string): Promise<void>;
  /** Refuses what cannot be sent. */
  allowed(asked: Omit<Sending, "name" | "before" | "files">): unknown;
  whatItHas(computer: ReturnType<ComputersList["find"]>, asked: Size & Pick<FarJob, "queue">): Size;
  filesToSend(names: readonly string[], computer: string): Promise<SentFile[]>;
  prepare(asked: Sending): Promise<{
    readonly code: JobCode;
    readonly main: string;
    readonly text: string | undefined;
    readonly sent: readonly SentFile[];
  }>;
  inputs(path: string, more: readonly string[]): Promise<{ path: string; bytes: number }[]>;
  send(asked: Sending): Promise<Methods["computers.send"]["result"]>;
  stays(): boolean;
  waitingFor(path: string): { readonly text: string; accept(): Promise<void> } | undefined;
  /** The environment of the project, if it can be sent. */
  environment(): { readonly name: string; readonly lock: string } | undefined;
}

/** A job, without what only its card needs. */
const forAgent = ({ sent, files, traits: _, ...job }: FarJob) => ({
  ...job,
  sent: sent.map(({ path }) => path),
  made: files.slice(0, 50).map(({ path }) => path),
});

export function createAgentPort(needs: AgentPortNeeds): ComputersPort {
  const { knownOf, about, load, ask, allowed, whatItHas, filesToSend, prepare, inputs, send } =
    needs;
  const { computers, find, backendOf } = needs.list;
  const { now, stays, waitingFor, environment: environmentOfProject } = needs;
  /** For the agent. The person's other jobs are only counted: what they are is not its business. */
  const fresh = async (name: string): Promise<void> => {
    const { answered } = knownOf(name);
    if (answered === undefined || now().getTime() - answered.getTime() > FRESH_MS) await ask(name);
  };
  return {
    async read(signal) {
      const names = computers().map(({ name }) => name);
      await Promise.all(names.map(fresh));
      signal?.throwIfAborted();
      return {
        ...(stays()
          ? { noJobsFromHere: "the person set that no job of this project is sent" }
          : {}),
        ...(environmentOfProject() === undefined
          ? {}
          : { environmentOfTheProject: environmentOfProject() }),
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
      const environment = wanted === true ? environmentOfProject() : undefined;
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
}
