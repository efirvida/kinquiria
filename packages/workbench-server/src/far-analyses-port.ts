/**
 * The notebooks and the scripts of a folder of another computer, as the agent's tools of the project see them (ADR-0108,
 * decision 20). It works in the session of Python that the person has open there: where a computer shares its time out, the
 * agent does not take a place of the queue by itself.
 */
import type { AnalysesThere, NotebookPort } from "@kinquiria/harness";
import { domainAsync, refusal } from "./errors.js";
import type { createFarFolders } from "./far-folders.js";
import type { createFarNotebooks } from "./far-notebooks.js";
import type { insideOf } from "./folders-port.js";
import type { KernelInfo } from "./kernel-sessions.js";
import { createNotebookPort, textOfOutputs, type WrittenIn } from "./notebook-port.js";

export interface FarAnalysesOptions {
  readonly folders: ReturnType<typeof createFarFolders>;
  readonly notebooks: ReturnType<typeof createFarNotebooks>;
  readonly inside: ReturnType<typeof insideOf>;
  /** A file of there was written: the page may have it open. */
  readonly wrote: (folder: string, path: string, revision: string) => void;
}

const notStarted = (computer: string) =>
  `Python is not started on ${computer}, where it takes a place of the queue. The person starts it: they run a cell or a block of this file. Then it can run.`;

/** Why nothing of the agent runs in a kernel now; nothing when it can. */
function notReady(kernel: KernelInfo, computer: string, queued: boolean): string | undefined {
  if (kernel.waitsFor !== undefined)
    return `Python waits for its turn in the queue of ${computer}. Tell the person; it can run when it begins.`;
  if (queued && kernel.running !== true) return notStarted(computer);
  return kernel.available ? undefined : (kernel.reason ?? "there is no Python there");
}

export function createFarAnalyses(options: FarAnalysesOptions) {
  const { folders, notebooks, inside, wrote } = options;
  return (id: string, writtenIn?: WrittenIn): AnalysesThere => {
    const { computer, path: root } = folders.find(id);
    const { service, begin, consoleKernel, queued } = notebooks.forAgent(id);
    /** What the agent asks is of a file that is really in the folder, and that no name hides. */
    const its = (path: string) => inside(id, path, async () => undefined);
    const onlyIfRunning = () => (queued() ? notStarted(computer) : undefined);
    const own = createNotebookPort(service, writtenIn, onlyIfRunning);
    const read: NotebookPort["read"] = async (path) => {
      await its(path);
      const notebook = await own.read(path);
      const reason = notReady(notebook.kernel, computer, queued());
      return reason === undefined
        ? notebook
        : { ...notebook, kernel: { ...notebook.kernel, available: false, reason } };
    };
    const text = async (path: string) => {
      await its(path);
      const file = await folders.read({ id, path });
      const { content } = file;
      if (file.limit !== undefined || content === undefined || !("text" in content))
        throw refusal("rejected", "{path} cannot be read whole as a text.", { path });
      return { text: String(content.text), revision: file.revision, encoding: file.encoding };
    };
    return {
      computer,
      path: root,
      notebooks: {
        list: async () => [],
        read,
        async run(input) {
          const { kernel } = await read(input.path);
          return kernel.available
            ? own.run(input)
            : { status: "kernel_unavailable", reason: kernel.reason ?? "" };
        },
        async save(input) {
          await its(input.path);
          return own.save(input);
        },
        async insertCell(input) {
          await its(input.path);
          return own.insertCell(input);
        },
      },
      scripts: {
        list: async () => {
          throw refusal("rejected", "folders_read lists what is in a folder of another computer.");
        },
        read: (path) =>
          domainAsync(async () => {
            const file = await text(path);
            return { path, text: file.text, revision: file.revision };
          }),
        save: ({ path, text: next, baseRevision }) =>
          domainAsync(async () => {
            const { encoding } = await text(path);
            const { revision } = await folders.write({
              id,
              path,
              text: next,
              baseRevision,
              ...(encoding === undefined ? {} : { encoding }),
            });
            wrote(id, path, revision);
            return { revision };
          }),
        unavailable: () => notReady(consoleKernel(), computer, queued()),
        run: ({ path, lines }) =>
          domainAsync(async () => {
            if (!path.endsWith(".py"))
              throw refusal(
                "rejected",
                "Only Python runs in the session. folders_run runs {path} there.",
                { path },
              );
            await its(path);
            // It can have ended while the person was answering.
            const reason = notReady(consoleKernel(), computer, queued());
            if (reason !== undefined) return { status: "kernel_unavailable" as const, reason };
            const { started, end } = await begin(
              { path, ...(lines && { lines }) },
              onlyIfRunning(),
            );
            if (!("runId" in started) || end === undefined) return started;
            const { status, outputs } = await end;
            return { runId: started.runId, status, outputs: textOfOutputs(outputs) };
          }),
      },
    };
  };
}
