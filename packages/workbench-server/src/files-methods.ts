/** The files of the project: the schemas of the protocol. Browser-safe: no Node import. */

import { FORMAT_IDS, TEXT_ENCODINGS } from "@kinquiria/formats";
import { empty, isRecord } from "./common-schemas.js";
import {
  anything,
  array,
  bool,
  int,
  lit,
  nonEmpty,
  num,
  object,
  oneOf,
  record,
  type Schema,
  str,
  tagged,
  variants,
} from "./schema.js";

/** A stretch of a text: its start and its end, as offsets. */
const span: Schema<readonly [number, number]> = {
  check: (value, path, problems) => {
    if (!Array.isArray(value) || value.length !== 2)
      return void problems.push(`${path}: expected a [start, end] pair`);
    int().check(value[0], `${path}[0]`, problems);
    int().check(value[1], `${path}[1]`, problems);
  },
};

export const fileEntry = object(
  { path: nonEmpty(), name: nonEmpty(), kind: oneOf(["file", "dir"]) },
  { size: int(), status: oneOf(["modified", "new"]), generated: lit(true) },
);

const pictureBox = object({ x: int(), y: int(), width: int(), height: int() });

/** A page of a table of numbers, as the text of its cells (`hdf5.window` says what each is). */
const tablePage = {
  shape: array(int()),
  values: oneOf(["number", "text", "compound"]),
  type: nonEmpty(),
  at: array(int()),
  fromRow: int(),
  fromColumn: int(),
  totalRows: int(),
  totalColumns: int(),
  columns: array(str()),
  rows: array(array(str())),
} as const;

/**
 * What is drawn of a mesh, as lists of numbers in base 64 with the least byte first: `positions`, x, y and z of each point from
 * the middle of the box of the mesh (32-bit decimals); `triangles` and `lines`, the points of each (32-bit whole numbers); `edges`,
 * a byte for each triangle that says which of its sides are sides of a face of the mesh (1, 2 and 4).
 */
const meshShape = object({ positions: str(), triangles: str(), edges: str(), lines: str() });
/** Which numbers of the file: `component` is absent for the size of a vector, and for a field of one number. */
const meshField = object({ name: str(), on: oneOf(["points", "cells"]) }, { component: int() });

const fileContent = tagged("kind", {
  text: object({ kind: lit("text"), text: str(), truncated: bool() }),
  image: object({ kind: lit("image"), mediaType: str(), dataUrl: str(), bytes: int() }),
  pdf: object({ kind: lit("pdf"), bytes: int(), byteHash: nonEmpty() }),
  binary: object({ kind: lit("binary"), bytes: int() }, { mediaType: str() }),
});

const formatId = oneOf(FORMAT_IDS);

/**
 * `files.read2` (ADR-0060 §2): the document service's read, told apart by `format`. `facts` are what the server derives
 * from the file; `content` is the text, or the parsed JSON for a notebook and a canvas, and is absent when the file is
 * streamed or above `maxBytes`, with `limit` saying why. `revision` is `sha256:<hex>` of the bytes.
 */
const documentBase = {
  path: nonEmpty(),
  candidates: array(formatId),
  bytes: int(),
  revision: nonEmpty(),
  /** When the file was last written, as an ISO date. */
  modified: nonEmpty(),
};

const documentContent: Schema<{ text: string } | { json: unknown }> = {
  check: (value, path, problems) => {
    if (!isRecord(value)) return void problems.push(`${path}: expected an object`);
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === "text" && typeof value.text === "string") return;
    if (keys.length === 1 && keys[0] === "json") return;
    problems.push(`${path}: expected { text: string } or { json: unknown }`);
  },
};

