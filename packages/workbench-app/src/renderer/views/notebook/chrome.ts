import type { StatusItem, ViewStatus } from "../../ui/StatusBar";
import type { KernelInfo, NbCell, Notebook, Row } from "./types";

/** A cell the agent wrote, as its metadata says (ADR-0033, decision 2). */
export function isAgentCell(cell: NbCell): boolean {
  const mark = (cell.metadata as Readonly<Record<string, unknown>>).kinquiria;
  return (
    typeof mark === "object" && mark !== null && (mark as { origin?: unknown }).origin === "agent"
  );
}

const isCode = (row: Row): boolean => row.cell.cell_type === "code";
const hasRun = (row: Row): boolean => row.ran || (row.cell as NbCell).execution_count != null;

/**
 * "3 of 4 code cells run": the code cells that have run, among the code cells. A cell whose run
 * ended in this session (`finishedHere`) counts even when it printed nothing and so left no mark in the file.
 */
export function runCount(
  rows: readonly Row[],
  finishedHere: (row: Row) => boolean = () => false,
): { run: number; code: number } {
  const code = rows.filter(isCode);
  return { run: code.filter((row) => hasRun(row) || finishedHere(row)).length, code: code.length };
}

/** How many cells the agent wrote, and how many of those have not run. */
export function agentCount(rows: readonly Row[]): { written: number; notRun: number } {
  const written = rows.filter((row) => isAgentCell(row.cell));
  return {
    written: written.length,
    notRun: written.filter((row) => isCode(row) && !hasRun(row)).length,
  };
}

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

export type KernelState = "idle" | "running" | "none";

/** `undefined` while the notebook has not been read. */
export function kernelState(
  kernel: KernelInfo | undefined,
  running: boolean,
): KernelState | undefined {
  if (kernel === undefined) return undefined;
  if (!kernel.available) return "none";
  return running ? "running" : "idle";
}

/** The kernel in one line, for the toolbar chip and the status bar's title. */
export function kernelLine(kernel: KernelInfo | undefined, running: boolean): string | undefined {
  const state = kernelState(kernel, running);
  if (state === undefined || kernel === undefined) return undefined;
  return state === "none"
    ? `No kernel: ${kernel.reason ?? "none is attached"}`
    : `Kernel: ${kernel.language ?? "unknown language"} · ${state}`;
}

/** The notebook's own language, for the status bar: the kernel's, else the file's. */
export function languageOf(
  notebook: Notebook | undefined,
  kernel: KernelInfo | undefined,
): string | undefined {
  const meta = notebook?.metadata as Readonly<Record<string, unknown>> | undefined;
  const named = (value: unknown, key: string): string | undefined => {
    const found =
      typeof value === "object" && value !== null
        ? (value as Record<string, unknown>)[key]
        : undefined;
    return typeof found === "string" && found !== "" ? found : undefined;
  };
  const language =
    kernel?.language ?? named(meta?.kernelspec, "language") ?? named(meta?.language_info, "name");
  return language === undefined ? undefined : language.charAt(0).toUpperCase() + language.slice(1);
}

/**
 * What the notebook puts in the status bar: the kernel; after the environment, the agent's cells
 * that have not run; at the right, the selected cell and the language. Each is drawn when its value is known.
 */
export function notebookStatus(input: {
  state: KernelState | undefined;
  line: string | undefined;
  open: boolean;
  cells: number;
  /** One-based place of the selected cell. */
  position: number | undefined;
  agentNotRun: number;
  language: string | undefined;
  /** What the server says the kernel is: its environment and Python, and that there is none to run in. */
  info?: KernelInfo | undefined;
}): ViewStatus {
  const items: StatusItem[] = [];
  if (input.state !== undefined && input.line !== undefined)
    items.push({
      icon: "cpu",
      text: input.state === "none" ? "no kernel" : `kernel ${input.state}`,
      title: input.line,
    });
  const afterEnvironment: StatusItem[] = [];
  if (input.open && input.agentNotRun > 0)
    afterEnvironment.push({
      icon: "sparkle",
      iconClass: "ico-agent",
      text: `${plural(input.agentNotRun, "agent cell")} not run`,
      title:
        input.agentNotRun === 1
          ? "One cell written by the agent has not been run"
          : `${input.agentNotRun} cells written by the agent have not been run`,
    });
  const end: StatusItem[] = [];
  if (input.open && input.position !== undefined)
    end.push({
      text: `Cell ${input.position} of ${input.cells}`,
      title: "Go to cell: not yet available",
      disabled: true,
    });
  if (input.open && input.language !== undefined) {
    // The environment's Python says its version: "Python 3.12.4".
    const known = input.info?.available === true ? input.info.python : undefined;
    end.push(
      known !== undefined && input.language === "Python"
        ? { text: `Python ${known}`, title: "The Python of the notebook's environment" }
        : { text: input.language, title: "Language of the notebook" },
    );
  }
  const info = input.info;
  if (info?.needsEnvironment === true) {
    // No Python to name: the language item gives way to the mockup's "Python not available".
    end.splice(0, end.length);
    if (input.open && input.position !== undefined)
      end.push({
        text: `Cell ${input.position} of ${input.cells}`,
        title: "Go to cell: not yet available",
        disabled: true,
      });
    end.push({
      text: "Python not available",
      title: "No environment: no Python yet",
      disabled: true,
    });
    return {
      items,
      environment: { text: "no environment", title: "No environment yet" },
      sandbox: {
        text: "Environment only",
        title: "Environment only: commands run in their conda environment with no OS sandbox",
      },
      afterEnvironment,
      end,
    };
  }
  return {
    items,
    ...(info?.available === true && info.environment !== undefined
      ? {
          environment: {
            text:
              info.lockfile === undefined
                ? `env ${info.environment}`
                : `env ${info.environment} ${info.lockfile}`,
            title:
              info.lockfile === undefined
                ? `Environment ${info.environment}`
                : `Environment ${info.environment}, lockfile digest ${info.lockfile}`,
          },
          sandbox: {
            text: "Environment only",
            title: "Environment only: commands run in their conda environment with no OS sandbox",
          },
        }
      : {}),
    afterEnvironment,
    end,
  };
}
