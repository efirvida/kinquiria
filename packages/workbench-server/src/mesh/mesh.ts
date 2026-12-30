/**
 * The meshes of the project, for their viewer (ADR-0060 §10): STL, OBJ, PLY and the formats of VTK. The file is read here
 * and only what is seen of it goes to the page. Reading one takes seconds when it is large, so it is done on a thread,
 * which keeps the last mesh while a person looks at it and ends when nobody has asked for a while.
 */
import { statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { domainAsync, InvalidParams, refusal } from "../errors.js";
import { errno } from "../file-io.js";
import type { Methods } from "../methods.js";
import { confineToProject } from "../project-path.js";
import type { Trouble } from "./model.js";

/** A larger file is not read: what is made of it would not fit in the memory of most computers. */
export const MESH_MAX_BYTES = 500 * 1024 * 1024;
const IDLE_MS = 2 * 60_000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MOST_PICTURE = 32 * 1024 * 1024;

type Shown = Methods["mesh.open"]["result"];
export type MeshFacts = Shown["facts"];
type AskedField = Methods["mesh.values"]["params"]["field"];

export interface MeshAsk {
  readonly id: number;
  readonly what: "open" | "values" | "cut";
  readonly file: string;
  /** The file as it is now: one that changed is read again. */
  readonly of: string;
  readonly field?: AskedField;
  readonly axis?: number;
  readonly at?: number;
}
export interface MeshAnswer {
  readonly facts?: MeshFacts;
  readonly shape?: Shown["shape"];
  readonly values?: string;
  readonly range?: { min: number; max: number };
  readonly trouble?: Trouble;
  readonly what?: string;
}

function troubled(trouble: Trouble, what: string): Error {
  switch (trouble) {
    case "short":
      return refusal(
        "rejected",
        "The file ends before what it says it has. It may be cut, or still being written.",
      );
    case "kind":
      return refusal("rejected", "This file has something that cannot be drawn here: {what}.", {
        what,
      });
    case "large":
      return refusal("rejected", "The mesh is too large to be drawn here.");
    case "empty":
      return refusal("rejected", "There is nothing to draw in this file.");
    case "not":
      return refusal("rejected", "The file is not what its name says, or it is damaged.");
  }
}

export function createMeshService({ projectDir }: { readonly projectDir: string }) {
  let thread: Worker | undefined;
  let idle: NodeJS.Timeout | undefined;
  let last = 0;
  const waiting = new Map<number, { done(answer: MeshAnswer): void; failed(error: Error): void }>();

  const end = (): void => {
    clearTimeout(idle);
    void thread?.terminate();
    thread = undefined;
    for (const { failed } of waiting.values()) failed(troubled("short", ""));
    waiting.clear();
  };
  const start = (): Worker => {
    const made = new Worker(new URL("./mesh-worker.js", import.meta.url));
    made.unref();
    made.on("message", ({ id, answer }: { id: number; answer: MeshAnswer }) => {
      waiting.get(id)?.done(answer);
      waiting.delete(id);
      clearTimeout(idle);
      if (waiting.size === 0) idle = setTimeout(end, IDLE_MS).unref();
    });
    const over = () => {
      // One that was ended here is not the one that answers now.
      if (thread !== made) return;
      thread = undefined;
      // It ends by itself only when there is no memory for the mesh.
      for (const { failed } of waiting.values()) failed(troubled("large", ""));
      waiting.clear();
    };
    made.on("error", over);
    made.on("exit", over);
    return made;
  };

  const ask = (path: string, question: Omit<MeshAsk, "id" | "file" | "of">): Promise<MeshAnswer> =>
    domainAsync(async () => {
      const { target } = confineToProject(projectDir, path, "read");
      const { size, mtimeMs, ino } = statSync(target);
      if (size > MESH_MAX_BYTES) throw troubled("large", "");
      const id = ++last;
      clearTimeout(idle);
      thread ??= start();
      const of = `${target}\0${size}\0${mtimeMs}\0${ino}`;
      const answer = await new Promise<MeshAnswer>((done, failed) => {
        waiting.set(id, { done, failed });
        thread?.postMessage({ ...question, id, file: target, of } satisfies MeshAsk);
      });
      if (answer.trouble !== undefined) throw troubled(answer.trouble, answer.what ?? "");
      return answer;
    });

  return {
    open: async ({ path }: Methods["mesh.open"]["params"]): Promise<Shown> => {
      const { facts, shape } = await ask(path, { what: "open" });
      if (facts === undefined || shape === undefined) throw troubled("not", "");
      return { facts, shape };
    },
    values: async ({
      path,
      field,
    }: Methods["mesh.values"]["params"]): Promise<Methods["mesh.values"]["result"]> => {
      const { values = "", range } = await ask(path, { what: "values", field });
      return { values, ...(range !== undefined && { range }) };
    },
    cut: async ({
      path,
      axis,
      at,
      field,
    }: Methods["mesh.cut"]["params"]): Promise<Methods["mesh.cut"]["result"]> => {
      const { shape, values } = await ask(path, {
        what: "cut",
        axis: ["x", "y", "z"].indexOf(axis),
        at,
        ...(field !== undefined && { field }),
      });
      if (shape === undefined) throw troubled("not", "");
      return { shape, ...(values !== undefined && { values }) };
    },
    picture: ({ path, png }: Methods["mesh.picture"]["params"]): Promise<{ path: string }> =>
      domainAsync(async () => {
        const { target } = confineToProject(projectDir, path, "files");
        const bytes = Buffer.from(png, "base64");
        if (bytes.length > MOST_PICTURE || !bytes.subarray(0, PNG.length).equals(PNG))
          throw new InvalidParams("params.png: expected a PNG");
        const stem = path.replace(/\.[^./]+$/, "");
        for (let n = 1; ; n++) {
          const name = `${stem}${n === 1 ? "" : `-${n}`}.png`;
          try {
            writeFileSync(join(dirname(target), basename(name)), bytes, { flag: "wx" });
            return { path: name };
          } catch (error) {
            if (errno(error) !== "EEXIST" || n > 999) throw error;
          }
        }
      }),
    close: end,
  };
}
