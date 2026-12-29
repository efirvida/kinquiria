/** Analysis in a folder of another computer (ADR-0108, decision 14): the schemas of the protocol. Browser-safe: no Node import. */
import { TEXT_ENCODINGS } from "@kinquiria/formats";
import { empty } from "./common-schemas.js";
import { documentRead, fileEntry } from "./files-methods.js";
import { array, nonEmpty, object, oneOf, str } from "./schema.js";

const farFolder = object({
  id: nonEmpty(),
  computer: nonEmpty(),
  /** The whole path there. */
  path: nonEmpty(),
  /** The last part of it. */
  name: nonEmpty(),
});

/** `path` is inside of the folder, with `/` between its parts, whatever that computer uses. */
export const FOLDERS_METHODS = {
  /** The folders of other computers that this project works in, and the computers that can have one. */
  "folders.list": {
    params: object({}),
    result: object({ folders: array(farFolder), computers: array(nonEmpty()) }),
  },
  /** What folders are in one of a computer, to choose one. With no path, the one where the person begins there. */
  "folders.look": {
    params: object({ computer: nonEmpty() }, { path: str() }),
    result: object({ path: nonEmpty(), folders: array(nonEmpty()) }, { above: nonEmpty() }),
  },
  "folders.add": {
    params: object({ computer: nonEmpty(), path: nonEmpty() }),
    result: object({ folder: farFolder }),
  },
  /** It is only forgotten here: nothing changes there. */
  "folders.remove": { params: object({ id: nonEmpty() }), result: empty },
  "folders.tree": {
    params: object({ id: nonEmpty() }, { dir: str() }),
    result: object({ entries: array(fileEntry) }),
  },
  /** As `files.read2`: a text, or what it is with no content. Of a very long text, its last part, that is not changed here. */
  "folders.read": { params: object({ id: nonEmpty(), path: nonEmpty() }), result: documentRead },
  "folders.write": {
    params: object(
      { id: nonEmpty(), path: nonEmpty(), text: str(), baseRevision: nonEmpty() },
      { encoding: oneOf(TEXT_ENCODINGS) },
    ),
    result: object({ revision: nonEmpty() }),
  },
  "folders.create": { params: object({ id: nonEmpty(), path: nonEmpty() }), result: empty },
  "folders.mkdir": { params: object({ id: nonEmpty(), path: nonEmpty() }), result: empty },
  "folders.rename": {
    params: object({ id: nonEmpty(), from: nonEmpty(), to: nonEmpty() }),
    result: empty,
  },
  /** A file, a link or an empty folder; for good. */
  "folders.delete": { params: object({ id: nonEmpty(), path: nonEmpty() }), result: empty },
} as const;
