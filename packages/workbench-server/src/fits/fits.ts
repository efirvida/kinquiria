/**
 * The FITS files of the project, for their viewer (ADR-0060 §10): the parts of one, a page of a table and what is seen
 * of a picture. The file is read where it is, and only what is on screen goes to the page.
 */
import { domainAsync, InvalidParams, refusal } from "../errors.js";
import { errno } from "../file-io.js";
import { damaged } from "../file-trouble.js";
import type { Methods } from "../methods.js";
import { confineToProject } from "../project-path.js";
import { pageStart, shortest } from "../table-page.js";
import { type CardValue, numberOf, type Part, partsOf } from "./header.js";
import { type Box, seenOf } from "./image.js";
import { hasPlace, skyOf } from "./sky.js";
import { type FitsSource, FitsTrouble, withSource } from "./source.js";
import { cellsOf, columnsOf } from "./table.js";

const MOST_CARDS = 200;
const MOST_CELLS = 5000;
const MOST_CHARS = 200;
/** The most numbers of a picture that are sent, along each side. */
export const FITS_MOST_SIDE = 2048;

type Opened = Methods["fits.open"]["result"];
type Page = Methods["fits.window"]["result"];
type Picture = Methods["fits.picture"]["result"];

function troubled({ reason, what }: FitsTrouble): Error {
  switch (reason) {
    case "kind":
      return refusal("rejected", "This file has something that cannot be shown here: {what}.", {
        what,
      });
    case "large":
      return refusal("rejected", "This file is too large to be shown here.");
    case "short":
    case "not":
      return damaged(reason);
  }
}

/** What only says how the numbers are written. The viewer shows it in another way, or nobody asks for it. */
const HOW =
  /^(?:SIMPLE|XTENSION|BITPIX|NAXIS\d*|EXTEND|PCOUNT|GCOUNT|GROUPS|TFIELDS|THEAP|CHECKSUM|DATASUM|B(?:SCALE|ZERO)|T(?:TYPE|FORM|UNIT|SCAL|ZERO|NULL|DISP|DIM|BCOL)\d+|Z(?:IMAGE|TENSION|BITPIX|NAXIS\d*|TILE\d+|CMPTYPE|NAME\d+|VAL\d+|QUANTIZ|DITHER0|BLANK|PCOUNT|GCOUNT|SIMPLE|EXTEND|BLOCKED|HECKSUM|DATASUM|SCALE|ZERO))$/;

/** Where the picture is in the sky, that is said under the pointer. */
const WHERE = /^(?:WCSAXES|C(?:TYPE|UNIT|RPIX|RVAL|DELT|ROTA)[12]|(?:CD|PC)[12]_[12])$/;

const cut = (text: string): string =>
  text.length > MOST_CHARS ? `${text.slice(0, MOST_CHARS)}…` : text;
const said = (value: CardValue): string =>
  typeof value === "boolean" ? (value ? "true" : "false") : cut(String(value));

/** "float32", "uint16": the kind of the numbers by the name a person who computes knows. */
function typeOf({ header, bitpix }: Part): string {
  if (bitpix < 0) return `float${-bitpix}`;
  const [scale, zero] = [numberOf(header, "BSCALE", 1), numberOf(header, "BZERO")];
  if (scale !== 1 || !Number.isInteger(zero)) return "float64";
  // The standard has no whole numbers without a sign, but of 8 bits, nor with one of 8: they are written moved.
  const signed = bitpix === 8 ? zero === -128 : zero !== 2 ** (bitpix - 1);
  return `${signed ? "int" : "uint"}${bitpix}`;
}

/** Its numbers are whole and are kept multiplied, or moved by one that is not whole. */
const wide = (part: Part): boolean => part.bitpix > 0 && typeOf(part) === "float64";

