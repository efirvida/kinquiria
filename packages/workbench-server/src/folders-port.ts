/** What the agent sees of the folders of other computers (ADR-0108, decision 20), and what the person allows it there. */
import { randomUUID } from "node:crypto";
import type { FoldersPort } from "@kinquiria/harness";
import { MethodError, refusal } from "./errors.js";
import type { createFarAnalyses } from "./far-analyses-port.js";
import type { createFarCopies } from "./far-copies.js";
import type { createFarFolders } from "./far-folders.js";
import type { createFarRuns } from "./far-runs.js";
import type { WrittenIn } from "./notebook-port.js";
import { PlaceError, type PlaceFiles } from "./places/place-files.js";

const MOST_TEXT = 24_000;
const MOST_ENTRIES = 500;
const MOST_RUNS = 10;
/** A script that is run is read whole: the person is shown what runs. */
const MOST_SCRIPT = 512 * 1024;

/** A name with a dot before it is of a program or a key, as in a home folder, and not of the analysis. */
const isHidden = (path: string) => path.split("/").some((part) => part.startsWith("."));

type Folders = ReturnType<typeof createFarFolders>;

/** Does something at a path that is really inside of the folder, also when a link says another thing. */
export const insideOf =
  (folders: Folders) =>
  async <T>(
    id: string,
    path: string,
    work: (files: PlaceFiles, there: string) => Promise<T>,
  ): Promise<T> => {
    if (isHidden(path))
      throw refusal("rejected", "What begins with a dot is not read by the agent.");
    const { path: root } = folders.find(id);
    return folders.at(id, path, async (files, one) => {
      const [top, real] = await Promise.all([files.real(root), files.real(one)]);
      const rest = real.startsWith(top) ? real.slice(top.length) : undefined;
      if (rest === undefined || !(rest === "" || /[/\\]$/.test(top) || /^[/\\]/.test(rest)))
        throw refusal(
          "rejected",
          "It is a link to outside of the folder: the agent does not read it.",
        );
      if (isHidden(rest.replaceAll("\\", "/")))
        throw refusal("rejected", "What begins with a dot is not read by the agent.");
      return work(files, one);
    });
  };

export function createFoldersPort(there: {
  readonly folders: Folders;
  readonly runs: ReturnType<typeof createFarRuns>;
  readonly copies: ReturnType<typeof createFarCopies>;
  readonly analyses: ReturnType<typeof createFarAnalyses>;
}): (conversation?: WrittenIn) => FoldersPort | undefined {
  const { folders, runs, copies } = there;
  const at = insideOf(folders);
  const textOf = (bytes: Buffer, path: string): string => {
    if (bytes.includes(0)) throw refusal("rejected", "{path} is not a text.", { path });
    return bytes.toString("utf8");
  };

  const inOne = async <T>(
    signal: AbortSignal | undefined,
    work: (copy: string) => Promise<T>,
  ): Promise<T> => {
    const copy = randomUUID();
    const stop = () => copies.leave({ copy });
    signal?.addEventListener("abort", stop, { once: true });
    try {
      return await work(copy);
    } finally {
      signal?.removeEventListener("abort", stop);
    }
  };

  const port: Omit<FoldersPort, "analyses"> = {
    async list() {
      return {
        folders: folders.list().folders.map(({ id, computer, path, modules }) => {
          const { runs: all, silent } = runs.runs({ id });
          return {
            id,
            computer,
            path,
            modules,
            runs: all.slice(0, MOST_RUNS).map(({ folder: _, computer: __, ...run }) => run),
            ...(silent === undefined ? {} : { silent: "the computer does not answer now" }),
          };
        }),
      };
    },
    look: ({ folder, path, from, end }) =>
      at(folder, path, async (files, one) => {
        const { kind, bytes } = await files.stat(one);
        if (kind === "folder") {
          const all = (await files.list(one)).filter(({ name }) => !isHidden(name));
          all.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
          return {
            entries: all.slice(0, MOST_ENTRIES).map((entry) => ({
              name: entry.name,
              kind: entry.kind,
              ...(entry.kind === "file" ? { bytes: entry.bytes } : {}),
              changed: new Date(entry.changed).toISOString(),
            })),
            ...(all.length > MOST_ENTRIES ? { notShown: all.length - MOST_ENTRIES } : {}),
          };
        }
        if (kind !== "file") throw refusal("rejected", "not a file");
        const start = end ? Math.max(0, bytes - MOST_TEXT) : (from ?? 0);
        const part = start >= bytes ? Buffer.alloc(0) : await files.readPart(one, start, MOST_TEXT);
        const next = start + part.length;
        return {
          bytes,
          from: start,
          text: textOf(part, path),
          ...(next < bytes ? { next } : {}),
        };
      }),
    async run(id) {
      try {
        const run = await runs.fresh(id);
        return { run, ...runs.printed({ run: id }) };
      } catch (error) {
        if (error instanceof MethodError && error.code === "not_found") return undefined;
        throw error;
      }
    },
    planLine: async ({ folder, path, line }) => {
      const { computer, path: root, modules } = folders.find(folder);
      return at(folder, path, async (files, one) => ({
        computer,
        folder: root,
        path,
        line,
        modules,
        code: textOf(await files.read(one, MOST_SCRIPT), path),
      }));
    },
    async start({ folder, path, line }) {
      return (await runs.run({ id: folder, path, line })).runs;
    },
    async planCopy({ folder, path, to }) {
      const { computer } = folders.find(folder);
      await at(folder, path, async () => undefined);
      const { files, bytes } = await copies.measure({ id: folder, path });
      return { computer, path, to: copies.placeIn(path, to), files, bytes };
    },
    copy: ({ folder, path, to }, signal) =>
      inOne(signal, (copy) => copies.bring({ copy, id: folder, path, to })),
    async planSend({ folder, path: asked, to }) {
      const path = asked.trim();
      const { computer, path: root } = folders.find(folder);
      if (isHidden(path.replaceAll("\\", "/")))
        throw refusal("rejected", "What begins with a dot is not copied by the agent.");
      const { to: whole, files, bytes, folders: inside } = await copies.weigh({ path, to });
      // Where it goes is really inside of the folder, as far as it is there already.
      const parts = whole.split("/");
      const ways = [...parts.keys(), parts.length].map((n) => parts.slice(0, n).join("/"));
      const missing = new Set<string>();
      for (const above of [...ways, ...inside.map((one) => `${whole}/${one}`)]) {
        // In what is not there yet there is no link.
        if (missing.has(above.split("/").slice(0, -1).join("/")) && above !== "") {
          missing.add(above);
          continue;
        }
        const isThere = await folders.at(folder, above, (its, one) =>
          its.stat(one).then(
            () => true,
            (error: unknown) => {
              if (error instanceof PlaceError && error.problem === "not_found") return false;
              throw error;
            },
          ),
        );
        if (isThere) await at(folder, above, async () => undefined);
        else missing.add(above);
      }
      return { computer, path, to: `${root.replace(/\/$/, "")}/${whole}`, files, bytes };
    },
    send: ({ folder, path, to }, signal) =>
      inOne(signal, (copy) => copies.send({ copy, id: folder, path: path.trim(), to })),
  };
  return (conversation) =>
    folders.list().folders.length === 0
      ? undefined
      : { ...port, analyses: (folder) => there.analyses(folder, conversation) };
}
