/**
 * The agent's door to the folders of other computers where the person works (ADR-0108 decision 20): it reads what is in them,
 * and proposes to run a line there, to copy a result into the project or a file of the project there. All are asked about each
 * time, with what runs in sight. Its notebooks and its texts are read, changed and run by the tools of those of the project,
 * with the id of the folder. It cannot move or delete what is there, open a terminal, stop anything, or see what it did not run in the queue of the account.
 */
import { askUntilSettled, capped, cutToFit, type NotebookConfirmUi } from "./notebook-gate.js";
import type { AnalysesThere, NotebookTool } from "./notebook-tools.js";
import { toolResult } from "./tool-result.js";

/** A line as it would run now. */
export interface LinePlan {
  readonly computer: string;
  /** The whole path of the folder there. */
  readonly folder: string;
  readonly path: string;
  readonly line: string;
  readonly modules: readonly string[];
  /** What the file has. */
  readonly code: string;
}
export interface LinePermission extends LinePlan {
  readonly kind: "line";
  readonly leftOut?: number;
  /** The file changed while the person was answering: this is asked again, about the file as it is now. */
  readonly moved?: boolean;
}
export interface CopyPlan {
  readonly computer: string;
  readonly path: string;
  /** Where it would be in the project. */
  readonly to: string;
  readonly files: number;
  readonly bytes: number;
}
export interface CopyPermission extends CopyPlan {
  readonly kind: "copy";
  /** From the project to the folder of there. */
  readonly there?: true;
  /** It changed while the person was answering. */
  readonly moved?: true;
}

export interface FoldersPort {
  /** The notebooks and the scripts of one of them, for the tools of those of the project. */
  readonly analyses: (folder: string) => AnalysesThere;
  /** The folders, their modules and what was run in them last. */
  list(): Promise<unknown>;
  /** What is in one of its folders, or a part of one of its files. */
  look(request: { folder: string; path: string; from?: number; end: boolean }): Promise<unknown>;
  /** How a run is, and what it printed; nothing when there is none. */
  run(
    id: string,
  ): Promise<
    { readonly run: unknown; readonly printed: string; readonly errors: string } | undefined
  >;
  /** Each throws, with the reason in words, when it cannot be done. */
  planLine(request: { folder: string; path: string; line: string }): Promise<LinePlan>;
  start(request: { folder: string; path: string; line: string }): Promise<readonly string[]>;
  planCopy(request: { folder: string; path: string; to: string }): Promise<CopyPlan>;
  copy(
    request: { folder: string; path: string; to: string },
    signal: AbortSignal | undefined,
  ): Promise<{ readonly path: string }>;
  /** The same from the project to there. */
  planSend(request: { folder: string; path: string; to: string }): Promise<CopyPlan>;
  send(
    request: { folder: string; path: string; to: string },
    signal: AbortSignal | undefined,
  ): Promise<{ readonly path: string }>;
}

const MOST_PRINTED = 8_000;
const tail = (text: string) =>
  text.length > MOST_PRINTED ? `(cut) … ${text.slice(-MOST_PRINTED)}` : text;
const folder = {
  type: "string",
  minLength: 1,
  description: "Id of the folder, as folders_read gives it with no arguments",
};
type Permit = NonNullable<NotebookConfirmUi["permit"]>;
const personOf = (context: { ui?: unknown } | undefined): Permit | undefined => {
  const ui = context?.ui as NotebookConfirmUi | undefined;
  return ui?.hasUI === true ? ui.permit?.bind(ui) : undefined;
};
const NOBODY = { status: "unavailable", reason: "there is no person to ask" };