const documentOptional = {
  mediaType: str(),
  /** The viewer that opens it (ADR-0060 §3): an association of `project.yaml`, the manuscript location, or the default. */
  viewer: nonEmpty(),
  viewerFrom: oneOf(["association", "location", "default"]),
  /** Associations of `project.yaml` that could not apply (a broken glob, a text viewer on binary bytes). */
  problems: array(str()),
  content: documentContent,
  /** How a text file is written; a save keeps it unless it is given another. */
  encoding: oneOf(TEXT_ENCODINGS),
  /** A figure or a table the application keeps: it is looked at, and a copy of it is the person's to change. */
  kept: lit(true),
  /** The person keeps this file as it came: since when, and whether another program changed it after that. */
  original: object({ at: nonEmpty(), changed: bool() }),
  /** It was copied from another computer: which one, its path there, when, and what was run there before it was written. */
  came: object(
    { computer: nonEmpty(), path: nonEmpty(), at: nonEmpty(), changed: bool() },
    { line: nonEmpty(), number: nonEmpty(), modules: array(nonEmpty()) },
  ),
  /** Present when the content is not offered or must not be edited, with the reason in words. */
  limit: object({ editable: lit(false), reason: nonEmpty() }),
};

export const documentRead = variants("format", {
  text: object({ ...documentBase, facts: object({}) }, documentOptional),
  markdown: object({ ...documentBase, facts: object({}) }, documentOptional),
  latex: object(
    {
      ...documentBase,
      facts: object(
        { outline: array(object({ level: int(), title: str(), line: int() })) },
        { title: str() },
      ),
    },
    documentOptional,
  ),
  csv: object(
    {
      ...documentBase,
      facts: object({
        delimiter: oneOf([",", "\t"]),
        columns: array(str()),
        totalRows: int(),
      }),
    },
    documentOptional,
  ),
  ipynb: object(
    { ...documentBase, facts: object({ cells: int() }, { language: nonEmpty(), problem: str() }) },
    documentOptional,
  ),
  canvas: object(
    { ...documentBase, facts: object({ nodes: int(), edges: int() }, { problem: str() }) },
    documentOptional,
  ),
  image: object({ ...documentBase, facts: object({}) }, documentOptional),
  /** The data read from a chart (ADR-0082): how much there is in it, or why it cannot be read. */
  chart: object(
    { ...documentBase, facts: object({ series: int(), points: int() }, { problem: str() }) },
    documentOptional,
  ),
  /** A figure of several panels (ADR-0088): how many it has, or why it cannot be read. */
  figure: object(
    { ...documentBase, facts: object({ panels: int() }, { problem: str() }) },
    documentOptional,
  ),
  /** What a data package says of itself (ADR-0106): how many files it names, or why it cannot be read. */
  crate: object(
    { ...documentBase, facts: object({ files: int() }, { problem: str() }) },
    documentOptional,
  ),
  /** A molecule: the page reads its text. */
  molecule: object({ ...documentBase, facts: object({}) }, documentOptional),
  pdf: object({ ...documentBase, facts: object({ byteHash: nonEmpty() }) }, documentOptional),
  media: object({ ...documentBase, facts: object({}) }, documentOptional),
  /** An HDF5 file: what it holds is asked of `hdf5.tree`, never read with the file. */
  hdf5: object({ ...documentBase, facts: object({}) }, documentOptional),
  /** A FITS file: `fits.open` says what it holds. */
  fits: object({ ...documentBase, facts: object({}) }, documentOptional),
  /** A mesh, with the numbers it has on its points or cells: `mesh.open` reads it. `text`: it is written as text. */
  mesh: object({ ...documentBase, facts: object({ text: bool() }) }, documentOptional),
  binary: object({ ...documentBase, facts: object({}) }, documentOptional),
});

