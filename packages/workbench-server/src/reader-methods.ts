/** The PDF reader's protocol schemas (ADR-0056). Browser-safe: no Node or harness import. */
import { array, int, nonEmpty, num, object, oneOf, str } from "./schema.js";

/**
 * Which PDF: a library reference (with the file when it holds several) or a file of the project. A document waiting in
 * Documents to review is the path `inbox:<id>` (`READER_INBOX_PATH`): its stored PDF copy, which has no project path.
 */
const where = { qualifiedRef: nonEmpty(), path: nonEmpty(), byteHash: nonEmpty() };

/** The cells of a table, every row with as many; the first `headRows` are the heads. */
const printedTable = object({ rows: array(array(str())), headRows: int() }, { caption: str() });
const readAs = oneOf(["table", "equation"] as const);

export const READER_METHODS = {
  "reader.open": {
    params: object({}, where),
    result: object(
      { handle: nonEmpty(), byteHash: nonEmpty(), bytes: int(), name: str() },
      { title: str() },
    ),
  },
  /** One chunk of an open PDF, base64, at most `READER_MAX_CHUNK` bytes. */
  "reader.read": {
    params: object({ handle: nonEmpty(), offset: int(), length: int() }),
    result: object({ offset: int(), length: int(), data: str() }),
  },
  /**
   * The figures, tables and formulas of an open PDF as boxes in PDF points at scale 1 (origin top-left,
   * page 1-based), for selecting them with a click. `engine` names what produced them; `degraded` says
   * in words what could not be served. A box that no engine located is not invented: nothing found is `[]`.
   * `headings` are the headings in the text, for the contents of a PDF that brings no bookmarks.
   */
  "reader.objects": {
    params: object({ handle: nonEmpty() }),
    result: object({
      objects: array(
        object(
          {
            page: int(),
            kind: oneOf(["figure", "table", "formula", "image"] as const),
            x: num(),
            y: num(),
            width: num(),
            height: num(),
          },
          { caption: str() },
        ),
      ),
      headings: array(object({ page: int(), y: num(), text: nonEmpty() })),
      engine: str(),
      degraded: array(str()),
    }),
  },
  /**
   * Reads what is printed in a box of a page (points at scale 1): the cells of a table, or the LaTeX of an equation. No model is
   * asked. What is not understood is not guessed: `unread` says why (`empty`: no text there, a scan or a picture; `sign`: one the
   * font does not name; `lines`: several lines or a matrix; `cut`: a part of it is outside the box).
   */
  "reader.extract": {
    params: object({
      handle: nonEmpty(),
      page: int(),
      x: num(),
      y: num(),
      width: num(),
      height: num(),
      as: readAs,
    }),
    result: object(
      {},
      {
        table: printedTable,
        latex: nonEmpty(),
        label: str(),
        unread: oneOf(["empty", "sign", "lines", "cut"] as const),
        sign: str(),
      },
    ),
  },
  /**
   * Sends the picture of a table or of an equation (a PNG as a data URL) to the person's model, which copies what is printed. Asked
   * only by a person who has seen the picture and who gets it (`pictures.looker`).
   */
  "reader.transcribe": {
    params: object({ picture: nonEmpty(), as: readAs }),
    result: object({ by: nonEmpty() }, { table: printedTable, latex: nonEmpty() }),
  },
} as const;

export const READER_MAX_CHUNK = 4 * 1024 * 1024;

/** The reader path of a waiting document's PDF copy: `inbox:D-0007`. */
export const READER_INBOX_PATH = /^inbox:(D-\d+)$/;
