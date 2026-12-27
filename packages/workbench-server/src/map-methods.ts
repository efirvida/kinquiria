/** Maps of notes: the schemas of the protocol. Browser-safe: no Node import. */
import { empty, revision } from "./common-schemas.js";
import { type Canvas, validateCanvas } from "./json-canvas.js";
import {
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
} from "./schema.js";

/**
 * A JSON Canvas 1.0 document. Only the first problem is reported, so it is also the message of an
 * `invalid_params`. Unknown keys are allowed at every level: the file outlives the app.
 */
const canvas: Schema<Canvas> = {
  check: (value, path, problems) => {
    const [first] = validateCanvas(value);
    if (first !== undefined) problems.push(`${path}: ${first}`);
  },
};

const mapEmbed = tagged("kind", {
  // `quote`: the passage the note is anchored on, as its reference holds it (ADR-0063).
  note: object(
    { kind: lit("note"), title: str(), excerpt: str() },
    { anchor: str(), quote: str() },
  ),
  // `madeIn`: the notebook whose output the file is, when it was kept from one (ADR-0062 decision 7).
  image: object({ kind: lit("image") }, { madeIn: nonEmpty() }),
  missing: object({ kind: lit("missing") }),
  file: object({ kind: lit("file"), mediaType: nonEmpty() }, { madeIn: nonEmpty() }),
});

const mapLink = object(
  { target: nonEmpty(), kind: oneOf(["ref", "claim", "other"]), resolved: bool() },
  { unchecked: lit(true) },
);

export const MAP_METHODS = {
  "map.list": {
    params: empty,
    // `truncated`: more maps exist than were listed (the scan is bounded).
    result: object(
      {
        maps: array(
          object({ path: nonEmpty(), nodes: int(), edges: int(), revision }, { problem: str() }),
        ),
      },
      { truncated: lit(true) },
    ),
  },
  "map.read": {
    params: object({ path: nonEmpty() }),
    result: object({
      canvas,
      revision,
      /** By node id, for each `file` node. */
      embeds: record(mapEmbed),
      /** By node id, for each `text` node that holds a wikilink. */
      links: record(array(mapLink)),
    }),
  },
  // The cards the agent suggests for the map, each where it is drawn; `agent.suggestion.decide` decides one.
  "map.suggestions": {
    params: object({ path: nonEmpty() }),
    result: object({
      path: nonEmpty(),
      cards: array(
        object(
          {
            proposalId: nonEmpty(),
            title: nonEmpty(),
            text: str(),
            place: object({ x: num(), y: num(), width: num(), height: num() }),
          },
          {
            why: str(),
            to: nonEmpty(),
            label: nonEmpty(),
            reference: nonEmpty(),
            page: int(),
          },
        ),
      ),
    }),
  },
  "map.save": {
    params: object({ path: nonEmpty(), canvas, baseRevision: nonEmpty() }),
    result: object({ revision }),
  },
  // A new map at `path`, or, given a bare `name`, in the folder new maps go in (`locations.maps`, else `maps/`). It
  // holds `canvas`, and nothing without it.
  "map.create": {
    params: object({}, { path: nonEmpty(), name: nonEmpty(), canvas }),
    result: object({ path: nonEmpty(), revision }),
  },
  // The map's file under another name in the same folder; a map already called so is refused.
  "map.rename": {
    params: object({ path: nonEmpty(), name: nonEmpty() }),
    result: object({ path: nonEmpty(), revision }),
  },
  // The notes, references and claims a map shows stay: it only names them.
  "map.delete": { params: object({ path: nonEmpty() }, { forGood: lit(true) }), result: empty },
} as const;

export const MAP_EVENTS = {
  "map.changed": object({ path: nonEmpty(), revision }),
} as const;