export function createFitsService({ projectDir }: { readonly projectDir: string }) {
  const reading = <T>(path: string, work: (source: FitsSource) => Promise<T>): Promise<T> =>
    domainAsync(async () => {
      const { target } = confineToProject(projectDir, path, "files");
      try {
        return await withSource(target, work);
      } catch (error) {
        if (error instanceof FitsTrouble) throw troubled(error);
        const code = errno(error);
        if (code === "ENOENT" || code === "ENOTDIR") throw refusal("not_found", "not found");
        throw error;
      }
    });
  const partAt = async (source: FitsSource, index: number): Promise<Part> => {
    const part = (await partsOf(source)).parts[index];
    if (part === undefined) throw refusal("not_found", "not found");
    return part;
  };
  /** The place on each axis that is neither the rows nor the columns: the first one when it is not said. */
  const placesIn = (held: readonly number[], at: readonly number[] | undefined): number[] => {
    if (at !== undefined && at.length !== held.length)
      throw new InvalidParams(`at must name a place on each of the ${held.length} other axes`);
    if (at?.some((place) => place < 0)) throw new InvalidParams("the places of at count from 0");
    return held.map((length, axis) => Math.min(at?.[axis] ?? 0, length - 1));
  };

  return {
    open: ({ path }: Methods["fits.open"]["params"]): Promise<Opened> =>
      reading(path, async (source) => {
        const { parts, more } = await partsOf(source);
        return {
          more,
          parts: parts.map((part) => {
            const { header, kind, shape } = part;
            const name = header.values.get("EXTNAME");
            const version = numberOf(header, "EXTVER");
            const sky = kind === "image" && shape.length > 1 ? skyOf(header) : undefined;
            const cards = header.cards.filter(
              ([key]) =>
                !HOW.test(key) &&
                key !== "EXTNAME" &&
                key !== "EXTVER" &&
                (sky === undefined || !WHERE.test(key)),
            );
            return {
              name: name === undefined ? "" : said(name).trim(),
              kind,
              shape: [...shape],
              ...(version > 0 && { version }),
              ...(kind === "image" && { type: typeOf(part) }),
              cards: cards
                .slice(0, MOST_CARDS)
                .map(([key, value]) => ({ name: key, value: said(value) })),
              moreCards: Math.max(0, cards.length - MOST_CARDS),
              ...(sky === undefined && hasPlace(header) && { skyNotRead: true }),
              ...(sky !== undefined && {
                sky: {
                  ...sky,
                  pixel: [...sky.pixel],
                  place: [...sky.place],
                  matrix: [...sky.matrix],
                },
              }),
            };
          }),
        };
      }),

    window: (params: Methods["fits.window"]["params"]): Promise<Page> => {
      const { rows: wantRows = 100, columns: wantColumns = 20 } = params;
      const { fromRow: askedRow = 0, fromColumn: askedColumn = 0 } = params;
      if (wantRows < 1 || wantColumns < 1 || wantRows * wantColumns > MOST_CELLS)
        throw new InvalidParams(
          `rows and columns must be at least 1 and hold at most ${MOST_CELLS} cells`,
        );
      if (askedRow < 0 || askedColumn < 0)
        throw new InvalidParams("fromRow and fromColumn count from 0");
      return reading(params.path, async (source) => {
        const part = await partAt(source, params.part);
        if (part.kind === "none")
          throw refusal("rejected", "This part of the file has no numbers.");
        const { shape } = part;
        const page = (totalRows: number, totalColumns: number) => {
          const fromRow = pageStart(askedRow, wantRows, totalRows);
          const fromColumn = pageStart(askedColumn, wantColumns, totalColumns);
          return {
            fromRow,
            fromColumn,
            totalRows,
            totalColumns,
            rows: Math.min(wantRows, totalRows - fromRow),
            columns: Math.min(wantColumns, totalColumns - fromColumn),
          };
        };
        if (part.kind === "table") {
          const columns = columnsOf(part);
          const at = page(shape[0] ?? 0, columns.length);
          const seen = columns.slice(at.fromColumn, at.fromColumn + at.columns);
          const cells = await cellsOf(source, part, seen, at.fromRow, at.rows);
          return {
            ...at,
            shape: [at.totalRows],
            values: "compound",
            type: "compound",
            at: [],
            columns: seen.map(({ name }) => cut(name)),
            rows: cells.map((row) => row.map(cut)),
          };
        }
        const flat = shape.length === 1;
        const held = flat ? [] : shape.slice(0, -2);
        const places = placesIn(held, params.at);
        // A list is one column, as the other tables of the application write it.
        const [high, wide] = flat ? [shape[0] as number, 1] : (shape.slice(-2) as [number, number]);
        const at = page(high, wide);
        const box: Box = flat
          ? { x: at.fromRow, y: 0, width: at.rows, height: 1 }
          : { x: at.fromColumn, y: at.fromRow, width: at.columns, height: at.rows };
        const whole = flat ? { ...part, shape: [1, high] } : part;
        const { values } = await seenOf(source, whole, places, box, MOST_CELLS, false);
        const single = Math.abs(part.bitpix) === 32 && part.bitpix < 0;
        return {
          ...at,
          shape: [...shape],
          values: "number",
          type: typeOf(part),
          at: places,
          columns: Array.from({ length: at.columns }, (_, n) => String(at.fromColumn + n + 1)),
          rows: Array.from({ length: at.rows }, (_, row) =>
            Array.from({ length: at.columns }, (_, column) =>
              shortest(values[row * at.columns + column] as number, single ? 4 : 8),
            ),
          ),
        };
      });
    },

    picture: (params: Methods["fits.picture"]["params"]): Promise<Picture> =>
      reading(params.path, async (source) => {
        const part = await partAt(source, params.part);
        const { shape, kind } = part;
        if (kind !== "image" || shape.length < 2)
          throw refusal("rejected", "This part of the file is not a picture.");
        const [height, width] = shape.slice(-2) as [number, number];
        const places = placesIn(shape.slice(0, -2), params.at);
        const asked = params.box ?? { x: 0, y: 0, width, height };
        const box = {
          x: Math.min(Math.max(0, asked.x), width - 1),
          y: Math.min(Math.max(0, asked.y), height - 1),
          width: 0,
          height: 0,
        };
        box.width = Math.min(width, asked.x + asked.width) - box.x;
        box.height = Math.min(height, asked.y + asked.height) - box.y;
        if (box.width < 1 || box.height < 1)
          throw new InvalidParams("params.box: nothing is in it");
        const most = Math.min(FITS_MOST_SIDE, Math.max(1, params.most));
        const { values, range, ...seen } = await seenOf(
          source,
          part,
          places,
          box,
          most,
          params.box === undefined,
        );
        return {
          ...seen,
          box,
          // Only a number that stands for itself is read to its last figure.
          ...(seen.step === 1 && (part.bitpix === -64 || part.bitpix >= 32 || wide(part))
            ? { exact: true, values: Buffer.from(values.buffer).toString("base64") }
            : { values: Buffer.from(Float32Array.from(values).buffer).toString("base64") }),
          ...(range !== undefined && { range }),
        };
      }),
  };
}
