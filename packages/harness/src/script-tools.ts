/**
 * The agent's door to the project's scripts in Analysis (ADR-0073 decision 8): read one, change some of its lines, run
 * it or some of its lines. An edit and a run ask the person first with the notebook's own card and remembered answers
 * (`notebook-gate.ts`); a remembered answer about cells does not cover scripts, because its words named cells.
 */

import {
  allowNotebookChange,
  askUntilSettled,
  capped,
  type NotebookConfirmUi,
  type NotebookPermissions,
  type OnComputer,
  type ScriptLines,
} from "./notebook-gate.js";
import {
  folderParameter,
  type NotebookRun,
  type NotebookTool,
  type NotebookToolContext,
  type NotebookToolOptions,
  UNAVAILABLE,
  workIn,
} from "./notebook-tools.js";
import type { ResultsCheckPort } from "./results-check-tools.js";
import { toolResult } from "./tool-result.js";

export interface ScriptRead {
  readonly path: string;
  readonly revision: string;
  readonly text: string;
}

/** Lines counted from 1, both included. */
export interface ScriptRange {
  readonly from: number;
  readonly to: number;
}

export interface ScriptPort {
  list(): Promise<readonly string[]>;
  read(path: string): Promise<ScriptRead>;
  /** Writes the whole text, bound to the revision that was read. */
  save(input: {
    readonly path: string;
    readonly text: string;
    readonly baseRevision: string;
  }): Promise<{ readonly revision: string }>;
  /** A new script the agent suggested, which waits for the person: its text, and what adds it to the project. */
  waiting?(path: string): { readonly text: string; accept(): Promise<void> } | undefined;
  /** All the analyses again, compared with the kept results. */
  readonly everything?: ResultsCheckPort;
  /** Why nothing can run now; nothing when it can. */
  unavailable(): string | undefined;
  /** Runs the file, or some of its lines, in the script's console and waits for the end. */
  run(input: { readonly path: string; readonly lines?: ScriptRange }): Promise<NotebookRun>;
}

const path = {
  type: "string",
  minLength: 1,
  description: "Project path of a Python script, for example analysis/fit.py",
};
const line = (description: string) => ({ type: "integer", minimum: 1, description });

const nameOf = (file: string) => file.replace(/^.*\//, "");
const placeOf = ({ from, to }: ScriptRange) =>
  from === to ? `line ${from}` : `lines ${from} to ${to}`;

/** The range a call names; nothing when it names none, and the problem when it is not one of the text's. */
function rangeOf(
  params: Readonly<Record<string, unknown>>,
  count: number,
): ScriptRange | undefined | { readonly problem: string } {
  if (params.from === undefined && params.to === undefined) return undefined;
  const from = Number(params.from);
  const to = params.to === undefined ? from : Number(params.to);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > count)
    return { problem: `from and to must be lines of the file, which has ${count}` };
  return { from, to };
}

/** Where a block of lines is now: at its old place, or the only other place that has it. */
function placeOfBlock(
  lines: readonly string[],
  block: readonly string[],
  from: number,
): ScriptRange | undefined {
  const is = (start: number) => block.every((text, at) => lines[start - 1 + at] === text);
  const range = (start: number) => ({ from: start, to: start + block.length - 1 });
  if (is(from)) return range(from);
  const found = lines.map((_, at) => at + 1).filter(is);
  return found.length === 1 && found[0] !== undefined ? range(found[0]) : undefined;
}