export const FILES_METHODS = {
  "files.tree": {
    params: object({}, { dir: str(), includeHidden: bool() }),
    /** `changed`: what changed in the whole project since the last snapshot, a new folder counting as one. */
    result: object({ entries: array(fileEntry), vcs: oneOf(["git", "none"]), changed: int() }),
  },
  /** Files whose path contains the words, for the search box: names only, folders the tree hides left out. */
  "files.find": {
    /**
     * `only`: the files to look among, as in `files.search`: "*.png, figures/". `own`: only the person's own work, with nothing
     * of a folder that a build or an environment fills: what the lists of work show, and what a figure takes as a panel.
     */
    params: object({ query: str() }, { limit: int(), only: str(), own: bool() }),
    /** `truncated`: more files match, or the project has more files than the search looks at. */
    result: object({
      files: array(object({ path: nonEmpty(), name: nonEmpty() })),
      truncated: bool(),
    }),
  },
  /** Of these paths, the files that are still there. For what a window remembers from another day. */
  "files.exists": {
    params: object({ paths: array(nonEmpty()) }),
    result: object({ paths: array(nonEmpty()) }),
  },
  "files.read": {
    params: object({ path: nonEmpty() }, { maxBytes: int() }),
    result: fileContent,
  },
  // ADR-0060: the generic document service. `files.read` keeps its `kind`-tagged result until the renderer moves to
  // `files.read2` (R2); both are answered by the same server.
  "files.read2": {
    // `as: "text"` reads a table, a notebook, a map or an SVG as the text it is (Open as, Text).
    params: object({ path: nonEmpty() }, { maxBytes: int(), as: lit("text") }),
    result: documentRead,
  },
  /**
   * The rows of a table by range (ADR-0072 decision 9): the way to read one that is too large to be offered whole. `from`
   * counts data rows from 0; `revision` says which file the rows are of, so a page of a changed file is not mixed in.
   */
  "files.rows": {
    params: object({ path: nonEmpty(), from: int(), count: int() }),
    result: object({
      columns: array(str()),
      rows: array(array(str())),
      totalRows: int(),
      delimiter: oneOf([",", "\t", ";"]),
      revision: nonEmpty(),
    }),
  },
  /**
   * The lines of the project's text files that hold the words (Search in files). Folders the tree hides, files over 2 MB and
   * files that are not text are left out; `truncated` says that there are more matches, or more files, than were looked at.
   */
  "files.search": {
    params: object(
      { query: nonEmpty() },
      // `only`: globs or folders, with commas between (`*.tex, data/`).
      { matchCase: bool(), wholeWord: bool(), regex: bool(), only: str(), limit: int() },
    ),
    result: object({
      files: array(
        object(
          {
            path: nonEmpty(),
            /** A long line is cut around its first match; `ranges` are the matches in `text`, as offsets. */
            hits: array(object({ line: int(), text: str(), ranges: array(span) })),
          },
          /** The application writes this file, so a change of it by hand is lost. */
          { generated: bool() },
        ),
      ),
      matches: int(),
      truncated: bool(),
    }),
  },
  /**
   * Whether the files a data package names are as they were when it was made (ADR-0106), by their size and their SHA-256.
   * `unknown`: it is there, and the package does not say how it was, or there was too much to read. Files of the web and
   * paths that leave the folder of the package are not in the answer: they are never looked at.
   */
  "crate.check": {
    params: object({ path: nonEmpty() }),
    result: object({
      files: array(
        object({ path: nonEmpty(), state: oneOf(["same", "changed", "missing", "unknown"]) }),
      ),
    }),
  },
  /**
   * What is in an HDF5 file of the project (ADR-0060 §10): every group and table, a group before what it holds. A table
   * says its `shape` (empty for one value) and the `type` of its values (`float64`, `int16`, `text`, `compound`…); a
   * link to another place is named and never followed. `truncated`: the file holds more than the 5000 that are named.
   */
  "hdf5.tree": {
    params: object({ path: nonEmpty() }),
    result: object({
      entries: array(
        object(
          { path: nonEmpty(), kind: oneOf(["group", "dataset", "link", "type"]) },
          { shape: array(int()), type: nonEmpty(), attributes: int() },
        ),
      ),
      /** How many attributes the file itself has. */
      attributes: int(),
      truncated: bool(),
    }),
  },
  /**
   * A page of one table of an HDF5 file, as the text of its cells: 100 rows and 20 columns when nothing is asked, 5000
   * cells at most. The last two axes are the rows and the columns; `at` is the place on each of the others, in their
   * order (the first one when it is not said). A list is one column and one value is one row. A table of records
   * (`compound`) has its fields for `columns` and its last axis for rows; any other has the numbers of its columns,
   * from 1. Every place counts from 0. The answer says where its page begins: one asked past the end is the last page,
   * and a place past the end of an axis is its last. It may hold fewer rows than asked, when each is very long. A kind
   * of values that is not numbers, text or records is refused with the reason in words.
   */
  "hdf5.window": {
    params: object(
      { path: nonEmpty(), dataset: nonEmpty() },
      { rows: int(), columns: int(), fromRow: int(), fromColumn: int(), at: array(int()) },
    ),
    result: object({
      dataset: nonEmpty(),
      ...tablePage,
    }),
  },
  /**
   * The attributes of a table, of a group (`of`, its path) or of an HDF5 file itself (without `of`), each as text: 100 at most, and `more` says how many are left. One
   * that is not shown says why in `notShown`: it holds no value (`empty`), values of a `kind` that is not numbers or
   * text (`type` names it), more than 32 kB (`large`), or it could not be read (`unreadable`).
   */
  "hdf5.attributes": {
    params: object({ path: nonEmpty() }, { of: nonEmpty() }),
    result: object({
      attributes: array(
        object(
          { name: str() },
          {
            value: str(),
            notShown: oneOf(["empty", "kind", "large", "unreadable"]),
            type: nonEmpty(),
          },
        ),
      ),
      more: int(),
    }),
  },
  /**
   * A mesh of the project (ADR-0060 §10): what it has, and its outside to be drawn. `less`: it has more triangles than can be
   * drawn well, and its shape has less detail. `solid`: it has cells with volume, that `mesh.cut` can cut.
   */
  "mesh.open": {
    params: object({ path: nonEmpty() }),
    result: object({
      facts: object({
        points: int(),
        cells: int(),
        low: array(num()),
        high: array(num()),
        solid: bool(),
        less: bool(),
        fields: array(object({ name: str(), on: oneOf(["points", "cells"]), components: int() })),
      }),
      shape: meshShape,
    }),
  },
  /**
   * The numbers of a field on the outside of a mesh, as 32-bit decimals in base 64: one for each point of its shape, or, when
   * they are of the cells, one for each triangle and then for each line. `range`, of the whole mesh; absent with no number.
   */
  "mesh.values": {
    params: object({ path: nonEmpty(), field: meshField }),
    result: object({ values: str() }, { range: object({ min: num(), max: num() }) }),
  },
  /** What the plane at `at` of an axis, in the numbers of the file, cuts of the cells with volume, and a field on it. */
  "mesh.cut": {
    params: object(
      { path: nonEmpty(), axis: oneOf(["x", "y", "z"]), at: num() },
      { field: meshField },
    ),
    result: object({ shape: meshShape }, { values: str() }),
  },
  /**
   * The parts of a FITS file (ADR-0060 §10), in order: a picture, a table, or none, that has only its header. `shape` as the
   * numbers are written: planes, rows, columns. `cards`: what the header says, but how the numbers are written. `sky`: where in
   * the sky the picture is, when it is a plane that touches it (`TAN`): the longitude is the axis `first`, `matrix` has the
   * degrees of each step.
   */
  "fits.open": {
    params: object({ path: nonEmpty() }),
    result: object({
      parts: array(
        object(
          {
            name: str(),
            kind: oneOf(["image", "table", "none"]),
            shape: array(int()),
            cards: array(object({ name: str(), value: str() })),
            moreCards: int(),
          },
          {
            version: int(),
            type: nonEmpty(),
            sky: object({
              frame: oneOf(["equatorial", "galactic", "ecliptic"]),
              first: int(),
              pixel: array(num()),
              place: array(num()),
              matrix: array(num()),
            }),
            /** The header says where in the sky it is in a way that is not read. */
            skyNotRead: lit(true),
          },
        ),
      ),
      more: bool(),
    }),
  },
  /** A page of a table of a FITS file, or of the numbers of a picture, as `hdf5.window` gives it. */
  "fits.window": {
    params: object(
      { path: nonEmpty(), part: int() },
      { rows: int(), columns: int(), fromRow: int(), fromColumn: int(), at: array(int()) },
    ),
    result: object({ ...tablePage }),
  },
  /**
   * What is seen of a picture of a FITS file: the numbers of a `box` of it, counted from its lower left corner, or of all of it,
   * with `most` along each side at most (2048). When it has more, each is the mean of `step` by `step`. `values`: 32-bit
   * decimals in base 64, row after row from the bottom, NaN where there is none. `range`, only of the whole plane: its least
   * and greatest number, and the two that have nearly all between them.
   */
  "fits.picture": {
    params: object(
      { path: nonEmpty(), part: int(), most: int() },
      { at: array(int()), box: pictureBox },
    ),
    result: object(
      { width: int(), height: int(), step: int(), box: pictureBox, values: str() },
      // `exact`: the values are of 64 bits, and not of 32.
      { range: object({ min: num(), max: num(), low: num(), high: num() }), exact: lit(true) },
    ),
  },
  /**
   * A picture in base 64 beside a file, under the first name that is free: the view that a viewer draws of it, with its name, or
   * one that is pasted in a text, with `name`.
   */
  "files.picture": {
    params: object({ path: nonEmpty(), picture: nonEmpty() }, { name: nonEmpty() }),
    result: object({ path: nonEmpty() }),
  },
  /** A text file as the last snapshot of the project has it; no `text` when it is not in one, or is not text. */
  "files.snapshot": { params: object({ path: nonEmpty() }), result: object({}, { text: str() }) },
  /**
   * A copy of a file beside it, under a name that is free (`name-copy.ext`). The copy of a kept figure or table goes to the
   * folder of the project, where the person has it at hand, with its own name when it is free. `to`: the folder of the copy
   * (empty: the one of the project), where it keeps its name when that is free. A folder is copied with all that it has, but
   * for links and what is of git; it has no `revision`.
   */
  "files.copy": {
    params: object({ path: nonEmpty() }, { to: str() }),
    result: object({ path: nonEmpty() }, { revision: nonEmpty() }),
  },
  "files.write": {
    params: object(
      { path: nonEmpty(), baseRevision: nonEmpty() },
      // `encoding`: how to write the text from now on; without it the file keeps its own.
      { text: str(), json: anything(), encoding: oneOf(TEXT_ENCODINGS) },
    ),
    result: object({ revision: nonEmpty() }),
  },
  "files.create": {
    params: object({ path: nonEmpty() }, { text: str(), json: anything() }),
    result: object({ revision: nonEmpty() }),
  },
  // A new folder, parents included; an existing path is refused. Confined like `files.create`.
  "files.mkdir": { params: object({ path: nonEmpty() }), result: empty },
  "files.rename": { params: object({ from: nonEmpty(), to: nonEmpty() }), result: empty },
  // A file is deleted at the revision the person saw (`conflict` otherwise); a directory goes with what it has.
  "files.delete": {
    params: object({ path: nonEmpty() }, { revision: nonEmpty(), forGood: lit(true) }),
    result: empty,
  },
  // Original data: the file is kept as it came, with its fingerprint, until the person says otherwise.
  "files.original": { params: object({ path: nonEmpty(), keep: bool() }), result: empty },
} as const;

export const FILES_EVENTS = {
  /** `revisions` is by path, `absent` for a path that no longer exists, for the changes the document service made. */
  "files.changed": object({ paths: array(nonEmpty()) }, { revisions: record(nonEmpty()) }),
} as const;