export const folderTools = (port: FoldersPort): readonly NotebookTool[] => [
  {
    name: "folders_read",
    label: "Look in a folder of another computer",
    description:
      "The folders of other computers where the person works in this project: their analyses live there, not in the project. With no arguments, each folder with its id, computer, path, the modules that are loaded before what runs in it, and the last runs with their state. With `folder`, what is in it, or in the folder `path` of it. With `folder` and the `path` of a file, its text, at most 24,000 characters: `next` is where it goes on, to be given as `from`; `end` gives the last part, which is what you want of a long log. With `run`, how that run is and what it printed. `waiting` is in the queue of there, with the reason; `lost` means that nothing there says how it ended. The files are of that computer: a path of there does not exist here. A notebook or a script of there is read, changed and run, in the session of Python that the person has open there, with the notebook and script tools: give them this `folder`.",
    parameters: {
      type: "object",
      properties: {
        folder,
        path: {
          type: "string",
          minLength: 1,
          description:
            "Inside of the folder, with / between its parts, for example logs/mesh-11.out",
        },
        from: { type: "integer", minimum: 0, description: "The byte where to begin" },
        end: { type: "boolean", description: "True for the last part of the file" },
        run: {
          type: "string",
          minLength: 1,
          description:
            "Id of a run, for example R-1a2b3c4d-1. It is only for these tools: to the person, name a run by the number of its job and what it ran",
        },
      },
      additionalProperties: false,
    },
    async execute(params) {
      if (params.run !== undefined) {
        const id = String(params.run);
        const found = await port.run(id);
        return toolResult(
          found === undefined
            ? { status: "not_found", problem: `there is no run ${id}` }
            : { run: found.run, printed: tail(found.printed), errors: tail(found.errors) },
        );
      }
      if (params.folder === undefined) return toolResult(await port.list());
      return toolResult(
        await port.look({
          folder: String(params.folder),
          path: String(params.path ?? ""),
          end: params.end === true,
          ...(params.from === undefined ? {} : { from: Number(params.from) }),
        }),
      );
    },
  },
  {
    name: "folders_run",
    label: "Propose to run something in a folder of another computer",
    description:
      "Propose to run one line in a folder of another computer, as the person would write it in a terminal there: `sbatch scripts/mesh.slurm` for a batch script, `bash scripts/joint.sh`, `python3 scripts/read_forces.py logs`. `path` is the file of there that the line runs, and the line has to name it. The person sees the line and the file, and allows it or not; each one is asked about. Read the file first with folders_read. Use it when the person asks for it. To change what it does, give variables or options in the line (`LEVEL=1 sbatch --time=00:20:00 scripts/mesh.slurm`); when the file itself is wrong, propose to change its lines with script_edit and this `folder`. The line starts a program and is not one: when the analysis is yours, suggest it as a script of the project, and when the person has added it, copy it there with folders_send and run that file, so that it can be read and run again. Begin with the smallest case. Something that computes for more than a moment goes to the queue with a batch script, never at once in the computer where people sign in. It answers with the id of each run as soon as it began: a job waits its turn and may take hours, so do not ask again and again; tell the person that it was sent. Never write a line that sends many jobs in a loop.",
    parameters: {
      type: "object",
      properties: {
        folder,
        path: { type: "string", minLength: 1, description: "The file that the line runs" },
        line: {
          type: "string",
          minLength: 1,
          maxLength: 1_000,
          description: "One line of the shell",
        },
      },
      required: ["folder", "path", "line"],
      additionalProperties: false,
    },
    writes: true,
    async execute(params, context) {
      const permit = personOf(context);
      if (permit === undefined) return toolResult(NOBODY);
      const request = {
        folder: String(params.folder),
        path: String(params.path),
        line: String(params.line).trim(),
      };
      if (/[\r\n]/.test(request.line))
        return toolResult({ status: "refused", problem: "it has to be one line" });
      if (!request.line.includes(request.path))
        return toolResult({
          status: "refused",
          problem: "the line has to name the file of `path`, which is what the person is shown",
        });
      const settled = await askUntilSettled(
        await port.planLine(request),
        (plan, moved) => {
          const { after, leftOut } = cutToFit(undefined, plan.code);
          return permit(
            `Run this on ${plan.computer}?`,
            [
              plan.line,
              `In ${plan.folder}, with your account there.`,
              ...(plan.modules.length === 0 ? [] : [`Modules: ${plan.modules.join(", ")}`]),
              `${plan.path}:\n${capped(plan.code)}`,
            ].join("\n\n"),
            {
              kind: "line",
              ...plan,
              code: after,
              ...(leftOut === 0 ? {} : { leftOut }),
              ...(moved ? { moved } : {}),
            },
          );
        },
        async (asked) => {
          const state = await port.planLine(request);
          return { state, moved: JSON.stringify(state) !== JSON.stringify(asked) };
        },
      );
      if (settled.status !== "allowed") return toolResult({ status: "declined" });
      context?.signal?.throwIfAborted();
      return toolResult({ status: "started", runs: await port.start(request) });
    },
  },
  {
    name: "folders_copy",
    label: "Propose to copy a result into the project",
    description:
      "Propose to copy a file or a folder of there into the project, with where it came from written down: the computer, its path and what was run before it. After that it is a file of the project as any other, for a script, a figure, a claim or the manuscript. The person is asked each time. Nothing of the project is written over: when another file has that name, choose another folder. Copy what is needed to read the result, not a whole case of large fields. This is for results. When the person asked to compute there, do not bring the data to compute here: the script goes there with folders_send.",
    parameters: {
      type: "object",
      properties: {
        folder,
        path: { type: "string", minLength: 1, description: "The file or folder of there" },
        to: {
          type: "string",
          description: "The folder of the project where it goes, for example data/joint",
        },
      },
      required: ["folder", "path", "to"],
      additionalProperties: false,
    },
    writes: true,
    async execute(params, context) {
      const permit = personOf(context);
      if (permit === undefined) return toolResult(NOBODY);
      const request = {
        folder: String(params.folder),
        path: String(params.path),
        to: String(params.to),
      };
      const settled = await askUntilSettled(
        await port.planCopy(request),
        (plan, moved) =>
          permit(
            `Copy ${plan.path} to the project?`,
            `From ${plan.computer} to ${plan.to}: ${plan.files} files, ${plan.bytes} bytes. Nothing of the project is written over.`,
            { kind: "copy", ...plan, ...(moved ? { moved } : {}) },
          ),
        async (asked) => {
          const state = await port.planCopy(request);
          return { state, moved: JSON.stringify(state) !== JSON.stringify(asked) };
        },
      );
      if (settled.status !== "allowed") return toolResult({ status: "declined" });
      context?.signal?.throwIfAborted();
      const { path } = await port.copy(request, context?.signal);
      return toolResult({ status: "copied", path });
    },
  },
  {
    name: "folders_send",
    label: "Propose to copy a file of the project to a folder of another computer",
    description:
      "Propose to copy a file or a folder of the project to a folder of another computer: a script that is to run there, or the data that it reads. When the person asks to compute something in that folder, this is the way: the script goes there and folders_run runs it. It has to be in the project already: suggest a new script first, and wait until the person adds it. The person is asked each time. Nothing of there is written over: when another file has that name, choose another folder. What begins with a dot does not go. It answers with the path that it has there, which is the one for folders_run.",
    parameters: {
      type: "object",
      properties: {
        folder,
        path: { type: "string", minLength: 1, description: "The file or folder of the project" },
        to: {
          type: "string",
          description:
            "The folder of there where it goes, for example scripts; empty for the first one",
        },
      },
      required: ["folder", "path", "to"],
      additionalProperties: false,
    },
    writes: true,
    async execute(params, context) {
      const permit = personOf(context);
      if (permit === undefined) return toolResult(NOBODY);
      const request = {
        folder: String(params.folder),
        path: String(params.path),
        to: String(params.to),
      };
      const settled = await askUntilSettled(
        await port.planSend(request),
        (plan, moved) =>
          permit(
            `Copy ${plan.path} to ${plan.computer}?`,
            `To ${plan.to} there: ${plan.files} files, ${plan.bytes} bytes. Nothing of there is written over.`,
            { kind: "copy", ...plan, ...(moved ? { moved } : {}), there: true },
          ),
        async (asked) => {
          const state = await port.planSend(request);
          return { state, moved: JSON.stringify(state) !== JSON.stringify(asked) };
        },
      );
      if (settled.status !== "allowed") return toolResult({ status: "declined" });
      context?.signal?.throwIfAborted();
      const { path } = await port.send(request, context?.signal);
      return toolResult({ status: "copied", path });
    },
  },
];
