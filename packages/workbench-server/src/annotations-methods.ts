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
export const annotationAnchor = object({
  asset: nonEmpty(),
  page: int(),
  selectors: array(selector),
  rects: array(rect),
});
export const annotationKind = oneOf(["highlight", "note"]);
/** ADR-0056 decision 15; the same five names as `ANNOTATION_COLORS` in `@kinquiria/library`. */
export const annotationColor = oneOf(["yellow", "green", "blue", "pink", "orange"]);
/** The person's own tags (ADR-0030); the server refuses more than 20 or any longer than 60 characters. */
export const annotationTags = array(str());
export const annotationWhere = { qualifiedRef: nonEmpty(), path: nonEmpty() };

export const annotation = object(
  {
    id: nonEmpty(),
    kind: annotationKind,
    author: oneOf(["person", "agent"]),
    created: str(),
    updated: str(),
    anchor: annotationAnchor,
    text: str(),
    /** The note's file in the project. */
    notePath: nonEmpty(),
    /** True when the anchor names the bytes now open. */
    current: bool(),
  },
  { ref: nonEmpty(), file: nonEmpty(), color: annotationColor, tags: annotationTags },
);

export const ANNOTATION_METHODS = {
  "annotations.list": {
    params: object({ byteHash: nonEmpty() }, annotationWhere),
    result: object({ annotations: array(annotation) }),
  },
  "annotations.update": {
    params: object(
      { id: nonEmpty() },
      {
        text: str(),
        kind: annotationKind,
        color: annotationColor,
        tags: annotationTags,
        /** Another place for it, chosen by the person when the PDF changed (ADR-0056 amendment 3). */
        anchor: annotationAnchor,
      },
    ),
    result: object({ annotation }),
  },
  /** Refused while a map or a note uses it, with `uses` in the error's data (ADR-0056 amendment 1). */
  "annotations.delete": { params: object({ id: nonEmpty() }), result: object({}) },
} as const;
