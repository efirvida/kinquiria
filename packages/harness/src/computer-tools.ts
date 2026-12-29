/**
 * The agent's door to other computers (ADR-0087 decision 8): how the jobs of the project go there, and a job proposed for the
 * person to approve. What runs there has the person's whole account, so each job is asked about on its own, with what it
 * runs in sight, and no answer is remembered. The agent has no shell there, and cannot stop, change or bring anything.
 */
import { askUntilSettled, capped, cutToFit, type NotebookConfirmUi } from "./notebook-gate.js";
import type { NotebookTool } from "./notebook-tools.js";
import { toolResult } from "./tool-result.js";

export interface JobRequest {
  readonly computer: string;
  readonly path: string;
  readonly queue: string;
  readonly maxSeconds: number;
  readonly cores: number;
  readonly memoryGb: number;
  readonly gpus: number;
  /** The lines that run before it; those of the computer when absent. */
  readonly before?: string;
  /** Beside what it read the last time it ran. */
  readonly files: readonly string[];
  /** With the environment of the project, and not with the Python of there. */
  readonly environment?: boolean;
}
/** What would be sent, exactly. */
export interface JobPlan extends Omit<JobRequest, "before" | "files" | "environment"> {
  readonly before: string;
  /** In a queue, at once in a computer with none, or on a machine that ends with the job. */
  readonly runsOn: "queues" | "machine" | "own-machines";
  /** Who has the machines, when the files go to a company; else empty. */
  readonly holder: string;
  readonly files: readonly { readonly path: string; readonly bytes: number }[];
  /** The environment of the project that goes with it, and about its size when it is not there yet. */
  readonly environment?: { readonly name: string; readonly lock: string; readonly bytes?: number };
  /** What runs, as it is now. */
  readonly code: string;
  /** Changes when any of the files does. */
  readonly version: string;
  /** The agent suggested it and it is not in the project yet: sending adds it first. */
  readonly fresh?: boolean;
}
/** What the person is asked. */
export interface JobPermission extends Omit<JobPlan, "version"> {
  readonly kind: "job";
  /** Lines of the code that are not here because it is too long. */
  readonly leftOut?: number;
  /** A file changed while the person was answering: this is asked again, about the files as they are now. */
  readonly moved?: boolean;
}

export interface ComputersPort {
  /** The computers, their queues and the jobs that this project sent. It asks them first. */
  read(signal: AbortSignal | undefined): Promise<unknown>;
  /** One job and what it printed; nothing when there is none. */
  job(id: string): Promise<{ readonly job: unknown; readonly printed: string } | undefined>;
  /** Throws, with the reason in words, when it cannot be sent. */
  plan(request: JobRequest): Promise<JobPlan>;
  send(plan: JobPlan): Promise<{ readonly id: string }>;
}

const MOST_PRINTED = 8_000;
const whole = (least: number, description: string) => ({
  type: "integer",
  minimum: least,
  description,
});

