import { array, nonEmpty, object, oneOf, str } from "./schema.js";

/** What the person marked to read or as read, and what they take from each work (ADR-0096). */
export const READING_STATES = ["to_read", "read"] as const;
const mark = object(
  { qualifiedRef: nonEmpty(), at: nonEmpty() },
  { state: oneOf(READING_STATES), takeaway: nonEmpty() },
);

export const READING_METHODS = {
  /** The newest first. */
  "reading.list": { params: object({}), result: object({ marks: array(mark) }) },
  /** What is not given stays; `none` and an empty sentence take back what was said. */
  "reading.set": {
    params: object(
      { qualifiedRef: nonEmpty() },
      { state: oneOf([...READING_STATES, "none"]), takeaway: str() },
    ),
    result: object({}),
  },
};

export const READING_EVENTS = { "reading.changed": object({}) };
