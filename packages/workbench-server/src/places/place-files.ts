/**
 * The files of a place where an analysis is (ADR-0108, decisions 14 and 19): this computer or another one. Who uses them
 * does not know which. A path is of that place, with its own rules: nobody outside of it joins or cuts one with the rules
 * of this computer.
 */
export interface PlaceEntry {
  readonly name: string;
  readonly kind: "file" | "folder" | "link" | "other";
  readonly bytes: number;
  /** In milliseconds. Some places only know the second. */
  readonly changed: number;
}
export type PlaceStat = Omit<PlaceEntry, "name">;

/**
 * `gone`: there is no connection. `silent`: there is one, and this was not answered in its time. `changed`: what is there is
 * not what was read.
 */
export type PlaceProblem =
  | "not_found"
  | "denied"
  | "exists"
  | "not_empty"
  | "changed"
  | "too_large"
  | "gone"
  | "silent"
  | "failed";

export class PlaceError extends Error {
  constructor(
    readonly problem: PlaceProblem,
    /** What the place said, in its words. */
    readonly said = "",
  ) {
    super(said === "" ? problem : `${problem}: ${said}`);
  }
}

export interface PlaceFiles {
  /** The whole path of what is written, with no links in it. An empty one is where a person begins there. */
  real(path: string): Promise<string>;
  join(folder: string, name: string): string;
  /** Follows a link. */
  stat(path: string): Promise<PlaceStat>;
  /** A link is told as a link, whatever it goes to. */
  list(folder: string): Promise<PlaceEntry[]>;
  /** The whole file; one of over `most` bytes is refused before it is read. */
  read(path: string, most: number): Promise<Buffer>;
  /** A part of a large file, shorter than `bytes` only at its end. */
  readPart(path: string, from: number, bytes: number): Promise<Buffer>;
  /**
   * Writes it whole or not at all. `before` is the SHA-256 of what was read, and with another content there it is refused;
   * `new`, when nothing may be there.
   */
  write(path: string, data: Buffer, before: string | "new"): Promise<void>;
  makeFolder(path: string): Promise<void>;
  /** Copies a file there, and what may be done with it. Never takes the place of something that is there. */
  copy(from: string, to: string): Promise<void>;
  /** Never takes the place of something that is there. */
  move(from: string, to: string): Promise<void>;
  /** A file, a link or an empty folder. */
  remove(path: string): Promise<void>;
  /** Of the disk where it is, in bytes; nothing when the place does not say it. */
  space(path: string): Promise<{ readonly free: number; readonly total: number } | undefined>;
  close(): void;
}
