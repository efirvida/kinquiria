/**
 * What is in an HDF5 file of the project, for its viewer (ADR-0060 §10): the groups and the tables it holds, and the
 * first rows and columns of one table. The file is read where it is, a piece at a time, by the HDF5 library compiled
 * to WebAssembly (`h5wasm`, ADR-0069): a file of many GB is never held in memory and never sent to the page.
 *
 * Nothing outside the file is read. The library has a file system of its own, in memory, and the one thing put in it
 * is the open file, whose bytes are read from the disk as the library asks for them: no path a file names (a link to
 * another file, values kept in another file) reaches the computer. A link is named and not followed all the same: a
 * path inside the file is walked one name at a time, and each name is looked at before the library goes through it.
 */
import { closeSync, fstatSync, openSync, readSync, realpathSync } from "node:fs";
import { relative, resolve } from "node:path";
import { workspacePath } from "@kinquiria/harness";
import { refuseApplicationFolder } from "./application-folder.js";
import { domainAsync, InvalidParams, refusal } from "./errors.js";
import type { Methods } from "./methods.js";

/** The most groups, tables and links one answer names. */
export const HDF5_MAX_ENTRIES = 5000;
/** The most cells one answer holds, and what is read when nothing is asked. */
export const HDF5_MAX_CELLS = 5000;
export const HDF5_ROWS = 100;
export const HDF5_COLUMNS = 20;
/** The most bytes read for one answer: a row of very long texts is cut to fewer rows. */
const MAX_WINDOW_BYTES = 8 * 1024 * 1024;
/** A longer text in a cell is cut. */
const MAX_CELL_CHARS = 200;

type TreeResult = Methods["hdf5.tree"]["result"];
type Entry = TreeResult["entries"][number];
type WindowResult = Methods["hdf5.window"]["result"];
type Values = WindowResult["values"];

type H5 = typeof import("h5wasm");
type H5File = InstanceType<H5["File"]>;
type H5Dataset = InstanceType<H5["Dataset"]>;
type Metadata = H5Dataset["metadata"];

/** The library is loaded by the first file that is opened, never when the server starts. */
let loading: Promise<H5> | undefined;
const library = (): Promise<H5> => {
  // Not `h5wasm/node`: that build gives the library the whole file system of the computer.
  loading ??= import("h5wasm").then(async (h5) => {
    await h5.ready;
    return h5;
  });
  return loading;
};