export function scriptTools(
  own: ScriptPort | undefined,
  options: NotebookToolOptions = {},
): readonly NotebookTool[] {
  const folder = folderParameter(options);
  const at = (params: Readonly<Record<string, unknown>>) =>
    workIn(params, own, options, ({ scripts }) => scripts);
  const ask = (
    context: NotebookToolContext | undefined,
    change: {
      readonly kind: "run" | "edit";
      readonly path: string;
      readonly title: string;
      readonly message: string;
      readonly name: string;
      readonly before?: string;
      readonly after: string;
      readonly script: ScriptLines;
      readonly moved: boolean;
      readonly asking: {
        readonly permissions: NotebookPermissions | undefined;
        readonly there?: OnComputer;
      };
    },
  ) =>
    allowNotebookChange({
      kind: change.kind,
      notebook: change.path,
      title: change.title,
      message: change.message,
      cell: {
        name: change.name,
        ...(change.before === undefined ? {} : { before: change.before }),
        after: change.after,
      },
      script: change.script,
      moved: change.moved,
      ui: context?.ui as NotebookConfirmUi | undefined,
      ...change.asking,
    });

  return [
    {
      name: "script_read",
      label: "Read a script",
      description:
        "Read one Python script of the project, or with `folder` any text of a folder of another computer, such as a batch script: its revision and its text with the number of each line. Without a path, the scripts of the project. The line numbers are what script_edit and run_script expect.",
      parameters: { type: "object", properties: { path, ...folder }, additionalProperties: false },
      execute: async (params) => {
        const { port } = at(params);
        if (port === undefined) return toolResult({ status: "unavailable", reason: UNAVAILABLE });
        if (params.path === undefined) return toolResult({ scripts: await port.list() });
        const script = await port.read(String(params.path));
        return toolResult({
          path: script.path,
          revision: script.revision,
          text: script.text
            .split("\n")
            .map((text, at) => `${at + 1}: ${text}`)
            .join("\n"),
        });
      },
    },
    {
      name: "script_edit",
      label: "Change lines of a script",
      description:
        "Replace lines `from` to `to` of one script with `source` (an empty `source` deletes them), bound to the revision you read: if the file changed since, the write is refused instead of overwriting someone's work. Nothing runs.",
      parameters: {
        type: "object",
        properties: {
          path,
          ...folder,
          from: line("The first line to replace"),
          to: line("The last line to replace; `from` when absent"),
          source: { type: "string", description: "The new lines, without a line number" },
          baseRevision: {
            type: "string",
            minLength: 1,
            description: "The revision returned by script_read",
          },
        },
        required: ["path", "from", "source", "baseRevision"],
        additionalProperties: false,
      },
      execute: async (params, context) => {
        const { port, asking } = at(params);
        if (port === undefined) return toolResult({ status: "unavailable", reason: UNAVAILABLE });
        if (typeof params.baseRevision !== "string" || params.baseRevision === "")
          return toolResult({
            status: "invalid",
            problem: "baseRevision is required: read the script first",
          });
        if (typeof params.source !== "string")
          return toolResult({ status: "invalid", problem: "source must be a string" });
        const file = String(params.path);
        const script = await port.read(file);
        const lines = script.text.split("\n");
        const range = rangeOf(params, lines.length);
        if (range === undefined || "problem" in range)
          return toolResult({
            status: "invalid",
            problem: range?.problem ?? "from is required: the first line to replace",
          });
        const conflict = (revision: string) =>
          toolResult({
            status: "conflict",
            problem: "the file changed since it was read",
            revision,
          });
        if (script.revision !== params.baseRevision) return conflict(script.revision);
        const source = params.source.replace(/\n$/, "");
        const fresh = params.source === "" ? [] : source.split("\n");
        const before = lines.slice(range.from - 1, range.to).join("\n");
        const settled = await askUntilSettled(
          { script, lines, range },
          (state, moved) =>
            ask(context, {
              kind: "edit",
              path: file,
              title: `Change ${placeOf(state.range)} of ${nameOf(file)}?`,
              message: ["Before:", capped(before), "", "After:", capped(source)].join("\n"),
              name: placeOf(state.range),
              before,
              after: source,
              script: { ...state.range, lines: state.lines.length },
              moved,
              asking,
            }),
          async (asked) => {
            const now = await port.read(file);
            const text = now.text.split("\n");
            // The same lines, wherever they are now; gone or there twice, only the agent can say which it meant.
            const place = placeOfBlock(text, before.split("\n"), asked.range.from);
            return place === undefined
              ? undefined
              : {
                  state: { script: now, lines: text, range: place },
                  moved: now.revision !== asked.script.revision,
                };
          },
        );
        if (settled.status === "declined") return toolResult({ status: "declined" });
        if (settled.status === "moved") return conflict((await port.read(file)).revision);
        const { state } = settled;
        const saved = await port.save({
          path: file,
          text: [
            ...state.lines.slice(0, state.range.from - 1),
            ...fresh,
            ...state.lines.slice(state.range.to),
          ].join("\n"),
          baseRevision: state.script.revision,
        });
        return toolResult({ status: "saved", revision: saved.revision });
      },
    },
    {
      name: "run_script",
      label: "Run a script",
      description:
        "Run one script in its console, or only lines `from` to `to`, and wait for it to end. It can be a new script you suggested with file_suggest and that still waits: the person is asked once, to add it and run it. The answer says how it ended and what it printed (capped); the person sees the whole in the console. When there is no kernel the answer says `kernel_unavailable` and why.",
      parameters: {
        type: "object",
        properties: {
          path,
          ...folder,
          from: line("The first line to run; the whole file when absent"),
          to: line("The last line to run; `from` when absent"),
        },
        required: ["path"],
        additionalProperties: false,
      },
      execute: async (params, context) => {
        const { port, asking } = at(params);
        if (port === undefined) return toolResult({ status: "unavailable", reason: UNAVAILABLE });
        const file = String(params.path);
        const suggested = port.waiting?.(file);
        const asIs = async () => {
          // Accepted in the meantime, it is a file like any other.
          const { text } = port.waiting?.(file) ?? (await port.read(file));
          const lines = text.replace(/\n$/, "").split("\n");
          const range = rangeOf(params, lines.length);
          const code =
            range === undefined || "problem" in range
              ? text
              : lines.slice(range.from - 1, range.to).join("\n");
          return { range, code, count: lines.length };
        };
        const first = await asIs();
        const { range } = first;
        if (range !== undefined && "problem" in range)
          return toolResult({ status: "invalid", problem: range.problem });
        // Nothing would run without a kernel, so there is nothing to ask about.
        const reason = port.unavailable();
        if (reason !== undefined) return toolResult({ status: "kernel_unavailable", reason });
        const what = range === undefined ? nameOf(file) : `${placeOf(range)} of ${nameOf(file)}`;
        const settled = await askUntilSettled(
          first,
          ({ code, count }, moved) =>
            ask(context, {
              kind: "run",
              path: file,
              title: suggested === undefined ? `Run ${what}?` : `Add ${nameOf(file)} and run it?`,
              message: capped(code),
              name: range === undefined ? nameOf(file) : placeOf(range),
              after: code,
              script: {
                ...(range ?? {}),
                lines: count,
                ...(suggested === undefined ? {} : { fresh: true }),
              },
              moved,
              asking,
            }),
          async (asked) => {
            const now = await asIs();
            if (now.range !== undefined && "problem" in now.range) return undefined;
            return { state: now, moved: now.code !== asked.code };
          },
        );
        if (settled.status === "moved")
          return toolResult({
            status: "conflict",
            problem: "those lines are no longer in the file",
          });
        if (settled.status === "declined") return toolResult({ status: "declined" });
        await port.waiting?.(file)?.accept();
        return toolResult(
          await port.run({ path: file, ...(range === undefined ? {} : { lines: range }) }),
        );
      },
    },
  ];
}

/** Reading changes nothing; editing and running do. */
export const SCRIPT_READ_ONLY: ReadonlySet<string> = new Set(["script_read"]);
