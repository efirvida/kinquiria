/** The annotation protocol schemas (ADR-0056). Browser-safe: no Node or harness import. */
import { array, bool, int, nonEmpty, num, object, oneOf, str } from "./schema.js";

const rect = array(num());
const selector = object(
  { type: oneOf(["FragmentSelector", "TextQuoteSelector"]) },
  {
    conformsTo: str(),
    value: str(),
    exact: str(),
    prefix: str(),
    suffix: str(),
  },
);
const anchor = object({
  asset: nonEmpty(),
  page: int(),
  selectors: array(selector),
  rects: array(rect),
});
const kind = oneOf(["highlight", "note"]);
/** ADR-0056 decision 15; the same five names as `ANNOTATION_COLORS` in `@kinquiria/library`. */
const color = oneOf(["yellow", "green", "blue", "pink", "orange"]);
/** The person's own tags (ADR-0030); the server refuses more than 20 or any longer than 60 characters. */
const tags = array(str());
const where = { qualifiedRef: nonEmpty(), path: nonEmpty() };

export const annotation = object(
  {
    id: nonEmpty(),
    kind,
    author: oneOf(["person", "agent"]),
    created: str(),
    updated: str(),
    anchor,
    text: str(),
    /** The note's file in the project. */
    notePath: nonEmpty(),
    /** True when the anchor names the bytes now open. */
    current: bool(),
  },
  { ref: nonEmpty(), file: nonEmpty(), color, tags },
);

export const ANNOTATION_METHODS = {
  "annotations.list": {
    params: object({ byteHash: nonEmpty() }, where),
    result: object({ annotations: array(annotation) }),
  },
  "annotations.create": {
    params: object({ kind, anchor }, { ...where, text: str(), title: str(), color, tags }),
    result: object({ annotation }),
  },
  "annotations.update": {
    params: object({ id: nonEmpty() }, { text: str(), kind, color, tags }),
    result: object({ annotation }),
  },
  "annotations.delete": { params: object({ id: nonEmpty() }), result: object({}) },
} as const;