export const computerTools = (port: ComputersPort): readonly NotebookTool[] => [
  {
    name: "computers_read",
    label: "Look at other computers",
    description:
      "How the other computers of the person are: a cluster with its queues (the longest time each allows, the cores and memory of its nodes, how many nodes are free, how many jobs the account has there and the most it can have), and the jobs sent from this project with their state. `guide` says what is particular of each computer: follow it. One with no queue has a single one called `no-queue`, and in some services the queues are kinds of machine. With the id of a job, that job and the last lines it printed. `waiting` is in the queue, with the reason; `unsent` never got there, and `said` is what the queue answered; `failed` says why: memory, time, node, before (the lines before the script failed), environment (the one that was sent could not be made there), script, cancelled, lost. What a job made is not in the project until the person brings it with the button of the job: say so, and do not read a result of it from the project before.",
    parameters: {
      type: "object",
      properties: {
        job: { type: "string", minLength: 1, description: "Id of a job, for example J-1a2b3c4d" },
      },
      additionalProperties: false,
    },
    async execute(params, context) {
      if (params.job === undefined) return toolResult(await port.read(context?.signal));
      const id = String(params.job);
      const found = await port.job(id);
      if (found === undefined)
        return toolResult({ status: "not_found", problem: `no job ${id} was sent from here` });
      const cut = found.printed.length - MOST_PRINTED;
      return toolResult({
        job: found.job,
        printed: cut > 0 ? `(cut) … ${found.printed.slice(cut)}` : found.printed,
      });
    },
  },
  {
    name: "computers_send",
    label: "Propose a job for another computer",
    description:
      "Propose to run a saved Python script or notebook of the project on another computer of the person. It can be a new script that you suggested with file_suggest and that still waits: the person is asked once, to add it and send it. The person sees the computer, what it asks for, the files and the code, and sends it or not; each job is asked about. It answers as soon as it is in the way there: the job waits its turn and may take hours, so do not wait for it or ask again and again; tell the person that it was sent and where they see it (Analysis, Other computers). Use it when the person asks for it, or when the work does not fit in this computer and they agree. Before: call computers_read, follow the `guide` of that computer, and choose a queue that allows the time. Run it here first with a small case. With `environment` it runs with the exact packages of this project (`environmentOfTheProject` in computers_read), which are sent there the first time and used again after: choose it when the script imports packages. Without it, it runs with the Python of that computer, after the lines of `before`: a package that it imports and is not there ends it at that import, before anything is written, so take out one that only shows things here (IPython). Propose a GPU machine only for code that uses it. What the script read the last time it ran here goes with it; name in `files` any other file it needs. A path outside the project does not exist there. An analysis of the person that already lives on that computer is not looked for with a job: with no folders_read among your tools, no folder of there is open in this project, so ask them to open it in Analysis (the button with the place of the analysis, A folder of another computer), and then you can read it and propose to run it there. Never write a loop that sends many jobs.",
    parameters: {
      type: "object",
      properties: {
        computer: { type: "string", minLength: 1, description: "As computers_read names it" },
        path: {
          type: "string",
          minLength: 1,
          description: "Project path of the .py or .ipynb, for example analysis/fit.py",
        },
        queue: {
          type: "string",
          minLength: 1,
          description: "The name of one of its queues, as computers_read gives it",
        },
        minutes: whole(1, "The longest it may take; it is ended there when it goes over"),
        cores: whole(1, "Cores of one node"),
        memory_gb: whole(1, "Memory in GB"),
        gpus: whole(0, "0 when absent"),
        before: {
          type: "string",
          maxLength: 4_000,
          description:
            "Shell lines that run before it, for example `module load python`. The person's own for that computer when absent: change them only with a reason",
        },
        environment: {
          type: "boolean",
          description:
            "True to run it with the environment of the project, unless the guide of the computer says that it takes none",
        },
        files: {
          type: "array",
          maxItems: 100,
          items: { type: "string", minLength: 1 },
          description: "Other project files it needs",
        },
      },
      required: ["computer", "path", "queue", "minutes", "cores", "memory_gb"],
      additionalProperties: false,
    },
    writes: true,
    async execute(params, context) {
      const ui = context?.ui as NotebookConfirmUi | undefined;
      const permit = ui?.permit;
      if (ui?.hasUI !== true || permit === undefined)
        return toolResult({ status: "unavailable", reason: "there is no person to ask" });
      const request: JobRequest = {
        computer: String(params.computer),
        path: String(params.path),
        queue: String(params.queue),
        maxSeconds: Number(params.minutes) * 60,
        cores: Number(params.cores),
        memoryGb: Number(params.memory_gb),
        gpus: Number(params.gpus ?? 0),
        files: ((params.files as readonly unknown[] | undefined) ?? []).map(String),
        ...(params.before === undefined ? {} : { before: String(params.before) }),
        ...(params.environment === true ? { environment: true } : {}),
      };
      const settled = await askUntilSettled(
        await port.plan(request),
        ({ version: _, ...plan }, moved) => {
          const { after, leftOut } = cutToFit(undefined, plan.code);
          // Said again in plain words, for whoever answers with no card.
          const words = [
            `Queue ${plan.queue}, ${plan.cores} cores, ${plan.memoryGb} GB, ${plan.gpus} GPUs, ${plan.maxSeconds / 60} minutes at most. It runs with your account there.`,
            `Files: ${plan.files.map(({ path }) => path).join(", ")}`,
            plan.environment === undefined
              ? "It runs with the Python of that computer."
              : `It runs with the environment ${plan.environment.name} of this project, which is sent there when it is not there yet.`,
            plan.before,
            capped(plan.code),
          ].join("\n\n");
          return permit(`Send ${plan.path} to ${plan.computer}?`, words, {
            kind: "job",
            ...plan,
            code: after,
            ...(leftOut === 0 ? {} : { leftOut }),
            ...(moved ? { moved } : {}),
          });
        },
        async (asked) => {
          const state = await port.plan(request);
          return { state, moved: JSON.stringify(state) !== JSON.stringify(asked) };
        },
      );
      if (settled.status !== "allowed") return toolResult({ status: "declined" });
      context?.signal?.throwIfAborted();
      const { id } = await port.send(settled.state);
      return toolResult({
        status: "sent",
        job: id,
        files: settled.state.files.map(({ path }) => path),
        ...(settled.state.runsOn === "machine" ? { starts: "at once: there is no queue" } : {}),
        ...(settled.state.fresh === true
          ? { script: "added to the project with the same answer: its suggestion does not wait" }
          : {}),
      });
    },
  },
];