const SIGNATURE = Buffer.from([0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Whether the bytes of an HDF5 file start here: at 0, or after a block of the user's at 512, 1024, 2048… */
function isHdf5(fd: number, size: number): boolean {
  const head = Buffer.alloc(SIGNATURE.length);
  for (let at = 0; at + head.length <= size && at <= 1024 * 1024; at = at === 0 ? 512 : at * 2)
    if (readSync(fd, head, 0, head.length, at) === head.length && head.equals(SIGNATURE))
      return true;
  return false;
}

/** The name of the open file in the library's own file system. */
const INSIDE = "/open.h5";
/** What this code uses of the file system Emscripten gives the library. */
interface InsideNode {
  usedBytes: number;
  stream_ops: Record<string, unknown>;
}
interface InsideFs {
  writeFile(path: string, data: Uint8Array): void;
  lookupPath(path: string): { node: InsideNode };
  unlink(path: string): void;
}

/**
 * Puts one file of the disk in the library's file system: an empty file there that says the size of the real one
 * and answers each read with the bytes of that place on the disk (the way Emscripten's own lazy files do).
 */
function putInside(h5: H5, fd: number, size: number): void {
  const fs = h5.Module.FS as unknown as InsideFs;
  fs.writeFile(INSIDE, new Uint8Array(0));
  const { node } = fs.lookupPath(INSIDE);
  node.usedBytes = size;
  node.stream_ops = {
    ...node.stream_ops,
    read: (
      _stream: unknown,
      buffer: Uint8Array,
      offset: number,
      length: number,
      position: number,
    ) =>
      position >= size
        ? 0
        : readSync(fd, buffer, offset, Math.min(length, size - position), position),
    write: () => {
      throw new Error("the file is only read");
    },
  };
}

/** HDF5's classes of types, by the number the library gives. */
const CLASS = {
  integer: 0,
  float: 1,
  string: 3,
  compound: 6,
  enum: 8,
} as const;
const CLASS_NAMES: Readonly<Record<number, string>> = {
  2: "time",
  4: "bit field",
  5: "opaque",
  7: "reference",
  9: "variable length",
  10: "array",
  11: "complex",
};

/** "float64", "uint8", "text": the type of the values by the name a person who computes knows. */
function typeName(metadata: Metadata): string {
  const bits = metadata.size * 8;
  switch (metadata.type) {
    case CLASS.integer:
      return `${metadata.signed ? "int" : "uint"}${bits}`;
    case CLASS.float:
      return `float${bits}`;
    case CLASS.string:
      return "text";
    case CLASS.compound:
      return "compound";
    case CLASS.enum:
      return "enum";
    default:
      return CLASS_NAMES[metadata.type] ?? "unknown";
  }
}

function valuesOf(metadata: Metadata): Values | undefined {
  switch (metadata.type) {
    case CLASS.integer:
    case CLASS.float:
      return "number";
    case CLASS.string:
    case CLASS.enum:
      return "text";
    case CLASS.compound:
      return "compound";
    default:
      return undefined;
  }
}

/** A number as it is written with the fewest digits that read back the same: a float32 is not given float64's tail. */
function numberText(value: number, bytes: number): string {
  if (bytes >= 8 || !Number.isFinite(value)) return String(value);
  const half = (Math as { f16round?: (x: number) => number }).f16round;
  const [round, most] = bytes <= 2 && half !== undefined ? [half, 5] : [Math.fround, 9];
  for (let digits = 1; digits <= most; digits++) {
    const short = Number(value.toPrecision(digits));
    if (round(short) === round(value)) return String(short);
  }
  return String(value);
}

const cut = (text: string): string =>
  text.length > MAX_CELL_CHARS ? `${text.slice(0, MAX_CELL_CHARS)}…` : text;

/** One value as the text of a cell. */
function cellText(value: unknown, metadata: Metadata | undefined): string {
  if (typeof value === "number") {
    if (metadata?.type === CLASS.enum && metadata.enum_type !== undefined) {
      const name = Object.entries(metadata.enum_type.members).find(([, at]) => at === value)?.[0];
      if (name !== undefined) return cut(name);
    }
    return numberText(value, metadata?.type === CLASS.float ? metadata.size : 8);
  }
  if (typeof value === "bigint" || typeof value === "boolean") return String(value);
  if (typeof value === "string") return cut(value);
  if (value === null || value === undefined) return "";
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    const parts = Array.from(value as ArrayLike<unknown>, (part) => cellText(part, undefined));
    return cut(`[${parts.join(", ")}]`);
  }
  return "";
}

const joined = (group: string, name: string): string => (group === "" ? name : `${group}/${name}`);

export interface Hdf5ServiceOptions {
  readonly projectDir: string;
}

export function createHdf5Service(options: Hdf5ServiceOptions) {
  /** The file inside the project, the way `files.read` confines it. */
  const confine = (path: string): string => {
    if (path.includes("\0")) throw new InvalidParams("path must not contain a NUL byte");
    const root = realpathSync(options.projectDir);
    refuseApplicationFolder(relative(root, resolve(root, path)));
    return workspacePath(options.projectDir, path);
  };

  /** Opens the file for reading, gives it to `work`, and closes it whatever happens. */
  async function withFile<T>(path: string, work: (file: H5File, h5: H5) => T): Promise<T> {
    return domainAsync(async () => {
      const target = confine(path);
      let fd: number;
      try {
        fd = openSync(target, "r");
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | undefined)?.code;
        if (code === "ENOENT" || code === "ENOTDIR") throw refusal("not_found", "not found");
        throw error;
      }
      try {
        const stat = fstatSync(fd);
        if (!stat.isFile()) throw refusal("rejected", "not a file");
        if (!isHdf5(fd, stat.size)) throw refusal("rejected", "This file is not written as HDF5.");
        const h5 = await library();
        putInside(h5, fd, stat.size);
        try {
          const file = new h5.File(INSIDE, "r");
          // The library answers a file it cannot open with no file, not with an error.
          if (file.file_id < 0n) throw refusal("rejected", "This file could not be read as HDF5.");
          try {
            return work(file, h5);
          } finally {
            file.close();
          }
        } finally {
          (h5.Module.FS as unknown as InsideFs).unlink(INSIDE);
        }
      } finally {
        closeSync(fd);
      }
    });
  }

  type Looked =
    | { readonly kind: "group" | "dataset" | "type" }
    | { readonly kind: "link"; readonly to: string }
    | undefined;

  /**
   * What one name is, without going through it when it is a link: a link by name and a link to another file are
   * asked for first, by calls that read the link itself; only a name that is neither is opened.
   */
  function look(file: H5File, h5: H5, path: string): Looked {
    const soft = file.get_link(path) as string | null;
    if (typeof soft === "string") return { kind: "link", to: soft };
    const outside = file.get_external_link(path) as { filename?: string; obj_path?: string };
    if (typeof outside.filename === "string")
      return { kind: "link", to: `${outside.filename}:${outside.obj_path ?? ""}` };
    const type = file.get_type(path);
    if (type === h5.Module.H5G_GROUP) return { kind: "group" };
    if (type === h5.Module.H5G_DATASET) return { kind: "dataset" };
    if (type === h5.Module.H5G_TYPE) return { kind: "type" };
    // A link of a kind this code does not know is not gone through either.
    if (type === h5.Module.H5G_LINK || type === h5.Module.H5G_UDLINK)
      return { kind: "link", to: "" };
    return undefined;
  }

  const attributesOf = (file: H5File, h5: H5, path: string): number =>
    h5.Module.get_attribute_names(file.file_id, path).length;

  /** `hdf5.tree`: every group and table of the file, a group before what it holds, names in the file's own order. */
  async function tree({ path }: Methods["hdf5.tree"]["params"]): Promise<TreeResult> {
    return withFile(path, (file, h5) => {
      const entries: Entry[] = [];
      let truncated = false;
      const walk = (group: string): void => {
        const names = h5.Module.get_names(file.file_id, group === "" ? "/" : group, false);
        for (const name of names) {
          if (entries.length >= HDF5_MAX_ENTRIES) {
            truncated = true;
            return;
          }
          const at = joined(group, name);
          const found = look(file, h5, at);
          if (found === undefined) continue;
          if (found.kind === "link") entries.push({ path: at, kind: "link" });
          else if (found.kind === "type") entries.push({ path: at, kind: "type" });
          else if (found.kind === "group") {
            entries.push({ path: at, kind: "group", attributes: attributesOf(file, h5, at) });
            walk(at);
          } else {
            const metadata = h5.Module.get_dataset_metadata(file.file_id, at);
            entries.push({
              path: at,
              kind: "dataset",
              shape: metadata.shape ?? [],
              type: typeName(metadata),
              attributes: attributesOf(file, h5, at),
            });
          }
          if (truncated) return;
        }
      };
      walk("");
      return { entries, truncated };
    });
  }

  /** The table a path names, reached one name at a time so that no link is gone through. */
  function datasetAt(file: H5File, h5: H5, dataset: string): H5Dataset {
    const names = dataset.split("/").filter((name) => name !== "");
    if (names.length === 0 || names.some((name) => name === "." || name === ".."))
      throw refusal("not_found", "not found");
    let at = "";
    for (const [index, name] of names.entries()) {
      at = joined(at, name);
      const found = look(file, h5, at);
      if (found === undefined) throw refusal("not_found", "not found");
      if (found.kind === "link")
        throw refusal("rejected", "{dataset} is a link to another place. Links are not followed.", {
          dataset,
        });
      const last = index === names.length - 1;
      if (found.kind !== (last ? "dataset" : "group"))
        throw refusal("rejected", "{dataset} is not a table of this file.", { dataset });
    }
    return new h5.Dataset(file.file_id, at);
  }

  /**
   * Whether these values can be read. The library's own read says nothing when it fails (a way of packing it was not
   * built with, a file that was cut), and what it then gives is not the file's: so the same read is asked first, for
   * its answer alone.
   */
  function canRead(
    file: H5File,
    h5: H5,
    path: string,
    metadata: Metadata,
    taken: readonly number[],
  ): boolean {
    const { Module } = h5;
    const count = taken.map(BigInt);
    const at = Module._malloc(Math.max(1, metadata.size) * taken.reduce((a, b) => a * b, 1));
    if (at === 0) return false;
    try {
      const status = Module.get_dataset_data(
        file.file_id,
        path,
        taken.length === 0 ? null : count,
        taken.length === 0 ? null : count.map(() => 0n),
        taken.length === 0 ? null : count.map(() => 1n),
        BigInt(at),
      );
      if (status >= 0 && metadata.vlen)
        if (taken.length === 0) Module.reclaim_vlen_memory(file.file_id, path, "", BigInt(at));
        else Module.reclaim_vlen_memory_count(file.file_id, path, "", BigInt(at), count);
      return status >= 0;
    } finally {
      Module._free(at);
    }
  }

  /** `hdf5.window`: the first rows and columns of one table, as the text of its cells. */
  async function window(params: Methods["hdf5.window"]["params"]): Promise<WindowResult> {
    const wantRows = params.rows ?? HDF5_ROWS;
    const wantColumns = params.columns ?? HDF5_COLUMNS;
    if (wantRows < 1 || wantColumns < 1 || wantRows * wantColumns > HDF5_MAX_CELLS)
      throw new InvalidParams(
        `rows and columns must be at least 1 and hold at most ${HDF5_MAX_CELLS} cells`,
      );
    const { dataset } = params;
    return withFile(params.path, (file, h5) => {
      const data = datasetAt(file, h5, dataset);
      const metadata = data.metadata;
      if (metadata.virtual_sources !== undefined && metadata.virtual_sources.length > 0)
        throw refusal(
          "rejected",
          "{dataset} takes its values from other files. They are not read.",
          { dataset },
        );
      if (metadata.shape === null)
        throw refusal("rejected", "{dataset} holds no values.", { dataset });
      const values = valuesOf(metadata);
      if (values === undefined)
        throw refusal(
          "rejected",
          "{dataset} holds values of a kind that cannot be shown as a table ({type}).",
          { dataset, type: typeName(metadata) },
        );
      const shape = metadata.shape;
      const type = typeName(metadata);
      const members = values === "compound" ? (metadata.compound_type?.members ?? []) : [];
      // A table of records has its fields for columns; any other has its second axis.
      const across = values === "compound" ? 1 : (shape[1] ?? 1);
      const columns = Math.min(wantColumns, values === "compound" ? members.length : across);
      let rows = Math.min(wantRows, shape[0] ?? 1);
      const rowBytes = Math.max(1, metadata.size) * Math.max(1, Math.min(wantColumns, across));
      if (rowBytes > MAX_WINDOW_BYTES)
        throw refusal("rejected", "One row of {dataset} is too large to be shown.", { dataset });
      rows = Math.min(rows, Math.max(1, Math.floor(MAX_WINDOW_BYTES / rowBytes)));
      const names =
        values === "compound"
          ? members.slice(0, columns).map((member) => member.name)
          : Array.from({ length: columns }, (_, at) => String(at + 1));
      const base = { dataset, shape, values, type, columns: names };
      if (shape.some((length) => length === 0)) return { ...base, rows: [] };

      // The first two axes are the rows and the columns; every other axis is at its first place.
      const taken = shape.map((_, axis) =>
        axis === 0 ? rows : axis === 1 && values !== "compound" ? columns : 1,
      );
      if (!canRead(file, h5, data.path, metadata, taken))
        throw refusal(
          "rejected",
          "{dataset} could not be read. It may be packed in a way this viewer does not know.",
          { dataset },
        );
      const read = shape.length === 0 ? data.value : data.slice(taken.map((count) => [0, count]));
      const flat: ArrayLike<unknown> =
        Array.isArray(read) || ArrayBuffer.isView(read) ? (read as ArrayLike<unknown>) : [read];
      const table: string[][] = [];
      for (let row = 0; row < rows; row++) {
        if (values === "compound") {
          const record = flat[row];
          const fields: ArrayLike<unknown> = Array.isArray(record) ? record : [];
          table.push(names.map((_, at) => cellText(fields[at], members[at])));
        } else
          table.push(names.map((_, column) => cellText(flat[row * columns + column], metadata)));
      }
      const fixed = shape.length - (values === "compound" ? 1 : 2);
      return { ...base, rows: table, ...(fixed > 0 ? { fixed } : {}) };
    });
  }

  return { tree, window };
}
